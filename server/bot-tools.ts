import type { PaseoApi } from "@getpaseo/client";
import type { AgentTimelineItem } from "@getpaseo/protocol/agent-types";
import {
  type AgentToolDefinition,
  defineAgentTool,
  type PluginServerContext,
} from "@getpaseo/plugin/server";
import { z } from "zod";
import { isFleetBotSession, isSubagent } from "../shared/agent-filters";
import {
  AutoFixPolicySchema,
  type BatchDispatchResult,
  type BotProfile,
  type DaemonHostInfo,
  projectMetaKey,
  ScheduleKindSchema,
  ScheduleNotifyPolicySchema,
  ScheduleStatusSchema,
} from "../shared/schemas";
import type { AppHostBridge } from "./app-bridge";
import {
  dispatchWorkerOnClient,
  listAllKnownHosts,
  listProjectsWithFallback,
  resolveHostIdentifier,
  withHostClient,
} from "./host-pool";
import type { BotStore } from "./storage";

function summarizeTimelineItem(item: AgentTimelineItem): string {
  switch (item.type) {
    case "user_message":
      return `[user] ${item.text.slice(0, 400)}`;
    case "assistant_message":
      return `[assistant] ${item.text.slice(0, 800)}`;
    case "reasoning":
      return `[reasoning] ${item.text.slice(0, 200)}`;
    case "tool_call":
      return `[tool:${item.name} (${item.status})]`;
    case "error":
      return `[error] ${item.message}`;
    case "notification":
      return `[${item.level}] ${item.message}`;
    case "todo":
      return `[todo] ${item.items.length} items`;
    case "compaction":
      return `[compaction:${item.status}]`;
    case "plugin":
      return `[plugin:${item.kind}]`;
    case "provider_switch":
      return `[provider_switch:${item.fromProvider}->${item.toProvider}]`;
  }
}

async function resolveTargetHosts(
  paseo: PaseoApi,
  bridge: AppHostBridge | null | undefined,
  serverQuery?: string,
): Promise<{ targets: DaemonHostInfo[]; notFoundQuery?: string }> {
  const { hosts } = await listAllKnownHosts(paseo, bridge);
  if (serverQuery?.trim()) {
    const matched = resolveHostIdentifier(hosts, serverQuery);
    if (!matched) {
      return { targets: [], notFoundQuery: serverQuery };
    }
    return { targets: [matched] };
  }
  return { targets: hosts.filter((h) => h.reachable) };
}

function assertHostAllowed(bot: BotProfile, serverId: string): string | null {
  const allowed = bot.allowedHosts ?? [];
  if (allowed.length === 0) return null;
  if (allowed.includes(serverId)) return null;
  return `Server "${serverId}" is blocked by this Bot's allowedHosts guardrail (${allowed.join(", ")}).`;
}

