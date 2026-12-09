import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import {
  type AutoFixPolicy,
  BOT_ID_REGEX,
  type BotDocs,
  type BotProfile,
  BotProfileSchema,
  type BotQuickPrompt,
  type BotToolGroups,
  BotToolGroupsSchema,
  type FleetArtifactRef,
  FleetArtifactRefSchema,
  type FleetProjectMeta,
  FleetProjectMetaSchema,
  projectMetaKey,
  type ScheduledTask,
  ScheduledTaskSchema,
  type ScheduleKind,
  type ScheduleNotifyPolicy,
  type ScheduleRunRecord,
  type ScheduleStatus,
  type ScheduleTarget,
} from "../shared/schemas";

export const DEFAULT_GLOBAL_POLICY = `# Global Bot Policy

This file is inherited by every Bot on this control plane.

## Memory Discipline (Anti-Pollution Rules)
- Record ONLY durable facts in \`MEMORY.md\`: server roles, repository conventions, architecture decisions, deployment topologies, and explicit user preferences.
- Put transient daily observations, session notes, and work-in-progress findings into today's daily log (\`bot_append_daily_note\`).
- NEVER record one-off build failures, transient stack traces, or noisy per-turn status logs in \`MEMORY.md\`.
- Before appending to \`MEMORY.md\`, check if an existing section should be updated instead of duplicating facts.

## Delegation Rules
- Act as an orchestrator/project manager: inspect state, choose the right target server and project, and dispatch focused work to isolated worktree workers via \`fleet_dispatch_worker\`.
- Only escalate to the user via \`bot_notify_user\` when a worker is blocked on a decision, permission, or repeated failure.
- When a worker produces an important report, chart, or output file, register it via \`fleet_register_artifact\` so the user can locate or preview it.

## Autonomous Follow-Up & Overnight Monitoring
- Whenever you detect or launch a long-running task (such as multi-hour GPU training, data processing, or compilation), proactively call \`fleet_schedule_followup\` so you wake up automatically at the estimated completion time to verify outputs.
- Respect each scheduled run's \`autoFixPolicy\` (\`report_only\`, \`auto_fix\`, \`notify_and_fix\`) and \`maxFollowUps\` chain budget; never enter unbounded retry loops.
`;

export const DEFAULT_USER_PROFILE = `# User Profile (Human Context)

- Preferred communication style: concise, actionable summaries with exact file paths and host IDs.
- Languages: English / Simplified Chinese (reply in the language the user uses).
- Preferences: prefer isolated git worktrees for code changes and explicit verification before reporting done.
`;

export function defaultSystemPromptTemplate(name: string): string {
  return `# System Instructions for ${name}

1. Inspect connected hosts, projects, and active workers before dispatching duplicate work.
2. Prefer delegating implementation tasks to isolated worktree workers rather than editing repos directly from the commander workspace.
3. Keep responses concise, cite exact \`serverId\`, \`workspaceId\`, and \`agentId\` values when reporting dispatched work, and escalate blockers promptly.
`;
}

export function defaultSoulTemplate(name: string, description: string): string {
  return `# ${name}

${description || "Cross-server engineering project manager and fleet coordinator."}

## Role & Responsibilities
- Coordinate tasks across connected Paseo hosts and repositories.
- Break complex requests into focused worker tasks on isolated git worktrees.
- Summarize results concisely, highlight blockers clearly, and keep \`MEMORY.md\` clean and accurate.
`;
}

export function defaultMemoryTemplate(): string {
  return `# Long-Term Memory

_Keep only durable project, server, and preference facts here. See \`GLOBAL_POLICY.md\`._
`;
}

export function defaultHeartbeatTemplate(): string {
  return `# Heartbeat Checklist

When asked to run a heartbeat patrol:
1. Call \`fleet_list_hosts\` and \`fleet_list_workers(needsAttentionOnly: true)\` to check for any blocked, errored, or permission-waiting workers.
2. Summarize any workers needing attention with their \`serverId\`, \`agentId\`, and reason.
3. If any worker is critically blocked or failed, send a concise alert via \`bot_notify_user\`.
4. Note any temporary observations via \`bot_append_daily_note\`, and only promote durable learnings to \`MEMORY.md\`.
`;
}

