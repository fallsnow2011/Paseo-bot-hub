import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import {
  AutoFixPolicySchema,
  BatchDispatchResultSchema,
  BatchDispatchTargetSchema,
  BotDocsSchema,
  BotIdSchema,
  BotProfileSchema,
  BotQuickPromptSchema,
  BotToolGroupsSchema,
  BridgeHostSummarySchema,
  DaemonHostInfoSchema,
  FleetArtifactRefSchema,
  FleetProjectMetaSchema,
  ProviderControlSchema,
  ProviderOptionSchema,
  ScheduledTaskSchema,
  ScheduleKindSchema,
  ScheduleNotifyPolicySchema,
  ScheduleStatusSchema,
  ScheduleTargetSchema,
} from "./schemas";

export const botsListRpc = defineRpc({
  name: "fleet_bot.bots.list",
  input: z.object({}),
  output: z.object({
    bots: z.array(BotProfileSchema),
    providers: z.array(ProviderOptionSchema),
    selfServerId: z.string(),
    selfLabel: z.string(),
    botsDir: z.string(),
  }),
});

export const botGetRpc = defineRpc({
  name: "fleet_bot.bots.get",
  input: z.object({
    botId: BotIdSchema,
  }),
  output: z.object({
    bot: BotProfileSchema,
    docs: BotDocsSchema,
    artifacts: z.array(FleetArtifactRefSchema),
  }),
});

export const botCreateRpc = defineRpc({
  name: "fleet_bot.bots.create",
  input: z.object({
    id: BotIdSchema,
    name: z.string().trim().min(1).max(80),
    description: z.string().max(300).default(""),
    icon: z.string().trim().min(1).max(48).default("Bot"),
    avatar: z.string().trim().min(1).max(48).default("dot-aurora"),
    provider: z.string().trim().default(""),
    model: z.string().trim().optional(),
    modeId: z.string().trim().optional(),
    thinkingOptionId: z.string().trim().optional(),
    defaultCwd: z.string().trim().optional(),
    tags: z.array(z.string().trim().min(1).max(40)).default([]),
    systemPrompt: z.string().optional(),
    soul: z.string().optional(),
    memory: z.string().optional(),
    heartbeat: z.string().optional(),
    quickPrompts: z.array(BotQuickPromptSchema).optional(),
    enabledToolGroups: BotToolGroupsSchema.optional(),
  }),
  output: z.object({
    bot: BotProfileSchema,
  }),
});

export const botUpdateRpc = defineRpc({
  name: "fleet_bot.bots.update",
  input: z.object({
    botId: BotIdSchema,
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().max(300).optional(),
    icon: z.string().trim().min(1).max(48).optional(),
    avatar: z.string().trim().min(1).max(48).optional(),
    provider: z.string().trim().optional(),
    model: z.string().trim().nullable().optional(),
    modeId: z.string().trim().nullable().optional(),
    thinkingOptionId: z.string().trim().nullable().optional(),
    providerOptions: z.record(z.string(), z.unknown()).optional(),
    enabledToolGroups: BotToolGroupsSchema.optional(),
    allowedHosts: z.array(z.string().trim().min(1)).optional(),
    quickPrompts: z.array(BotQuickPromptSchema).optional(),
    defaultCwd: z.string().trim().nullable().optional(),
    tags: z.array(z.string().trim().min(1).max(40)).optional(),
    agentId: z.string().trim().nullable().optional(),
    workspaceId: z.string().trim().nullable().optional(),
  }),
  output: z.object({
    bot: BotProfileSchema,
  }),
});

export const botDeleteRpc = defineRpc({
  name: "fleet_bot.bots.delete",
  input: z.object({
    botId: BotIdSchema,
  }),
  output: z.object({
    deleted: z.boolean(),
  }),
});

export const botSaveDocsRpc = defineRpc({
  name: "fleet_bot.bots.save_docs",
  input: z.object({
    botId: BotIdSchema,
    globalPolicy: z.string().optional(),
    userProfile: z.string().optional(),
    systemPrompt: z.string().optional(),
    soul: z.string().optional(),
    memory: z.string().optional(),
    heartbeat: z.string().optional(),
    dailyMemory: z.string().optional(),
  }),
  output: z.object({
    docs: BotDocsSchema,
  }),
});

