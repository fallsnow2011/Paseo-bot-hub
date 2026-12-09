import { mkdir } from "node:fs/promises";
import type { PaseoApi, PaseoWorkspaceHandle } from "@getpaseo/client";
import type {
  BatchDispatchResult,
  BatchDispatchTarget,
  BotProfile,
  DaemonHostInfo,
  ProviderControl,
  ProviderOption,
} from "../shared/schemas";
import type { AppHostBridge } from "./app-bridge";
import type { BotStore } from "./storage";

export async function getSelfHostInfo(paseo: PaseoApi): Promise<{ serverId: string; label: string }> {
  const directory = await paseo.hosts.list();
  return directory.self;
}

export async function withHostClient<T>(
  paseo: PaseoApi,
  serverId: string | undefined,
  fn: (client: PaseoApi, resolvedServerId: string) => Promise<T>,
): Promise<T> {
  const self = await getSelfHostInfo(paseo);
  if (!serverId || serverId === "self" || serverId === self.serverId) {
    return fn(paseo, self.serverId);
  }
  const remote = await paseo.hosts.client(serverId);
  try {
    return await fn(remote, serverId);
  } finally {
    await remote.dispose();
  }
}

export async function listDaemonHosts(paseo: PaseoApi): Promise<{
  selfServerId: string;
  selfLabel: string;
  hosts: DaemonHostInfo[];
}> {
  const directory = await paseo.hosts.list();
  const hosts: DaemonHostInfo[] = [
    {
      serverId: directory.self.serverId,
      label: directory.self.label,
      isSelf: true,
      channel: "self",
      status: "online",
      reachable: true,
    },
  ];

  for (const h of directory.hosts) {
    hosts.push({
      serverId: h.serverId ?? h.registrationId,
      registrationId: h.registrationId,
      label: h.label ?? h.targetDescription ?? h.registrationId,
      isSelf: false,
      channel: "daemon",
      status: h.status,
      reachable: h.status === "online" && Boolean(h.serverId),
      targetDescription: h.targetDescription,
      error: h.error?.message,
    });
  }

  return {
    selfServerId: directory.self.serverId,
    selfLabel: directory.self.label,
    hosts,
  };
}

export async function listAllKnownHosts(
  paseo: PaseoApi,
  bridge?: AppHostBridge | null,
): Promise<{
  selfServerId: string;
  selfLabel: string;
  hosts: DaemonHostInfo[];
}> {
  const base = await listDaemonHosts(paseo);
  if (!bridge) return base;

  const byId = new Map<string, DaemonHostInfo>();
  for (const h of base.hosts) {
    byId.set(h.serverId, h);
  }
  for (const b of bridge.listBridgedHosts()) {
    const existing = byId.get(b.serverId);
    if (!existing) {
      byId.set(b.serverId, b);
    } else if (!existing.reachable && b.reachable) {
      byId.set(b.serverId, {
        ...b,
        registrationId: existing.registrationId,
        targetDescription: existing.targetDescription,
      });
    }
  }

  return {
    selfServerId: base.selfServerId,
    selfLabel: base.selfLabel,
    hosts: Array.from(byId.values()),
  };
}

export function resolveHostIdentifier(
  hosts: ReadonlyArray<DaemonHostInfo>,
  query: string,
): DaemonHostInfo | undefined {
  const trimmed = query.trim();
  if (!trimmed) return undefined;
  if (trimmed === "self" || trimmed === "local") {
    return hosts.find((h) => h.isSelf);
  }

  const exactId = hosts.find((h) => h.serverId === trimmed);
  if (exactId) return exactId;

  const lower = trimmed.toLowerCase();
  const exactLabel = hosts.find((h) => h.label.toLowerCase() === lower);
  if (exactLabel) return exactLabel;

  const exactTarget = hosts.find((h) => h.targetDescription?.toLowerCase() === lower);
  if (exactTarget) return exactTarget;

  const substringMatches = hosts.filter(
    (h) =>
      h.label.toLowerCase().includes(lower) ||
      Boolean(h.targetDescription?.toLowerCase().includes(lower)) ||
      h.serverId.toLowerCase().includes(lower),
  );
  if (substringMatches.length === 1) {
    return substringMatches[0];
  }
  const reachableMatches = substringMatches.filter((h) => h.reachable);
  if (reachableMatches.length === 1) {
    return reachableMatches[0];
  }
  return undefined;
}

export async function listProjectsWithFallback(client: PaseoApi): Promise<
  Array<{
    projectId: string;
    name: string;
    rootPath: string;
    kind: string;
  }>