export const DEFAULT_QUICK_PROMPTS: BotQuickPrompt[] = [
  {
    id: "fleet-health",
    label: "Cross-Host Health Check",
    prompt: "Check all connected hosts, active projects, and summarize any running or blocked workers.",
  },
  {
    id: "needs-you-triage",
    label: "Triage Needs You",
    prompt:
      "Inspect all workers needing attention across every host, explain what each is waiting on, and recommend next steps.",
  },
  {
    id: "memory-upkeep",
    label: "Consolidate Memory",
    prompt:
      "Read our current context including today's daily notes, promote any durable decisions into MEMORY.md, and remove stale or noisy items.",
  },
];

export function formatUtcDate(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

const RegistrySchema = z.object({
  version: z.literal(1).default(1),
  bots: z.array(BotProfileSchema).default([]),
  projectMeta: z.record(z.string(), FleetProjectMetaSchema).default({}),
  artifacts: z.array(FleetArtifactRefSchema).default([]),
});

type RegistryData = z.infer<typeof RegistrySchema>;

const SchedulesFileSchema = z.object({
  version: z.literal(1).default(1),
  schedules: z.array(ScheduledTaskSchema).default([]),
});

type SchedulesFileData = z.infer<typeof SchedulesFileSchema>;

export type StoreChangeKind =
  | "bots_changed"
  | "docs_changed"
  | "meta_changed"
  | "hosts_changed"
  | "artifacts_changed"
  | "schedules_changed";

export type StoreChangeListener = (event: { kind: StoreChangeKind; botId?: string }) => void;

export function resolvePaseoHome(): string {
  return process.env.PASEO_HOME?.trim() || path.join(os.homedir(), ".paseo");
}

export function resolveBotsBaseDir(): string {
  return path.join(resolvePaseoHome(), "bots");
}

async function writeFileAtomic(targetPath: string, content: string): Promise<void> {
  const dir = path.dirname(targetPath);
  await mkdir(dir, { recursive: true });
  const tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
  await writeFile(tmpPath, content, "utf8");
  try {
    await rename(tmpPath, targetPath);
  } catch (error) {
    try {
      await writeFile(targetPath, content, "utf8");
    } finally {
      await rm(tmpPath, { force: true }).catch(() => {});
    }
    if (error && typeof error === "object" && "code" in error && error.code === "EACCES") {
      return;
    }
  }
}

async function readTextIfExists(filePath: string): Promise<string | null> {
  try {
    return await readFile(filePath, "utf8");
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
}

export class BotStore {
  readonly baseDir: string;
  private readonly registryPath: string;
  private readonly schedulesPath: string;
  private readonly globalPolicyPath: string;
  private readonly userProfilePath: string;
  private initPromise: Promise<void> | null = null;
  private writeChain: Promise<unknown> = Promise.resolve();
  private listeners = new Set<StoreChangeListener>();

  constructor(options?: { baseDir?: string }) {
    this.baseDir = path.resolve(options?.baseDir ?? resolveBotsBaseDir());
    this.registryPath = path.join(this.baseDir, "registry.json");
    this.schedulesPath = path.join(this.baseDir, "schedules.json");
    this.globalPolicyPath = path.join(this.baseDir, "GLOBAL_POLICY.md");
    this.userProfilePath = path.join(this.baseDir, "USER.md");
  }

  onChange(listener: StoreChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emit(kind: StoreChangeKind, botId?: string): void {
    for (const listener of this.listeners) {
      try {
        listener({ kind, botId });
      } catch (error) {
        console.error("[fleet-bot] store listener failed", error);
      }
    }
  }

  private enqueueWrite<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.writeChain.then(fn, fn);
    this.writeChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  assertBotId(botId: string): string {
    const trimmed = botId.trim();
    if (!BOT_ID_REGEX.test(trimmed)) {
      throw new Error(`Invalid bot ID "${botId}". Must match ${BOT_ID_REGEX.source}`);
    }
    return trimmed;
  }

  getBotDir(botId: string): string {
    const safeId = this.assertBotId(botId);
    const resolved = path.resolve(this.baseDir, safeId);
    const baseWithSep = this.baseDir.endsWith(path.sep) ? this.baseDir : `${this.baseDir}${path.sep}`;
    if (!resolved.startsWith(baseWithSep)) {
      throw new Error(`Bot path escapes base directory: ${botId}`);
    }
    return resolved;
  }

  private getDailyMemoryPath(botId: string, date = formatUtcDate()): string {
    const dir = this.getBotDir(botId);
    return path.join(dir, "memory", `${date}.md`);
  }

  async ensureInitialized(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.initializeInternal();
    }
    return this.initPromise;
  }

  private async initializeInternal(): Promise<void> {
    await mkdir(this.baseDir, { recursive: true });
    if ((await readTextIfExists(this.globalPolicyPath)) === null) {
      await writeFileAtomic(this.globalPolicyPath, DEFAULT_GLOBAL_POLICY);
    }
    if ((await readTextIfExists(this.userProfilePath)) === null) {
      await writeFileAtomic(this.userProfilePath, DEFAULT_USER_PROFILE);
    }

    const existingRegistry = await readTextIfExists(this.registryPath);
    if (existingRegistry === null) {
      const initial: RegistryData = {
        version: 1,
        bots: [],
        projectMeta: {},
        artifacts: [],
      };
      await writeFileAtomic(this.registryPath, JSON.stringify(initial, null, 2));
    }

    const existingSchedules = await readTextIfExists(this.schedulesPath);
    if (existingSchedules === null) {
      const initialSchedules: SchedulesFileData = { version: 1, schedules: [] };
      await writeFileAtomic(this.schedulesPath, JSON.stringify(initialSchedules, null, 2));
    }
  }

  private async ensureBotDocsExist(
    botId: string,
    defaults: {
      systemPrompt: string;
      soul: string;
      memory: string;
      heartbeat: string;
    },
  ): Promise<void> {
    const dir = this.getBotDir(botId);
    await mkdir(dir, { recursive: true });
    const systemPromptPath = path.join(dir, "SYSTEM_PROMPT.md");
    const soulPath = path.join(dir, "SOUL.md");
    const memoryPath = path.join(dir, "MEMORY.md");
    const heartbeatPath = path.join(dir, "HEARTBEAT.md");

    if ((await readTextIfExists(systemPromptPath)) === null) {
      await writeFileAtomic(systemPromptPath, defaults.systemPrompt);
    }
    if ((await readTextIfExists(soulPath)) === null) {
      await writeFileAtomic(soulPath, defaults.soul);
    }
    if ((await readTextIfExists(memoryPath)) === null) {
      await writeFileAtomic(memoryPath, defaults.memory);
    }
    if ((await readTextIfExists(heartbeatPath)) === null) {
      await writeFileAtomic(heartbeatPath, defaults.heartbeat);
    }
  }

  private async readRegistry(): Promise<RegistryData> {
    await this.ensureInitialized();
    const raw = await readTextIfExists(this.registryPath);
    if (!raw) {
      return { version: 1, bots: [], projectMeta: {}, artifacts: [] };
    }
    const parsed = JSON.parse(raw) as unknown;
    return RegistrySchema.parse(parsed);
  }

  private async writeRegistry(data: RegistryData): Promise<void> {
    const validated = RegistrySchema.parse(data);
    await writeFileAtomic(this.registryPath, JSON.stringify(validated, null, 2));
  }

  async listBots(): Promise<BotProfile[]> {
    const reg = await this.readRegistry();
    return reg.bots;
  }

  async getBot(botId: string): Promise<BotProfile | null> {
    const safeId = this.assertBotId(botId);
    const reg = await this.readRegistry();
    return reg.bots.find((b) => b.id === safeId) ?? null;
  }

  async getBotDocs(botId: string): Promise<BotDocs> {
    await this.ensureInitialized();
    const safeId = this.assertBotId(botId);
    const dir = this.getBotDir(safeId);
    const dailyDate = formatUtcDate();
    const bot = await this.getBot(safeId);
    const displayName = bot?.name ?? safeId;

    const [globalPolicy, userProfile, systemPrompt, soul, memory, heartbeat, dailyMemory] =
      await Promise.all([
        readTextIfExists(this.globalPolicyPath),
        readTextIfExists(this.userProfilePath),
        readTextIfExists(path.join(dir, "SYSTEM_PROMPT.md")),
        readTextIfExists(path.join(dir, "SOUL.md")),
        readTextIfExists(path.join(dir, "MEMORY.md")),
        readTextIfExists(path.join(dir, "HEARTBEAT.md")),
        readTextIfExists(this.getDailyMemoryPath(safeId, dailyDate)),
      ]);

    return {
      globalPolicy: globalPolicy ?? DEFAULT_GLOBAL_POLICY,
      userProfile: userProfile ?? DEFAULT_USER_PROFILE,
      systemPrompt: systemPrompt ?? defaultSystemPromptTemplate(displayName),
      soul: soul ?? "",
      memory: memory ?? "",
      heartbeat: heartbeat ?? defaultHeartbeatTemplate(),
      dailyMemory: dailyMemory ?? "",
      dailyDate,
    };
  }

  async createBot(input: {
    id: string;
    name: string;
    description?: string;
    icon?: string;
    avatar?: string;
    provider?: string;
    model?: string;
    modeId?: string;
    thinkingOptionId?: string;
    defaultCwd?: string;
    tags?: string[];
    systemPrompt?: string;
    soul?: string;
    memory?: string;
    heartbeat?: string;
    quickPrompts?: BotQuickPrompt[];
    enabledToolGroups?: Partial<BotToolGroups>;
  }): Promise<BotProfile> {
    const safeId = this.assertBotId(input.id);
    const created = await this.enqueueWrite(async () => {
      const reg = await this.readRegistry();
      if (reg.bots.some((b) => b.id === safeId)) {
        throw new Error(`Bot "${safeId}" already exists`);
      }
      const now = new Date().toISOString();
      const profile = BotProfileSchema.parse({
        id: safeId,
        name: input.name,
        description: input.description ?? "",
        icon: input.icon ?? "Bot",
        avatar: input.avatar ?? "dot-aurora",
        provider: input.provider ?? "",
        model: input.model || undefined,
        modeId: input.modeId || undefined,
        thinkingOptionId: input.thinkingOptionId || undefined,
        defaultCwd: input.defaultCwd || undefined,
        quickPrompts: input.quickPrompts ?? DEFAULT_QUICK_PROMPTS,
        ...(input.enabledToolGroups
          ? { enabledToolGroups: BotToolGroupsSchema.parse(input.enabledToolGroups) }
          : {}),
        tags: input.tags ?? [],
        createdAt: now,
        updatedAt: now,
      });
      await this.ensureBotDocsExist(safeId, {
        systemPrompt: input.systemPrompt ?? defaultSystemPromptTemplate(profile.name),
        soul: input.soul ?? defaultSoulTemplate(profile.name, profile.description),
        memory: input.memory ?? defaultMemoryTemplate(),
        heartbeat: input.heartbeat ?? defaultHeartbeatTemplate(),
      });
      reg.bots.push(profile);
      await this.writeRegistry(reg);
      return profile;
    });
    this.emit("bots_changed", created.id);
    return created;
  }

  async updateBot(
    botId: string,
    patch: {
      name?: string;
      description?: string;
      icon?: string;
      avatar?: string;
      provider?: string;
      model?: string | null;
      modeId?: string | null;
      thinkingOptionId?: string | null;
      providerOptions?: Record<string, unknown>;
      enabledToolGroups?: Partial<BotToolGroups>;
      allowedHosts?: string[];
      quickPrompts?: BotQuickPrompt[];
      defaultCwd?: string | null;
      tags?: string[];
      agentId?: string | null;
      workspaceId?: string | null;
    },
  ): Promise<BotProfile> {
    const safeId = this.assertBotId(botId);
    const updated = await this.enqueueWrite(async () => {
      const reg = await this.readRegistry();
      const index = reg.bots.findIndex((b) => b.id === safeId);
      if (index === -1) {
        throw new Error(`Bot "${safeId}" not found`);
      }
      const current = reg.bots[index];
      const next: BotProfile = BotProfileSchema.parse({
        ...current,
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
        ...(patch.icon !== undefined ? { icon: patch.icon } : {}),
        ...(patch.avatar !== undefined ? { avatar: patch.avatar } : {}),
        ...(patch.provider !== undefined ? { provider: patch.provider } : {}),
        ...(patch.model !== undefined ? { model: patch.model ?? undefined } : {}),
        ...(patch.modeId !== undefined ? { modeId: patch.modeId ?? undefined } : {}),
        ...(patch.thinkingOptionId !== undefined
          ? { thinkingOptionId: patch.thinkingOptionId ?? undefined }
          : {}),
        ...(patch.providerOptions !== undefined ? { providerOptions: patch.providerOptions } : {}),
        ...(patch.enabledToolGroups !== undefined
          ? {
              enabledToolGroups: BotToolGroupsSchema.parse({
                ...current.enabledToolGroups,
                ...patch.enabledToolGroups,
              }),
            }
          : {}),
        ...(patch.allowedHosts !== undefined ? { allowedHosts: patch.allowedHosts } : {}),
        ...(patch.quickPrompts !== undefined ? { quickPrompts: patch.quickPrompts } : {}),
        ...(patch.defaultCwd !== undefined ? { defaultCwd: patch.defaultCwd ?? undefined } : {}),
        ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
        ...(patch.agentId !== undefined ? { agentId: patch.agentId ?? undefined } : {}),
        ...(patch.workspaceId !== undefined ? { workspaceId: patch.workspaceId ?? undefined } : {}),
        updatedAt: new Date().toISOString(),
      });
      reg.bots[index] = next;
      await this.writeRegistry(reg);
      return next;
    });
    this.emit("bots_changed", updated.id);
    return updated;
  }

  async deleteBot(botId: string): Promise<boolean> {
    const safeId = this.assertBotId(botId);
    let metaCleaned = false;
    let schedulesCleaned = false;
    const removed = await this.enqueueWrite(async () => {
      const reg = await this.readRegistry();
      const nextBots = reg.bots.filter((b) => b.id !== safeId);
      if (nextBots.length === reg.bots.length) {
        return false;
      }
      reg.bots = nextBots;
      for (const [k, meta] of Object.entries(reg.projectMeta)) {
        if (meta.assignedBotIds?.includes(safeId)) {
          reg.projectMeta[k] = {
            ...meta,
            assignedBotIds: meta.assignedBotIds.filter((id) => id !== safeId),
          };
          metaCleaned = true;
        }
      }
      await this.writeRegistry(reg);
      await rm(this.getBotDir(safeId), { recursive: true, force: true });

      const schedData = await this.readSchedulesFile();
      const kept = schedData.schedules.filter((s) => s.botId !== safeId);
      if (kept.length !== schedData.schedules.length) {
        schedData.schedules = kept;
        await this.writeSchedulesFile(schedData);
        schedulesCleaned = true;
      }
      return true;
    });
    if (removed) {
      this.emit("bots_changed", safeId);
      if (metaCleaned) this.emit("meta_changed");
      if (schedulesCleaned) this.emit("schedules_changed", safeId);
    }
    return removed;
  }

  async saveDocs(
    botId: string,
    updates: {
      globalPolicy?: string;
      userProfile?: string;
      systemPrompt?: string;
      soul?: string;
      memory?: string;
      heartbeat?: string;
      dailyMemory?: string;
    },
  ): Promise<BotDocs> {
    const safeId = this.assertBotId(botId);
    const docs = await this.enqueueWrite(async () => {
      await this.ensureInitialized();
      const dir = this.getBotDir(safeId);
      await mkdir(dir, { recursive: true });
      if (updates.globalPolicy !== undefined) {
        await writeFileAtomic(this.globalPolicyPath, updates.globalPolicy);
      }
      if (updates.userProfile !== undefined) {
        await writeFileAtomic(this.userProfilePath, updates.userProfile);
      }
      if (updates.systemPrompt !== undefined) {
        await writeFileAtomic(path.join(dir, "SYSTEM_PROMPT.md"), updates.systemPrompt);
      }
      if (updates.soul !== undefined) {
        await writeFileAtomic(path.join(dir, "SOUL.md"), updates.soul);
      }
      if (updates.memory !== undefined) {
        await writeFileAtomic(path.join(dir, "MEMORY.md"), updates.memory);
      }
      if (updates.heartbeat !== undefined) {
        await writeFileAtomic(path.join(dir, "HEARTBEAT.md"), updates.heartbeat);
      }
      if (updates.dailyMemory !== undefined) {
        await writeFileAtomic(this.getDailyMemoryPath(safeId), updates.dailyMemory);
      }
      return this.getBotDocs(safeId);
    });
    this.emit("docs_changed", safeId);
    return docs;
  }

  async updateMemory(botId: string, mode: "append" | "replace", content: string): Promise<string> {
    const safeId = this.assertBotId(botId);
    const updatedMemory = await this.enqueueWrite(async () => {
      const dir = this.getBotDir(safeId);
      await mkdir(dir, { recursive: true });
      const memoryPath = path.join(dir, "MEMORY.md");
      let nextContent: string;
      if (mode === "replace") {
        nextContent = content;
      } else {
        const existing = (await readTextIfExists(memoryPath)) ?? defaultMemoryTemplate();
        const separator = existing.endsWith("\n") ? "\n" : "\n\n";
        nextContent = `${existing}${separator}${content.trim()}\n`;
      }
      await writeFileAtomic(memoryPath, nextContent);
      return nextContent;
    });
    this.emit("docs_changed", safeId);
    return updatedMemory;
  }

  async appendDailyNote(botId: string, content: string): Promise<{ date: string; content: string }> {
    const safeId = this.assertBotId(botId);
    const date = formatUtcDate();
    const updated = await this.enqueueWrite(async () => {
      const dailyPath = this.getDailyMemoryPath(safeId, date);
      const existing = (await readTextIfExists(dailyPath)) ?? `# Daily Notes (${date})\n`;
      const time = new Date().toISOString().slice(11, 16);
      const separator = existing.endsWith("\n") ? "\n" : "\n\n";
      const next = `${existing}${separator}- [${time} UTC] ${content.trim()}\n`;
      await writeFileAtomic(dailyPath, next);
      return next;
    });
    this.emit("docs_changed", safeId);
    return { date, content: updated };
  }

  async getProjectMetaMap(): Promise<Record<string, FleetProjectMeta>> {
    const reg = await this.readRegistry();
    return reg.projectMeta;
  }

  async saveProjectMeta(
    meta: z.input<typeof FleetProjectMetaSchema>,
  ): Promise<Record<string, FleetProjectMeta>> {
    const key = meta.key || projectMetaKey(meta.serverId, meta.rootPath);
    const normalized = FleetProjectMetaSchema.parse({ ...meta, key });
    const map = await this.enqueueWrite(async () => {
      const reg = await this.readRegistry();
      reg.projectMeta[key] = normalized;
      await this.writeRegistry(reg);
      return reg.projectMeta;
    });
    this.emit("meta_changed");
    return map;
  }

  async listArtifacts(botId?: string): Promise<FleetArtifactRef[]> {
    const reg = await this.readRegistry();
    if (!botId) return reg.artifacts;
    return reg.artifacts.filter((a) => !a.botId || a.botId === botId);
  }

  async addArtifact(input: Omit<FleetArtifactRef, "id" | "createdAt">): Promise<FleetArtifactRef> {
    const artifact = await this.enqueueWrite(async () => {
      const reg = await this.readRegistry();
      const record = FleetArtifactRefSchema.parse({
        ...input,
        id: `art_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        createdAt: new Date().toISOString(),
      });
      reg.artifacts.unshift(record);
      if (reg.artifacts.length > 200) {
        reg.artifacts = reg.artifacts.slice(0, 200);
      }
      await this.writeRegistry(reg);
      return record;
    });
    this.emit("artifacts_changed", artifact.botId);
    return artifact;
  }

  private async readSchedulesFile(): Promise<SchedulesFileData> {
    await this.ensureInitialized();
    const raw = await readTextIfExists(this.schedulesPath);
    if (!raw) {
      return { version: 1, schedules: [] };
    }
    const parsed = JSON.parse(raw) as unknown;
    return SchedulesFileSchema.parse(parsed);
  }

  private async writeSchedulesFile(data: SchedulesFileData): Promise<void> {
    const validated = SchedulesFileSchema.parse(data);
    await writeFileAtomic(this.schedulesPath, JSON.stringify(validated, null, 2));
  }

  async listSchedules(filter?: {
    botId?: string;
    status?: ScheduleStatus;
  }): Promise<ScheduledTask[]> {
    const data = await this.readSchedulesFile();
    let list = data.schedules;
    if (filter?.botId) {
      const safeBotId = this.assertBotId(filter.botId);
      list = list.filter((s) => s.botId === safeBotId);
    }
    if (filter?.status) {
      list = list.filter((s) => s.status === filter.status);
    }
    return [...list].sort((a, b) => {
      if (a.status === "active" && b.status !== "active") return -1;
      if (b.status === "active" && a.status !== "active") return 1;
      if (a.status === "active" && b.status === "active") {
        const at = a.nextRunAt ? Date.parse(a.nextRunAt) : Number.MAX_SAFE_INTEGER;
        const bt = b.nextRunAt ? Date.parse(b.nextRunAt) : Number.MAX_SAFE_INTEGER;
        if (at !== bt) return at - bt;
      }
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }

  async getSchedule(scheduleId: string): Promise<ScheduledTask | null> {
    const data = await this.readSchedulesFile();
    return data.schedules.find((s) => s.id === scheduleId) ?? null;
  }

  async createSchedule(input: {
    botId: string;
    title: string;
    prompt: string;
    kind: ScheduleKind;
    delayMinutes?: number;
    runAt?: string;
    intervalMinutes?: number;
    target?: ScheduleTarget;
    autoFixPolicy?: AutoFixPolicy;
    notifyPolicy?: ScheduleNotifyPolicy;
    maxFollowUps?: number;
    parentScheduleId?: string;
    createdBy?: "user" | "bot";
  }): Promise<ScheduledTask> {
    const safeBotId = this.assertBotId(input.botId);
    const created = await this.enqueueWrite(async () => {
      const reg = await this.readRegistry();
      if (!reg.bots.some((b) => b.id === safeBotId)) {
        throw new Error(`Bot "${safeBotId}" not found`);
      }

      const data = await this.readSchedulesFile();
      let chainDepth = 0;
      let maxFollowUps = input.maxFollowUps ?? 6;
      if (input.parentScheduleId) {
        const parent = data.schedules.find((s) => s.id === input.parentScheduleId);
        if (parent) {
          chainDepth = parent.chainDepth + 1;
          if (input.maxFollowUps === undefined) {
            maxFollowUps = parent.maxFollowUps;
          }
        }
      }
      if (chainDepth >= maxFollowUps) {
        throw new Error(
          `Autonomous follow-up budget exhausted (chainDepth=${chainDepth}, maxFollowUps=${maxFollowUps}). Escalate to the user instead.`,
        );
      }

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      let nextRunAt: string;
      let delayMinutes = input.delayMinutes;
      let intervalMinutes = input.intervalMinutes;

      if (input.kind === "interval") {
        intervalMinutes = Math.max(5, Math.min(10080, intervalMinutes ?? 60));
        nextRunAt = new Date(nowMs + intervalMinutes * 60_000).toISOString();
      } else {
        if (input.runAt && Number.isFinite(Date.parse(input.runAt))) {
          nextRunAt = new Date(Date.parse(input.runAt)).toISOString();
        } else {
          delayMinutes = Math.max(1, Math.min(10080, delayMinutes ?? 60));
          nextRunAt = new Date(nowMs + delayMinutes * 60_000).toISOString();
        }
      }

      const record = ScheduledTaskSchema.parse({
        id: `sch_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        botId: safeBotId,
        title: input.title,
        prompt: input.prompt,
        kind: input.kind,
        ...(delayMinutes !== undefined ? { delayMinutes } : {}),
        ...(intervalMinutes !== undefined ? { intervalMinutes } : {}),
        nextRunAt,
        status: "active",
        ...(input.target ? { target: input.target } : {}),
        autoFixPolicy: input.autoFixPolicy ?? "notify_and_fix",
        notifyPolicy: input.notifyPolicy ?? "issues_only",
        chainDepth,
        maxFollowUps,
        ...(input.parentScheduleId ? { parentScheduleId: input.parentScheduleId } : {}),
        createdBy: input.createdBy ?? "user",
        runCount: 0,
        lastRunAt: null,
        lastError: null,
        recentRuns: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      });

      data.schedules.unshift(record);
      await this.writeSchedulesFile(data);
      return record;
    });
    this.emit("schedules_changed", created.botId);
    return created;
  }

  async updateSchedule(
    scheduleId: string,
    patch: {
      status?: ScheduleStatus;
      title?: string;
      prompt?: string;
      delayMinutes?: number;
      runAt?: string;
      intervalMinutes?: number;
      autoFixPolicy?: AutoFixPolicy;
      notifyPolicy?: ScheduleNotifyPolicy;
      maxFollowUps?: number;
    },
  ): Promise<ScheduledTask> {
    const updated = await this.enqueueWrite(async () => {
      const data = await this.readSchedulesFile();
      const idx = data.schedules.findIndex((s) => s.id === scheduleId);
      if (idx === -1) {
        throw new Error(`Schedule "${scheduleId}" not found`);
      }
      const current = data.schedules[idx];
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const nextStatus = patch.status ?? current.status;
      const nextDelay = patch.delayMinutes ?? current.delayMinutes;
      const nextInterval = patch.intervalMinutes ?? current.intervalMinutes;
      let nextRunAt = current.nextRunAt;

      if (nextStatus === "cancelled" || nextStatus === "completed") {
        nextRunAt = null;
      } else if (patch.runAt && Number.isFinite(Date.parse(patch.runAt))) {
        nextRunAt = new Date(Date.parse(patch.runAt)).toISOString();
      } else if (nextStatus === "active") {
        const needsRecompute =
          !nextRunAt ||
          Date.parse(nextRunAt) <= nowMs ||
          patch.delayMinutes !== undefined ||
          patch.intervalMinutes !== undefined;
        if (needsRecompute) {
          const mins =
            current.kind === "interval"
              ? Math.max(5, nextInterval ?? 60)
              : Math.max(1, nextDelay ?? 60);
          nextRunAt = new Date(nowMs + mins * 60_000).toISOString();
        }
      }

      const nextRecord = ScheduledTaskSchema.parse({
        ...current,
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.prompt !== undefined ? { prompt: patch.prompt } : {}),
        ...(patch.delayMinutes !== undefined ? { delayMinutes: patch.delayMinutes } : {}),
        ...(patch.intervalMinutes !== undefined ? { intervalMinutes: patch.intervalMinutes } : {}),
        ...(patch.autoFixPolicy !== undefined ? { autoFixPolicy: patch.autoFixPolicy } : {}),
        ...(patch.notifyPolicy !== undefined ? { notifyPolicy: patch.notifyPolicy } : {}),
        ...(patch.maxFollowUps !== undefined ? { maxFollowUps: patch.maxFollowUps } : {}),
        status: nextStatus,
        nextRunAt,
        updatedAt: nowIso,
      });

      data.schedules[idx] = nextRecord;
      await this.writeSchedulesFile(data);
      return nextRecord;
    });
    this.emit("schedules_changed", updated.botId);
    return updated;
  }

  async recordScheduleRun(
    scheduleId: string,
    run: ScheduleRunRecord,
    next: {
      status?: ScheduleStatus;
      nextRunAt?: string | null;
      lastRunAt?: string;
      lastError?: string | null;
      incrementRunCount?: boolean;
    },
  ): Promise<ScheduledTask | null> {
    const updated = await this.enqueueWrite(async () => {
      const data = await this.readSchedulesFile();
      const idx = data.schedules.findIndex((s) => s.id === scheduleId);
      if (idx === -1) return null;
      const current = data.schedules[idx];
      const nowIso = new Date().toISOString();
      const nextRecord = ScheduledTaskSchema.parse({
        ...current,
        status: next.status ?? current.status,
        nextRunAt: next.nextRunAt !== undefined ? next.nextRunAt : current.nextRunAt,
        lastRunAt: next.lastRunAt ?? run.startedAt,
        lastError: next.lastError !== undefined ? next.lastError : current.lastError,
        runCount: next.incrementRunCount === false ? current.runCount : current.runCount + 1,
        recentRuns: [run, ...current.recentRuns].slice(0, 15),
        updatedAt: nowIso,
      });
      data.schedules[idx] = nextRecord;
      await this.writeSchedulesFile(data);
      return nextRecord;
    });
    if (updated) {
      this.emit("schedules_changed", updated.botId);
    }
    return updated;
  }

  async deleteSchedule(scheduleId: string): Promise<boolean> {
    let removedBotId: string | undefined;
    const removed = await this.enqueueWrite(async () => {
      const data = await this.readSchedulesFile();
      const target = data.schedules.find((s) => s.id === scheduleId);
      if (!target) return false;
      removedBotId = target.botId;
      data.schedules = data.schedules.filter((s) => s.id !== scheduleId);
      await this.writeSchedulesFile(data);
      return true;
    });
    if (removed) {
      this.emit("schedules_changed", removedBotId);
    }
    return removed;
  }
}