export const botEnsureSessionRpc = defineRpc({
  name: "fleet_bot.bots.ensure_session",
  input: z.object({
    botId: BotIdSchema,
    forceNew: z.boolean().default(false),
    providerOverride: z.string().trim().optional(),
  }),
  output: z.object({
    bot: BotProfileSchema,
    agentId: z.string(),
    workspaceId: z.string().nullable(),
    created: z.boolean(),
  }),
});

export const providerControlsRpc = defineRpc({
  name: "fleet_bot.providers.controls",
  input: z.object({
    provider: z.string().trim().min(1),
    model: z.string().trim().optional(),
    modeId: z.string().trim().optional(),
    thinkingOptionId: z.string().trim().optional(),
    providerOptions: z.record(z.string(), z.unknown()).optional(),
  }),
  output: z.object({
    controls: z.array(ProviderControlSchema),
    options: z.record(z.string(), z.unknown()),
    error: z.string().nullable().optional(),
  }),
});

export const botApplyRuntimeRpc = defineRpc({
  name: "fleet_bot.bots.apply_runtime",
  input: z.object({
    botId: BotIdSchema,
    provider: z.string().trim().optional(),
    model: z.string().trim().nullable().optional(),
    modeId: z.string().trim().nullable().optional(),
    thinkingOptionId: z.string().trim().nullable().optional(),
    providerOptions: z.record(z.string(), z.unknown()).optional(),
    applyToSession: z.boolean().default(true),
  }),
  output: z.object({
    bot: BotProfileSchema,
    agentId: z.string().nullable(),
    appliedLive: z.boolean(),
    sessionRecreated: z.boolean(),
  }),
});

export const botReloadSessionRpc = defineRpc({
  name: "fleet_bot.bots.reload_session",
  input: z.object({
    botId: BotIdSchema,
  }),
  output: z.object({
    reloaded: z.boolean(),
    message: z.string(),
  }),
});

export const botPreviewPromptRpc = defineRpc({
  name: "fleet_bot.bots.preview_prompt",
  input: z.object({
    botId: BotIdSchema,
  }),
  output: z.object({
    composedPrompt: z.string(),
    charCount: z.number(),
    memoryChars: z.number(),
    memoryTruncated: z.boolean(),
    activeTools: z.array(z.string()),
  }),
});

export const botRunHeartbeatRpc = defineRpc({
  name: "fleet_bot.bots.run_heartbeat",
  input: z.object({
    botId: BotIdSchema,
    customPrompt: z.string().trim().optional(),
  }),
  output: z.object({
    ok: z.boolean(),
    agentId: z.string(),
    sentPrompt: z.string(),
  }),
});

export const daemonHostsListRpc = defineRpc({
  name: "fleet_bot.hosts.list",
  input: z.object({}),
  output: z.object({
    selfServerId: z.string(),
    selfLabel: z.string(),
    hosts: z.array(DaemonHostInfoSchema),
  }),
});

export const daemonHostAddRpc = defineRpc({
  name: "fleet_bot.hosts.add",
  input: z.object({
    connection: z.string().trim().min(1),
    label: z.string().trim().optional(),
  }),
  output: z.object({
    registrationId: z.string(),
    serverId: z.string().nullable(),
    label: z.string().nullable(),
  }),
});

export const daemonHostRemoveRpc = defineRpc({
  name: "fleet_bot.hosts.remove",
  input: z.object({
    registrationId: z.string().trim().min(1),
  }),
  output: z.object({
    removed: z.boolean(),
  }),
});

export const fleetMetaGetRpc = defineRpc({
  name: "fleet_bot.fleet_meta.get",
  input: z.object({}),
  output: z.object({
    projectMeta: z.record(z.string(), FleetProjectMetaSchema),
    artifacts: z.array(FleetArtifactRefSchema),
  }),
});

export const fleetMetaSaveRpc = defineRpc({
  name: "fleet_bot.fleet_meta.save",
  input: z.object({
    meta: FleetProjectMetaSchema,
  }),
  output: z.object({
    projectMeta: z.record(z.string(), FleetProjectMetaSchema),
  }),
});