export function createBotTools(options: {
  bot: BotProfile;
  store: BotStore;
  notifications: PluginServerContext["notifications"];
  bridge?: AppHostBridge | null;
}): AgentToolDefinition[] {
  const { bot, store, notifications, bridge } = options;
  const botId = bot.id;
  const groups = bot.enabledToolGroups;
  const tools: AgentToolDefinition[] = [];

  if (groups.fleetRead) {
    tools.push(
      defineAgentTool({
        name: "fleet_list_hosts",
        title: "List Fleet Hosts",
        description:
          "List the local Paseo daemon (self), daemon-linked hosts, and all remote servers bridged through the connected Paseo App.",
        input: z.object({}),
        async execute(_input, { paseo }) {
          const directory = await listAllKnownHosts(paseo, bridge);
          return {
            text: JSON.stringify(directory, null, 2),
            structuredContent: directory,
          };
        },
      }),
      defineAgentTool({
        name: "fleet_list_projects",
        title: "List Fleet Projects",
        description:
          "List Paseo projects across one or all reachable hosts (supports matching by serverId or host label such as 'gpu-node-1').",
        input: z.object({
          serverId: z
            .string()
            .optional()
            .describe("Optional serverId or host label (e.g. 'gpu-node-1'). Omit to query all reachable hosts."),
        }),
        async execute({ serverId }, { paseo }) {
          const { targets, notFoundQuery } = await resolveTargetHosts(paseo, bridge, serverId);
          if (notFoundQuery) {
            return {
              text: `Host "${notFoundQuery}" was not found among reachable daemon or app-bridged hosts. Call fleet_list_hosts to inspect available hosts.`,
              isError: true,
            };
          }

          const metaMap = await store.getProjectMetaMap();
          const results: Array<{
            serverId: string;
            label: string;
            channel: string;
            projects: Array<{
              projectId: string;
              name: string;
              rootPath: string;
              kind: string;
              alias?: string;
              isCore: boolean;
              assignedBotIds: string[];
              assignedToThisBot: boolean;
              tags: string[];
              defaultProvider?: string;
              notes?: string;
            }>;
            error?: string;
          }> = [];

          for (const host of targets) {
            try {
              const rawProjects =
                host.channel === "app_bridge" && bridge
                  ? await bridge.execute<
                      Array<{ projectId: string; name: string; rootPath: string; kind: string }>
                    >(host.serverId, "list_projects", {})
                  : await withHostClient(paseo, host.serverId, (client) =>
                      listProjectsWithFallback(client),
                    );

              results.push({
                serverId: host.serverId,
                label: host.label,
                channel: host.channel ?? "daemon",
                projects: rawProjects.map((p) => {
                  const meta = metaMap[projectMetaKey(host.serverId, p.rootPath)];
                  const assignedBotIds = meta?.assignedBotIds ?? [];
                  return {
                    projectId: p.projectId,
                    name: p.name,
                    rootPath: p.rootPath,
                    kind: p.kind,
                    ...(meta?.alias ? { alias: meta.alias } : {}),
                    isCore: Boolean(meta?.isCore),
                    assignedBotIds,
                    assignedToThisBot: assignedBotIds.includes(botId),
                    tags: meta?.tags ?? [],
                    ...(meta?.defaultProvider ? { defaultProvider: meta.defaultProvider } : {}),
                    ...(meta?.notes ? { notes: meta.notes } : {}),
                  };
                }),
              });
            } catch (error) {
              results.push({
                serverId: host.serverId,
                label: host.label,
                channel: host.channel ?? "daemon",
                projects: [],
                error: error instanceof Error ? error.message : String(error),
              });
            }
          }

          return {
            text: JSON.stringify(results, null, 2),
            structuredContent: { hosts: results },
          };
        },
      }),
      defineAgentTool({
        name: "fleet_list_workspaces",
        title: "List Fleet Workspaces",
        description:
          "List active workspaces across one or all reachable hosts (supports serverId or host label).",
        input: z.object({
          serverId: z.string().optional().describe("Optional serverId or host label."),
          includeBackground: z.boolean().optional().default(false),
        }),
        async execute({ serverId, includeBackground }, { paseo }) {
          const { targets, notFoundQuery } = await resolveTargetHosts(paseo, bridge, serverId);
          if (notFoundQuery) {
            return {
              text: `Host "${notFoundQuery}" not found.`,
              isError: true,
            };
          }

          type WsEntry = {
            id: string;
            title: string | null;
            name: string;
            projectId: string;
            rootPath: string;
            directory?: string;
            status: string;
            kind: string;
          };

          const results: Array<{
            serverId: string;
            label: string;
            workspaces: WsEntry[];
            error?: string;
          }> = [];

          for (const host of targets) {
            try {
              const workspaces =
                host.channel === "app_bridge" && bridge
                  ? await bridge.execute<WsEntry[]>(host.serverId, "list_workspaces", {
                      includeBackground,
                    })
                  : await withHostClient(paseo, host.serverId, async (client) => {
                      const list = await client.workspaces.list({ includeBackground });
                      return list.entries.map((w) => ({
                        id: w.id,
                        title: w.title ?? null,
                        name: w.name,
                        projectId: w.projectId,
                        rootPath: w.projectRootPath,
                        directory: w.workspaceDirectory,
                        status: w.status,
                        kind: w.workspaceKind,
                      }));
                    });
              results.push({
                serverId: host.serverId,
                label: host.label,
                workspaces,
              });
            } catch (error) {
              results.push({
                serverId: host.serverId,
                label: host.label,
                workspaces: [],
                error: error instanceof Error ? error.message : String(error),
              });
            }
          }

          return {
            text: JSON.stringify(results, null, 2),
            structuredContent: { hosts: results },
          };
        },
      }),
      defineAgentTool({
        name: "fleet_list_workers",
        title: "List Fleet Workers",
        description:
          "List agents across one or all reachable hosts (supports serverId or host label), excluding subagents by default.",
        input: z.object({
          serverId: z.string().optional().describe("Optional serverId or host label."),
          needsAttentionOnly: z.boolean().optional().default(false),
          includeBackground: z.boolean().optional().default(false),
          includeSubagents: z.boolean().optional().default(false),
        }),
        async execute({ serverId, needsAttentionOnly, includeBackground, includeSubagents }, { paseo }) {
          const { targets, notFoundQuery } = await resolveTargetHosts(paseo, bridge, serverId);
          if (notFoundQuery) {
            return {
              text: `Host "${notFoundQuery}" not found.`,
              isError: true,
            };
          }

          type WorkerSummary = {
            serverId: string;
            hostLabel: string;
            agentId: string;
            workspaceId?: string;
            title: string | null;
            provider: string;
            status: string;
            requiresAttention: boolean;
            attentionReason: string | null;
            pendingPermissionsCount: number;
            cwd: string;
            updatedAt: string;
            isSubagent?: boolean;
            isFleetBot?: boolean;
          };

          const workers: WorkerSummary[] = [];
          const errors: Array<{ serverId: string; error: string }> = [];

          for (const host of targets) {
            try {
              const hostWorkers =
                host.channel === "app_bridge" && bridge
                  ? await bridge.execute<WorkerSummary[]>(host.serverId, "list_workers", {
                      includeBackground,
                      hostLabel: host.label,
                    })
                  : await withHostClient(paseo, host.serverId, async (client) => {
                      const res = await client.agents.list({ includeBackground });
                      return res.entries.map((entry) => {
                        const a = entry.agent;
                        return {
                          serverId: host.serverId,
                          hostLabel: host.label,
                          agentId: a.id,
                          workspaceId: a.workspaceId,
                          title: a.title,
                          provider: a.provider,
                          status: a.status,
                          requiresAttention: Boolean(a.requiresAttention),
                          attentionReason: a.attentionReason ?? null,
                          pendingPermissionsCount: a.pendingPermissions.length,
                          cwd: a.cwd,
                          updatedAt: a.updatedAt,
                          isSubagent: isSubagent(a),
                          isFleetBot: isFleetBotSession(a),
                        };
                      });
                    });

              for (const w of hostWorkers) {
                if (w.isFleetBot) continue;
                if (!includeSubagents && w.isSubagent) continue;
                const needs =
                  w.requiresAttention || w.pendingPermissionsCount > 0 || w.status === "error";
                if (needsAttentionOnly && !needs) continue;
                workers.push(w);
              }
            } catch (error) {
              errors.push({
                serverId: host.serverId,
                error: error instanceof Error ? error.message : String(error),
              });
            }
          }

          const payload = { workers, errors };
          return {
            text: JSON.stringify(payload, null, 2),
            structuredContent: payload,
          };
        },
      }),
      defineAgentTool({
        name: "fleet_inspect_worker",
        title: "Inspect Fleet Worker",
        description:
          "Inspect a worker agent's status, pending permissions, error state, and recent timeline turns.",
        input: z.object({
          serverId: z.string().min(1).describe("Target serverId or host label."),
          agentId: z.string().min(1),
          timelineLimit: z.number().int().min(1).max(30).optional().default(10),
        }),
        async execute({ serverId, agentId, timelineLimit }, { paseo }) {
          const { targets, notFoundQuery } = await resolveTargetHosts(paseo, bridge, serverId);
          if (notFoundQuery || targets.length === 0) {
            return {
              text: `Host "${serverId}" not found.`,
              isError: true,
            };
          }
          const host = targets[0];

          const summary =
            host.channel === "app_bridge" && bridge
              ? await bridge.execute<Record<string, unknown>>(host.serverId, "inspect_worker", {
                  agentId,
                  timelineLimit,
                })
              : await withHostClient(paseo, host.serverId, async (client) => {
                  const handle = client.agents.ref(agentId);
                  const [refreshed, timeline] = await Promise.all([
                    handle.refresh(),
                    handle.timeline.refetch({ direction: "tail", limit: timelineLimit }),
                  ]);
                  const a = refreshed?.agent ?? null;
                  return {
                    serverId: host.serverId,
                    agentId,
                    status: a?.status ?? "unknown",
                    title: a?.title ?? null,
                    provider: a?.provider ?? null,
                    cwd: a?.cwd ?? null,
                    requiresAttention: a?.requiresAttention ?? false,
                    attentionReason: a?.attentionReason ?? null,
                    lastError: a?.lastError ?? null,
                    pendingPermissions: a?.pendingPermissions ?? [],
                    recentTimeline: timeline.entries.map((e) => ({
                      timestamp: e.timestamp,
                      summary: summarizeTimelineItem(e.item),
                    })),
                  };
                });

          return {
            text: JSON.stringify(summary, null, 2),
            structuredContent: summary,
          };
        },
      }),
    );
  }

  if (groups.workerDispatch) {
    tools.push(
      defineAgentTool({
        name: "fleet_dispatch_worker",
        title: "Dispatch Fleet Worker",
        description:
          "Create an isolated worktree (or directory) workspace or reuse an existing workspace on a target host (supports serverId or host label), and start a worker agent with a task prompt.",
        input: z.object({
          serverId: z.string().min(1).describe("Target serverId or host label (from fleet_list_hosts)."),
          projectPath: z.string().min(1).describe("Absolute root path of the project on the target server."),
          projectId: z.string().optional(),
          workspaceId: z.string().optional().describe("Optional existing workspaceId to reuse."),
          title: z.string().optional().describe("Short title for the workspace and worker agent."),
          isolation: z.enum(["worktree", "directory"]).optional().default("worktree"),
          branchName: z.string().optional(),
          baseBranch: z.string().optional(),
          provider: z.string().optional().describe("Optional provider or provider/model override."),
          prompt: z.string().min(1).describe("Task instructions for the worker agent."),
        }),
        async execute(input, { paseo }) {
          const { targets, notFoundQuery } = await resolveTargetHosts(
            paseo,
            bridge,
            input.serverId,
          );
          if (notFoundQuery || targets.length === 0) {
            return {
              text: `Host "${input.serverId}" not found.`,
              isError: true,
            };
          }
          const host = targets[0];

          const latestBot = (await store.getBot(botId)) ?? bot;
          const blockedMsg = assertHostAllowed(latestBot, host.serverId);
          if (blockedMsg) {
            return {
              text: blockedMsg,
              structuredContent: { ok: false, error: blockedMsg },
              isError: true,
            };
          }

          const result: BatchDispatchResult =
            host.channel === "app_bridge" && bridge
              ? await bridge.execute<BatchDispatchResult>(host.serverId, "dispatch_worker", {
                  projectId: input.projectId,
                  rootPath: input.projectPath,
                  workspaceId: input.workspaceId,
                  title: input.title,
                  isolation: input.isolation,
                  branchName: input.branchName,
                  baseBranch: input.baseBranch,
                  provider: input.provider,
                  prompt: input.prompt,
                  botId,
                })
              : await withHostClient(paseo, host.serverId, (client) =>
                  dispatchWorkerOnClient(
                    client,
                    {
                      serverId: host.serverId,
                      projectId: input.projectId,
                      rootPath: input.projectPath,
                      workspaceId: input.workspaceId,
                      title: input.title,
                      provider: input.provider,
                    },
                    {
                      prompt: input.prompt,
                      isolation: input.isolation,
                      branchName: input.branchName,
                      baseBranch: input.baseBranch,
                      provider: input.provider,
                      botId,
                    },
                  ),
                );

          return {
            text: JSON.stringify(result, null, 2),
            structuredContent: result,
            isError: !result.ok,
          };
        },
      }),
      defineAgentTool({
        name: "fleet_send_worker",
        title: "Send Follow-Up to Worker",
        description: "Send a follow-up prompt to an existing worker agent on a target host.",
        input: z.object({
          serverId: z.string().min(1).describe("Target serverId or host label."),
          agentId: z.string().min(1),
          prompt: z.string().min(1),
          behavior: z.enum(["queue", "steer", "interrupt"]).optional().default("queue"),
        }),
        async execute({ serverId, agentId, prompt, behavior }, { paseo }) {
          const { targets, notFoundQuery } = await resolveTargetHosts(paseo, bridge, serverId);
          if (notFoundQuery || targets.length === 0) {
            return {
              text: `Host "${serverId}" not found.`,
              isError: true,
            };
          }
          const host = targets[0];

          const latestBot = (await store.getBot(botId)) ?? bot;
          const blockedMsg = assertHostAllowed(latestBot, host.serverId);
          if (blockedMsg) {
            return {
              text: blockedMsg,
              structuredContent: { ok: false, error: blockedMsg },
              isError: true,
            };
          }

          if (host.channel === "app_bridge" && bridge) {
            await bridge.execute(host.serverId, "send_worker", {
              agentId,
              prompt,
              behavior,
            });
          } else {
            await withHostClient(paseo, host.serverId, async (client) => {
              const handle = client.agents.ref(agentId);
              try {
                await handle.send(prompt, { activeTurnBehavior: behavior });
              } catch (error) {
                const msg = error instanceof Error ? error.message : String(error);
                if (
                  msg.toLowerCase().includes("activeturnbehavior") ||
                  msg.toLowerCase().includes("queue")
                ) {
                  await handle.send(prompt);
                } else {
                  throw error;
                }
              }
            });
          }

          const payload = { ok: true, serverId: host.serverId, agentId, behavior };
          return {
            text: `Follow-up sent to ${agentId} on ${host.label} (${behavior}).`,
            structuredContent: payload,
          };
        },
      }),
    );
  }

  tools.push(
    defineAgentTool({
      name: "bot_read_context",
      title: "Read Bot Context",
      description:
        "Read GLOBAL_POLICY.md, USER.md, SYSTEM_PROMPT.md, SOUL.md, MEMORY.md, HEARTBEAT.md, today's daily notes, and recent registered artifacts.",
      input: z.object({}),
      async execute() {
        const [latestBot, docs, artifacts] = await Promise.all([
          store.getBot(botId),
          store.getBotDocs(botId),
          store.listArtifacts(botId),
        ]);
        const payload = {
          bot: latestBot,
          ...docs,
          artifacts: artifacts.slice(0, 30),
        };
        return {
          text: [
            "# GLOBAL_POLICY.md",
            docs.globalPolicy,
            "",
            "# USER.md",
            docs.userProfile,
            "",
            "# SYSTEM_PROMPT.md",
            docs.systemPrompt,
            "",
            "# SOUL.md",
            docs.soul,
            "",
            "# MEMORY.md",
            docs.memory,
            "",
            "# HEARTBEAT.md",
            docs.heartbeat,
            ...(docs.dailyMemory
              ? ["", `# memory/${docs.dailyDate}.md`, docs.dailyMemory]
              : []),
          ].join("\n"),
          structuredContent: payload,
        };
      },
    }),
  );

  if (groups.memoryWrite) {
    tools.push(
      defineAgentTool({
        name: "bot_update_memory",
        title: "Update Core Memory",
        description:
          "Update this Bot's MEMORY.md. Only persist durable facts (architecture, server roles, user preferences); never log transient errors.",
        input: z.object({
          mode: z.enum(["append", "replace"]).default("append"),
          content: z.string().min(1),
        }),
        async execute({ mode, content }) {
          const updated = await store.updateMemory(botId, mode, content);
          return {
            text: `Updated MEMORY.md for ${botId} (${mode}, ${updated.length} chars).`,
            structuredContent: { botId, mode, length: updated.length },
          };
        },
      }),
      defineAgentTool({
        name: "bot_append_daily_note",
        title: "Append Daily Episodic Note",
        description:
          "Append a timestamped transient observation or task summary to memory/YYYY-MM-DD.md instead of polluting core MEMORY.md.",
        input: z.object({
          note: z.string().min(1),
        }),
        async execute({ note }) {
          const res = await store.appendDailyNote(botId, note);
          return {
            text: `Appended note to memory/${res.date}.md`,
            structuredContent: { botId, date: res.date, length: res.content.length },
          };
        },
      }),
    );
  }

  if (groups.artifacts) {
    tools.push(
      defineAgentTool({
        name: "fleet_register_artifact",
        title: "Register Output Artifact",
        description:
          "Register an output file produced on a host so the user can locate, copy, or preview it in the Bot inspector.",
        input: z.object({
          serverId: z.string().min(1),
          filePath: z.string().min(1),
          label: z.string().optional(),
          mimeType: z.string().optional(),
          producedByAgentId: z.string().optional(),
        }),
        async execute(input) {
          const artifact = await store.addArtifact({
            botId,
            serverId: input.serverId,
            filePath: input.filePath,
            label: input.label,
            mimeType: input.mimeType,
            producedByAgentId: input.producedByAgentId,
          });
          return {
            text: `Registered artifact: ${artifact.filePath} on ${artifact.serverId}`,
            structuredContent: artifact,
          };
        },
      }),
    );
  }

  if (groups.notifications) {
    tools.push(
      defineAgentTool({
        name: "bot_notify_user",
        title: "Notify User",
        description:
          "Send a desktop/mobile notification to the user when a task is blocked, needs input, or completed an important milestone.",
        input: z.object({
          title: z.string().min(1).max(160),
          body: z.string().min(1).max(500),
          targetServerId: z.string().optional(),
          targetAgentId: z.string().optional(),
        }),
        async execute({ title, body, targetServerId, targetAgentId }) {
          const res = await notifications.send({
            title,
            body,
            open: targetAgentId
              ? { type: "agent", agentId: targetAgentId }
              : { type: "screen", screenId: "bot", params: { botId } },
            data: targetAgentId
              ? { kind: "bot_alert", botId, serverId: targetServerId ?? "", agentId: targetAgentId }
              : { kind: "bot_alert", botId },
          });
          return {
            text: `Notification ${res.status}`,
            structuredContent: res,
          };
        },
      }),
    );
  }

  if (groups.schedules !== false) {
    tools.push(
      defineAgentTool({
        name: "fleet_schedule_followup",
        title: "Schedule Delayed or Recurring Follow-Up",
        description:
          "Schedule a delayed one-shot or recurring check-in for this Bot (e.g. wake up after 120 minutes to verify a GPU training job and automatically diagnose/fix overnight failures). Supports host labels like 'gpu-node-1'.",
        input: z.object({
          title: z.string().min(1).max(140),
          prompt: z
            .string()
            .min(1)
            .max(4000)
            .describe("Instructions this Bot will execute when the timer fires."),
          kind: ScheduleKindSchema.optional().default("once"),
          delayMinutes: z
            .number()
            .int()
            .min(1)
            .max(10080)
            .optional()
            .describe("For kind='once': minutes from now before triggering (default 60)."),
          runAt: z.string().optional().describe("Optional explicit ISO timestamp for kind='once'."),
          intervalMinutes: z
            .number()
            .int()
            .min(5)
            .max(10080)
            .optional()
            .describe("For kind='interval': repeat interval in minutes (min 5, default 60)."),
          serverId: z
            .string()
            .optional()
            .describe("Optional serverId or host label (e.g. 'gpu-node-1')."),
          projectId: z.string().optional(),
          rootPath: z.string().optional(),
          agentId: z.string().optional(),
          autoFixPolicy: AutoFixPolicySchema.optional().default("notify_and_fix"),
          notifyPolicy: ScheduleNotifyPolicySchema.optional().default("issues_only"),
          maxFollowUps: z.number().int().min(1).max(20).optional().default(6),
          parentScheduleId: z
            .string()
            .optional()
            .describe("Set when chaining a follow-up from an active scheduled run."),
        }),
        async execute(input, { paseo }) {
          let resolvedServerId: string | undefined;
          let resolvedHostLabel: string | undefined;

          if (input.serverId?.trim()) {
            const { targets, notFoundQuery } = await resolveTargetHosts(
              paseo,
              bridge,
              input.serverId,
            );
            if (notFoundQuery || targets.length === 0) {
              return {
                text: `Host "${input.serverId}" not found.`,
                isError: true,
              };
            }
            const host = targets[0];
            const latestBot = (await store.getBot(botId)) ?? bot;
            const blockedMsg = assertHostAllowed(latestBot, host.serverId);
            if (blockedMsg) {
              return {
                text: blockedMsg,
                structuredContent: { ok: false, error: blockedMsg },
                isError: true,
              };
            }
            resolvedServerId = host.serverId;
            resolvedHostLabel = host.label;
          }

          try {
            const schedule = await store.createSchedule({
              botId,
              title: input.title,
              prompt: input.prompt,
              kind: input.kind,
              delayMinutes: input.delayMinutes,
              runAt: input.runAt,
              intervalMinutes: input.intervalMinutes,
              ...(resolvedServerId || input.rootPath || input.projectId || input.agentId
                ? {
                    target: {
                      ...(resolvedServerId ? { serverId: resolvedServerId } : {}),
                      ...(resolvedHostLabel ? { hostLabel: resolvedHostLabel } : {}),
                      ...(input.projectId ? { projectId: input.projectId } : {}),
                      ...(input.rootPath ? { rootPath: input.rootPath } : {}),
                      ...(input.agentId ? { agentId: input.agentId } : {}),
                    },
                  }
                : {}),
              autoFixPolicy: input.autoFixPolicy,
              notifyPolicy: input.notifyPolicy,
              maxFollowUps: input.maxFollowUps,
              parentScheduleId: input.parentScheduleId,
              createdBy: "bot",
            });

            return {
              text: JSON.stringify(
                {
                  id: schedule.id,
                  title: schedule.title,
                  kind: schedule.kind,
                  nextRunAt: schedule.nextRunAt,
                  autoFixPolicy: schedule.autoFixPolicy,
                  chainDepth: schedule.chainDepth,
                  maxFollowUps: schedule.maxFollowUps,
                  target: schedule.target,
                },
                null,
                2,
              ),
              structuredContent: schedule,
            };
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            return {
              text: `${message} Call bot_notify_user to alert the human.`,
              isError: true,
            };
          }
        },
      }),
      defineAgentTool({
        name: "fleet_list_schedules",
        title: "List Bot Schedules",
        description: "List active, paused, or completed scheduled tasks for this Bot or across all Bots.",
        input: z.object({
          allBots: z.boolean().optional().default(false),
          status: ScheduleStatusSchema.optional(),
        }),
        async execute({ allBots, status }) {
          const schedules = await store.listSchedules({
            botId: allBots ? undefined : botId,
            status,
          });
          return {
            text: JSON.stringify(schedules, null, 2),
            structuredContent: { schedules },
          };
        },
      }),
      defineAgentTool({
        name: "fleet_cancel_schedule",
        title: "Cancel Scheduled Follow-Up",
        description: "Cancel a scheduled follow-up task by scheduleId.",
        input: z.object({
          scheduleId: z.string().min(1),
        }),
        async execute({ scheduleId }) {
          const existing = await store.getSchedule(scheduleId);
          if (!existing) {
            return {
              text: `Schedule "${scheduleId}" not found.`,
              isError: true,
            };
          }
          const updated = await store.updateSchedule(scheduleId, { status: "cancelled" });
          return {
            text: `Cancelled schedule "${updated.title}" (${updated.id}).`,
            structuredContent: updated,
          };
        },
      }),
    );
  }

  return tools;
}