> {
  const [projRes, wsRes] = await Promise.all([
    client.projects.list().catch(() => ({ projects: [] })),
    client.workspaces.list({ includeBackground: false }).catch(() => ({ entries: [] })),
  ]);

  const byPath = new Map<
    string,
    { projectId: string; name: string; rootPath: string; kind: string }
  >();

  for (const p of projRes.projects) {
    byPath.set(p.projectRootPath, {
      projectId: p.projectId,
      name: p.projectCustomName || p.projectDisplayName,
      rootPath: p.projectRootPath,
      kind: p.projectKind,
    });
  }

  for (const ws of wsRes.entries) {
    if (!ws.projectRootPath || byPath.has(ws.projectRootPath)) continue;
    byPath.set(ws.projectRootPath, {
      projectId: ws.projectId,
      name: ws.projectDisplayName || ws.name,
      rootPath: ws.projectRootPath,
      kind: ws.projectKind,
    });
  }

  return Array.from(byPath.values());
}

export async function getAvailableProviders(paseo: PaseoApi): Promise<ProviderOption[]> {
  try {
    const snap = await paseo.providers.snapshot();
    return snap.entries.map((entry) => ({
      id: entry.provider,
      label: entry.label || entry.provider,
      available: entry.status === "ready" || entry.enabled !== false,
      source: entry.source,
      error: entry.error,
      defaultModeId: entry.defaultModeId ?? null,
      modes: (entry.modes ?? []).map((mode) => ({
        id: mode.id,
        label: mode.label,
        description: mode.description,
      })),
      models: (entry.models ?? [])
        .filter((m) => m.isSelectable !== false)
        .map((m) => ({
          id: m.id,
          label: m.label,
          isDefault: m.isDefault,
          defaultThinkingOptionId: m.defaultThinkingOptionId,
          thinkingOptions: (m.thinkingOptions ?? []).map((opt) => ({
            id: opt.id,
            label: opt.label,
            description: opt.description,
            isDefault: opt.isDefault,
          })),
        })),
    }));
  } catch {
    const avail = await paseo.providers.listAvailable();
    return avail.providers.map((p) => ({
      id: p.provider,
      label: p.provider,
      available: p.available,
      error: p.error ?? undefined,
      modes: [],
      models: [],
    }));
  }
}