export const fleetBatchDispatchRpc = defineRpc({
  name: "fleet_bot.fleet.batch_dispatch",
  input: z.object({
    targets: z.array(BatchDispatchTargetSchema).min(1),
    prompt: z.string().trim().min(1),
    isolation: z.enum(["worktree", "directory"]).default("worktree"),
    branchName: z.string().trim().optional(),
    baseBranch: z.string().trim().optional(),
    provider: z.string().trim().optional(),
    botId: z.string().trim().optional(),
  }),
  output: z.object({
    results: z.array(BatchDispatchResultSchema),
  }),
});

export const fleetNotifyTestRpc = defineRpc({
  name: "fleet_bot.notifications.test",
  input: z.object({
    title: z.string().trim().min(1).default("Bot Hub"),
    body: z.string().trim().min(1).default("Notifications are active."),
  }),
  output: z.object({
    status: z.string(),
  }),
});

export const bridgeRegisterHostsRpc = defineRpc({
  name: "fleet_bot.bridge.register_hosts",
  input: z.object({
    clientId: z.string().trim().min(1),
    hosts: z.array(BridgeHostSummarySchema),
  }),
  output: z.object({
    ok: z.boolean(),
    bridgedCount: z.number(),
  }),
});

export const bridgeReplyRpc = defineRpc({
  name: "fleet_bot.bridge.reply",
  input: z.object({
    requestId: z.string().trim().min(1),
    ok: z.boolean(),
    data: z.unknown().optional(),
    error: z.string().optional(),
  }),
  output: z.object({
    accepted: z.boolean(),
  }),
});

export const schedulesListRpc = defineRpc({
  name: "fleet_bot.schedules.list",
  input: z.object({
    botId: BotIdSchema.optional(),
  }),
  output: z.object({
    schedules: z.array(ScheduledTaskSchema),
  }),
});

export const scheduleCreateRpc = defineRpc({
  name: "fleet_bot.schedules.create",
  input: z.object({
    botId: BotIdSchema,
    title: z.string().trim().min(1).max(140),
    prompt: z.string().trim().min(1).max(4000),
    kind: ScheduleKindSchema.default("once"),
    delayMinutes: z.number().int().min(1).max(10080).optional(),
    runAt: z.string().trim().optional(),
    intervalMinutes: z.number().int().min(5).max(10080).optional(),
    target: ScheduleTargetSchema.optional(),
    autoFixPolicy: AutoFixPolicySchema.optional(),
    notifyPolicy: ScheduleNotifyPolicySchema.optional(),
    maxFollowUps: z.number().int().min(0).max(20).optional(),
    parentScheduleId: z.string().trim().optional(),
    createdBy: z.enum(["user", "bot"]).optional(),
  }),
  output: z.object({
    schedule: ScheduledTaskSchema,
  }),
});

export const scheduleUpdateRpc = defineRpc({
  name: "fleet_bot.schedules.update",
  input: z.object({
    scheduleId: z.string().trim().min(1),
    status: ScheduleStatusSchema.optional(),
    title: z.string().trim().min(1).max(140).optional(),
    prompt: z.string().trim().min(1).max(4000).optional(),
    delayMinutes: z.number().int().min(1).max(10080).optional(),
    runAt: z.string().trim().optional(),
    intervalMinutes: z.number().int().min(5).max(10080).optional(),
    autoFixPolicy: AutoFixPolicySchema.optional(),
    notifyPolicy: ScheduleNotifyPolicySchema.optional(),
    maxFollowUps: z.number().int().min(0).max(20).optional(),
  }),
  output: z.object({
    schedule: ScheduledTaskSchema,
  }),
});

export const scheduleDeleteRpc = defineRpc({
  name: "fleet_bot.schedules.delete",
  input: z.object({
    scheduleId: z.string().trim().min(1),
  }),
  output: z.object({
    deleted: z.boolean(),
  }),
});

export const scheduleRunNowRpc = defineRpc({
  name: "fleet_bot.schedules.run_now",
  input: z.object({
    scheduleId: z.string().trim().min(1),
  }),
  output: z.object({
    ok: z.boolean(),
    agentId: z.string().nullable(),
    error: z.string().nullable().optional(),
  }),
});
