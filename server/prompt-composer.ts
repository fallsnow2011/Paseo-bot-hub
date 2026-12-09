import type {
  BotDocs,
  BotProfile,
  DaemonHostInfo,
  FleetProjectMeta,
  ScheduledTask,
} from "../shared/schemas";

const MAX_MEMORY_CHARS = 16000;
const MAX_DAILY_CHARS = 6000;

export function truncateSection(text: string, maxChars: number): { value: string; truncated: boolean } {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) {
    return { value: trimmed, truncated: false };
  }
  const head = trimmed.slice(0, maxChars);
  return {
    value: `${head}\n\n[Truncated at ${maxChars} chars — call \`bot_read_context\` to inspect full memory.]`,
    truncated: true,
  };
}

export function describeEnabledToolGroups(bot: BotProfile): string[] {
  const groups = bot.enabledToolGroups;
  const lines: string[] = [];
  if (groups.fleetRead) {
    lines.push(
      "- `fleet_list_hosts`, `fleet_list_projects`, `fleet_list_workspaces`, `fleet_list_workers`, `fleet_inspect_worker`: Inspect connected hosts, projects, workspaces, and worker status.",
    );
  }
  if (groups.workerDispatch) {
    lines.push(
      "- `fleet_dispatch_worker`, `fleet_send_worker`: Launch isolated worktree workers and send follow-up instructions.",
    );
  }
  lines.push("- `bot_read_context`: Read full policy, user profile, system prompt, soul, memory, heartbeat, and today's daily log.");
  if (groups.memoryWrite) {
    lines.push(
      "- `bot_update_memory`, `bot_append_daily_note`: Persist durable learnings to `MEMORY.md` or log session notes to `memory/YYYY-MM-DD.md`.",
    );
  }
  if (groups.artifacts) {
    lines.push("- `fleet_register_artifact`: Register generated reports/charts/files for the user.");
  }
  if (groups.notifications) {
    lines.push("- `bot_notify_user`: Send a desktop/mobile push alert when blocked or finished.");
  }
  if (groups.schedules !== false) {
    lines.push(
      "- `fleet_schedule_followup`, `fleet_list_schedules`, `fleet_cancel_schedule`: Schedule delayed one-shot or recurring follow-ups (e.g., check a 2h GPU training run and auto-fix overnight failures).",
    );
  }
  return lines;
}

export function composeBotSystemPrompt(input: {
  bot: BotProfile;
  docs: BotDocs;
  daemonHosts: DaemonHostInfo[];
  assignedProjects?: FleetProjectMeta[];
  activeSchedules?: ScheduledTask[];
}): {
  prompt: string;
  memoryChars: number;
  memoryTruncated: boolean;
} {
  const { bot, docs, daemonHosts, assignedProjects = [], activeSchedules = [] } = input;
  const memResult = truncateSection(docs.memory, MAX_MEMORY_CHARS);
  const dailyResult = truncateSection(docs.dailyMemory, MAX_DAILY_CHARS);

  const allowedSet = new Set(bot.allowedHosts ?? []);
  const hostsText = daemonHosts.length
    ? daemonHosts
        .map((h) => {
          const allowedTag =
            allowedSet.size > 0 && !allowedSet.has(h.serverId) ? ", RESTRICTED" : "";
          return `- ${h.label} (serverId: \`${h.serverId}\`${h.isSelf ? ", local self" : ""}, status: ${h.status}${h.reachable ? ", reachable" : ""}${allowedTag})`;
        })
        .join("\n")
    : "- Only local daemon host available (no remote daemon hosts linked yet).";

  const guardrailLines =
    allowedSet.size > 0
      ? [
          "",
          `> Host Guardrail: Worker dispatch is restricted to allowed serverIds: \`${Array.from(allowedSet).join("`, `")}\`.`,
        ]
      : [];

  const assignedSection =
    assignedProjects.length > 0
      ? [
          "",
          "## Assigned Projects Scope",
          ...assignedProjects.slice(0, 30).map((p) => {
            const label = p.alias || p.rootPath;
            const tagsPart = p.tags.length > 0 ? ` tags=[${p.tags.join(", ")}]` : "";
            const notesPart = p.notes ? ` — ${p.notes.slice(0, 120)}` : "";
            return `- **${label}** (serverId: \`${p.serverId}\`, path: \`${p.rootPath}\`${p.isCore ? ", CORE" : ""}${tagsPart})${notesPart}`;
          }),
        ]
      : [];

  const schedulesSection =
    activeSchedules.length > 0
      ? [
          "",
          "## Active Scheduled Follow-Ups",
          ...activeSchedules.slice(0, 15).map(
            (s) =>
              `- [${s.id}] **${s.title}** (next: ${s.nextRunAt ?? "unscheduled"}, policy: ${s.autoFixPolicy}, round ${s.chainDepth + 1}/${s.maxFollowUps})`,
          ),
        ]
      : [];

  const prompt = [
    `# Bot Hub Identity`,
    `You are **${bot.name}** (botId: \`${bot.id}\`), a cross-server control-plane Bot inside Paseo.`,
    "",
    "## Enabled Cross-Host Tools",
    ...describeEnabledToolGroups(bot),
    "",
    "## Custom System Prompt (`SYSTEM_PROMPT.md`)",
    docs.systemPrompt.trim() || "(none)",
    "",
    "## Connected Daemon Hosts",
    hostsText,
    ...guardrailLines,
    ...assignedSection,
    ...schedulesSection,
    "",
    "## Global Policy (`GLOBAL_POLICY.md`)",
    docs.globalPolicy.trim(),
    "",
    "## Human Profile (`USER.md`)",
    docs.userProfile.trim() || "(empty)",
    "",
    "## Bot Persona (`SOUL.md`)",
    docs.soul.trim() || "(empty)",
    "",
    "## Core Memory (`MEMORY.md`)",
    memResult.value || "(empty)",
    ...(dailyResult.value
      ? ["", `## Today's Daily Notes (\`memory/${docs.dailyDate}.md\`)`, dailyResult.value]
      : []),
  ].join("\n");

  return {
    prompt,
    memoryChars: docs.memory.length,
    memoryTruncated: memResult.truncated,
  };
}