export async function getProviderControls(
  paseo: PaseoApi,
  input: {
    provider: string;
    cwd?: string;
    model?: string;
    modeId?: string;
    thinkingOptionId?: string;
    providerOptions?: Record<string, unknown>;
  },
): Promise<{
  controls: ProviderControl[];
  options: Record<string, unknown>;
  error?: string | null;
}> {
  const providerSpec = formatProviderSpec(input.provider, input.model);
  if (!providerSpec) {
    return { controls: [], options: {}, error: null };
  }
  try {
    const res = await paseo.providers.listControls({
      provider: providerSpec,
      cwd: input.cwd || process.cwd(),
      ...(input.modeId ? { modeId: input.modeId } : {}),
      ...(input.thinkingOptionId ? { thinkingOptionId: input.thinkingOptionId } : {}),
      ...(input.providerOptions ? { providerOptions: input.providerOptions } : {}),
    });
    const controls: ProviderControl[] = (res.controls ?? []).map((c) =>
      c.type === "toggle"
        ? {
            type: "toggle",
            key: c.key,
            label: c.label,
            description: c.description,
            defaultValue: c.defaultValue,
          }
        : {
            type: "select",
            key: c.key,
            label: c.label,
            description: c.description,
            defaultValue: c.defaultValue,
            choices: c.choices.map((ch) => ({
              value: ch.value,
              label: ch.label,
              description: ch.description,
            })),
          },
    );
    return {
      controls,
      options: (res.options ?? {}) as Record<string, unknown>,
      error: res.error ?? null,
    };
  } catch (error) {
    return {
      controls: [],
      options: {},
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function formatProviderSpec(provider: string, model?: string): string {
  const p = provider.trim();
  if (!p) return "";
  if (model && !p.includes("/")) {
    return `${p}/${model.trim()}`;
  }
  return p;
}

export async function resolveFirstAvailableProvider(paseo: PaseoApi): Promise<string> {
  const providers = await getAvailableProviders(paseo);
  const preferredOrder = ["claude", "codex", "pi", "antigravity", "opencode", "omp"];
  for (const preferred of preferredOrder) {
    const match = providers.find((p) => p.id === preferred && p.available);
    if (match) return match.id;
  }
  const firstAvail = providers.find((p) => p.available);
  if (firstAvail) return firstAvail.id;
  if (providers.length > 0) return providers[0].id;
  throw new Error("No available agent providers found on this daemon");
}

export async function dispatchWorkerOnClient(
  client: PaseoApi,
  target: BatchDispatchTarget,
  options: {
    prompt: string;
    isolation: "worktree" | "directory";
    branchName?: string;
    baseBranch?: string;
    provider?: string;
    botId?: string;
  },
): Promise<BatchDispatchResult> {
  try {
    const providerSpec =
      options.provider || target.provider || (await resolveFirstAvailableProvider(client));

    let workspace: PaseoWorkspaceHandle;
    if (target.workspaceId) {
      workspace = client.workspaces.ref(target.workspaceId);
    } else if (options.isolation === "worktree") {
      try {
        workspace = await client.workspaces.create({
          title: target.title || undefined,
          source: {
            kind: "worktree",
            cwd: target.rootPath,
            ...(target.projectId ? { projectId: target.projectId } : {}),
            action: "branch-off",
            ...(options.branchName ? { branchName: options.branchName } : {}),
            ...(options.baseBranch ? { baseBranch: options.baseBranch } : {}),
          },
        });
      } catch (worktreeErr) {
        const message = worktreeErr instanceof Error ? worktreeErr.message : String(worktreeErr);
        if (message.toLowerCase().includes("git") || message.toLowerCase().includes("worktree")) {
          workspace = await client.workspaces.create({
            title: target.title || undefined,
            source: {
              kind: "directory",
              path: target.rootPath,
              ...(target.projectId ? { projectId: target.projectId } : {}),
            },
          });
        } else {
          throw worktreeErr;
        }
      }
    } else {
      workspace = await client.workspaces.create({
        title: target.title || undefined,
        source: {
          kind: "directory",
          path: target.rootPath,
          ...(target.projectId ? { projectId: target.projectId } : {}),
        },
      });
    }

    const agent = await workspace.agents.create({
      config: { provider: providerSpec },
      prompt: options.prompt,
      title: target.title || undefined,
      labels: options.botId ? { "fleet-bot/dispatched-by": options.botId } : undefined,
    });

    return {
      serverId: target.serverId,
      rootPath: target.rootPath,
      ok: true,
      workspaceId: workspace.id,
      agentId: agent.id,
    };
  } catch (error) {
    return {
      serverId: target.serverId,
      rootPath: target.rootPath,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function ensureBotSession(
  paseo: PaseoApi,
  store: BotStore,
  botId: string,
  options?: {
    forceNew?: boolean;
    providerOverride?: string;
    defaultProviderSetting?: string;
  },
): Promise<{
  bot: BotProfile;
  agentId: string;
  workspaceId: string | null;
  created: boolean;
}> {
  const bot = await store.getBot(botId);
  if (!bot) {
    throw new Error(`Bot "${botId}" not found`);
  }

  if (!options?.forceNew && bot.agentId) {
    try {
      const existing = await paseo.agents.ref(bot.agentId).refresh();
      if (existing && !existing.agent.archivedAt) {
        return {
          bot,
          agentId: existing.agent.id,
          workspaceId: existing.agent.workspaceId ?? bot.workspaceId ?? null,
          created: false,
        };
      }
    } catch {
      // Stale agent ID; fall through and create a fresh session
    }
  }

  const rawProvider =
    options?.providerOverride?.trim() ||
    bot.provider.trim() ||
    options?.defaultProviderSetting?.trim() ||
    (await resolveFirstAvailableProvider(paseo));

  const providerSpec = formatProviderSpec(rawProvider, bot.model);

  const botDir = store.getBotDir(bot.id);
  await mkdir(botDir, { recursive: true });
  const cwd = bot.defaultCwd?.trim() || botDir;

  let workspaceId = bot.workspaceId;
  let workspaceHandle: PaseoWorkspaceHandle | null = null;
  if (workspaceId && !options?.forceNew) {
    try {
      const ref = paseo.workspaces.ref(workspaceId);
      const snap = await ref.refresh();
      if (snap && !snap.archivingAt) {
        workspaceHandle = ref;
      }
    } catch {
      workspaceHandle = null;
    }
  }

  if (!workspaceHandle) {
    workspaceHandle = await paseo.workspaces.create({
      title: `Bot: ${bot.name}`,
      source: {
        kind: "directory",
        path: cwd,
      },
      metadata: {
        "fleet-bot.id": bot.id,
      },
    });
    workspaceId = workspaceHandle.id;
  }

  const hasProviderOptions = Object.keys(bot.providerOptions ?? {}).length > 0;
  const agentHandle = await workspaceHandle.agents.create({
    config: {
      provider: providerSpec,
      ...(bot.modeId ? { modeId: bot.modeId } : {}),
      ...(bot.thinkingOptionId ? { thinkingOptionId: bot.thinkingOptionId } : {}),
      ...(hasProviderOptions ? { options: bot.providerOptions } : {}),
    },
    title: bot.name,
    labels: {
      "fleet-bot/id": bot.id,
      "fleet-bot/role": "commander",
    },
    metadata: {
      "fleet-bot.id": bot.id,
    },
  });

  const updatedBot = await store.updateBot(bot.id, {
    agentId: agentHandle.id,
    workspaceId: workspaceId ?? null,
    ...(bot.provider ? {} : { provider: rawProvider }),
  });

  return {
    bot: updatedBot,
    agentId: agentHandle.id,
    workspaceId: workspaceId ?? null,
    created: true,
  };
}

export async function applyBotRuntimeConfig(
  paseo: PaseoApi,
  store: BotStore,
  input: {
    botId: string;
    provider?: string;
    model?: string | null;
    modeId?: string | null;
    thinkingOptionId?: string | null;
    providerOptions?: Record<string, unknown>;
    applyToSession: boolean;
    defaultProviderSetting?: string;
  },
): Promise<{
  bot: BotProfile;
  agentId: string | null;
  appliedLive: boolean;
  sessionRecreated: boolean;
}> {
  const current = await store.getBot(input.botId);
  if (!current) {
    throw new Error(`Bot "${input.botId}" not found`);
  }

  const providerChanged =
    input.provider !== undefined && input.provider.trim() !== current.provider;
  const modelChanged =
    input.model !== undefined && (input.model?.trim() || undefined) !== current.model;
  const modeChanged =
    input.modeId !== undefined && (input.modeId?.trim() || undefined) !== current.modeId;
  const thinkingChanged =
    input.thinkingOptionId !== undefined &&
    (input.thinkingOptionId?.trim() || undefined) !== current.thinkingOptionId;
  const optionsChanged = input.providerOptions !== undefined;

  const updatedBot = await store.updateBot(input.botId, {
    ...(input.provider !== undefined ? { provider: input.provider.trim() } : {}),
    ...(input.model !== undefined ? { model: input.model?.trim() || null } : {}),
    ...(input.modeId !== undefined ? { modeId: input.modeId?.trim() || null } : {}),
    ...(input.thinkingOptionId !== undefined
      ? { thinkingOptionId: input.thinkingOptionId?.trim() || null }
      : {}),
    ...(input.providerOptions !== undefined ? { providerOptions: input.providerOptions } : {}),
  });

  if (!input.applyToSession) {
    return {
      bot: updatedBot,
      agentId: updatedBot.agentId ?? null,
      appliedLive: false,
      sessionRecreated: false,
    };
  }

  const coreLaunchChanged = providerChanged || modelChanged || modeChanged || thinkingChanged;
  if (!coreLaunchChanged && optionsChanged && updatedBot.agentId) {
    try {
      await paseo.agents.ref(updatedBot.agentId).setOptions(updatedBot.providerOptions);
      return {
        bot: updatedBot,
        agentId: updatedBot.agentId,
        appliedLive: true,
        sessionRecreated: false,
      };
    } catch {
      // Provider does not support live option patching; recreate session with new config
    }
  }

  if (coreLaunchChanged || optionsChanged || !updatedBot.agentId) {
    const ensured = await ensureBotSession(paseo, store, updatedBot.id, {
      forceNew: true,
      defaultProviderSetting: input.defaultProviderSetting,
    });
    return {
      bot: ensured.bot,
      agentId: ensured.agentId,
      appliedLive: false,
      sessionRecreated: true,
    };
  }

  return {
    bot: updatedBot,
    agentId: updatedBot.agentId ?? null,
    appliedLive: false,
    sessionRecreated: false,
  };
}

export async function reloadBotSession(
  paseo: PaseoApi,
  store: BotStore,
  botId: string,
): Promise<{ reloaded: boolean; message: string }> {
  const bot = await store.getBot(botId);
  if (!bot) {
    throw new Error(`Bot "${botId}" not found`);
  }
  if (!bot.agentId) {
    return { reloaded: false, message: "No active session to reload yet." };
  }
  await paseo.agents.ref(bot.agentId).reload();
  return { reloaded: true, message: `Reloaded session ${bot.agentId}` };
}
