import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const BOT_ID_REGEX = /^[a-z0-9][a-z0-9_-]{0,47}$/;

export const BotIdSchema = z
  .string()
  .trim()
  .regex(BOT_ID_REGEX, "Bot ID must start with a-z or 0-9 and use only a-z, 0-9, -, _ (max 48 chars)");

export const BotToolGroupsSchema = z.object({
  fleetRead: z.boolean().default(true),
  workerDispatch: z.boolean().default(true),
  memoryWrite: z.boolean().default(true),
  artifacts: z.boolean().default(true),
  notifications: z.boolean().default(true),
  schedules: z.boolean().default(true),
});

export type BotToolGroups = z.infer<typeof BotToolGroupsSchema>;

export const BotQuickPromptSchema = z.object({
  id: z.string().trim().min(1),
  label: z.string().trim().min(1).max(60),
  prompt: z.string().trim().min(1).max(2000),
});

export type BotQuickPrompt = z.infer<typeof BotQuickPromptSchema>;

export const BotProfileSchema = z.object({
  id: BotIdSchema,
  name: z.string().trim().min(1).max(80),
  description: z.string().max(300).default(""),
  icon: z.string().trim().min(1).max(48).default("Bot"),
  avatar: z.string().trim().min(1).max(48).default("dot-aurora"),
  provider: z.string().trim().default(""),
  model: z.string().trim().optional(),
  modeId: z.string().trim().optional(),
  thinkingOptionId: z.string().trim().optional(),
  providerOptions: z.record(z.string(), z.unknown()).default({}),
  enabledToolGroups: BotToolGroupsSchema.default({
    fleetRead: true,
    workerDispatch: true,
    memoryWrite: true,
    artifacts: true,
    notifications: true,
    schedules: true,
  }),
  allowedHosts: z.array(z.string().trim().min(1)).default([]),
  quickPrompts: z.array(BotQuickPromptSchema).default([]),
  agentId: z.string().trim().optional(),
  workspaceId: z.string().trim().optional(),
  defaultCwd: z.string().trim().optional(),
  tags: z.array(z.string().trim().min(1).max(40)).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type BotProfile = z.infer<typeof BotProfileSchema>;

export const BotDocsSchema = z.object({
  globalPolicy: z.string(),
  userProfile: z.string(),
  systemPrompt: z.string(),
  soul: z.string(),
  memory: z.string(),
  heartbeat: z.string(),
  dailyMemory: z.string(),
  dailyDate: z.string(),
});

export type BotDocs = z.infer<typeof BotDocsSchema>;

export const FleetProjectMetaSchema = z.object({
  key: z.string().trim().min(1),
  serverId: z.string().trim().min(1),
  projectId: z.string().trim().optional(),
  rootPath: z.string().trim().min(1),
  alias: z.string().trim().max(80).optional(),
  isCore: z.boolean().optional(),
  assignedBotIds: z.array(z.string().trim().min(1)).default([]),
  tags: z.array(z.string().trim().min(1).max(40)).default([]),
  defaultProvider: z.string().trim().optional(),
  notes: z.string().max(2000).optional(),
});

export type FleetProjectMeta = z.infer<typeof FleetProjectMetaSchema>;

export const FleetArtifactRefSchema = z.object({
  id: z.string().trim().min(1),
  botId: z.string().trim().optional(),
  serverId: z.string().trim().min(1),
  filePath: z.string().trim().min(1),
  label: z.string().trim().max(160).optional(),
  mimeType: z.string().trim().max(120).optional(),
  producedByAgentId: z.string().trim().optional(),
  createdAt: z.string(),
});

export type FleetArtifactRef = z.infer<typeof FleetArtifactRefSchema>;

export const ScheduleKindSchema = z.enum(["once", "interval"]);
export type ScheduleKind = z.infer<typeof ScheduleKindSchema>;

export const ScheduleStatusSchema = z.enum([
  "active",
  "paused",
  "completed",
  "cancelled",
  "failed",
]);
export type ScheduleStatus = z.infer<typeof ScheduleStatusSchema>;

export const AutoFixPolicySchema = z.enum(["report_only", "auto_fix", "notify_and_fix"]);
export type AutoFixPolicy = z.infer<typeof AutoFixPolicySchema>;

export const ScheduleNotifyPolicySchema = z.enum(["always", "issues_only", "never"]);
export type ScheduleNotifyPolicy = z.infer<typeof ScheduleNotifyPolicySchema>;

export const ScheduleTargetSchema = z.object({
  serverId: z.string().trim().optional(),
  hostLabel: z.string().trim().optional(),
  projectId: z.string().trim().optional(),
  rootPath: z.string().trim().optional(),
  agentId: z.string().trim().optional(),
  label: z.string().trim().optional(),
});
export type ScheduleTarget = z.infer<typeof ScheduleTargetSchema>;

export const ScheduleRunRecordSchema = z.object({
  id: z.string().trim().min(1),
  startedAt: z.string(),
  finishedAt: z.string().optional(),
  status: z.enum(["dispatched", "failed"]),
  botAgentId: z.string().trim().optional(),
  summary: z.string().max(1000).optional(),
  error: z.string().max(1000).optional(),
});
export type ScheduleRunRecord = z.infer<typeof ScheduleRunRecordSchema>;

export const ScheduledTaskSchema = z.object({
  id: z.string().trim().min(1),
  botId: BotIdSchema,
  title: z.string().trim().min(1).max(140),
  prompt: z.string().trim().min(1).max(4000),
  kind: ScheduleKindSchema,
  delayMinutes: z.number().int().min(1).max(10080).optional(),
  intervalMinutes: z.number().int().min(5).max(10080).optional(),
  nextRunAt: z.string().nullable(),
  status: ScheduleStatusSchema.default("active"),
  target: ScheduleTargetSchema.optional(),
  autoFixPolicy: AutoFixPolicySchema.default("notify_and_fix"),
  notifyPolicy: ScheduleNotifyPolicySchema.default("issues_only"),
  chainDepth: z.number().int().min(0).default(0),
  maxFollowUps: z.number().int().min(0).max(20).default(6),
  parentScheduleId: z.string().trim().optional(),
  createdBy: z.enum(["user", "bot"]).default("user"),
  runCount: z.number().int().min(0).default(0),
  lastRunAt: z.string().nullable().default(null),
  lastError: z.string().nullable().default(null),
  recentRuns: z.array(ScheduleRunRecordSchema).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ScheduledTask = z.infer<typeof ScheduledTaskSchema>;

export const DaemonHostInfoSchema = z.object({
  serverId: z.string(),
  registrationId: z.string().optional(),
  label: z.string(),
  isSelf: z.boolean(),
  channel: z.enum(["self", "daemon", "app_bridge"]).optional(),
  status: z.enum(["online", "offline", "connecting", "error", "disabled"]),
  reachable: z.boolean(),
  targetDescription: z.string().optional(),
  error: z.string().optional(),
});

export type DaemonHostInfo = z.infer<typeof DaemonHostInfoSchema>;

export const BridgeHostSummarySchema = z.object({
  serverId: z.string().min(1),
  label: z.string(),
  status: z.enum(["idle", "connecting", "online", "offline", "error"]),
});

export type BridgeHostSummary = z.infer<typeof BridgeHostSummarySchema>;

export const BridgeCommandActionSchema = z.enum([
  "list_projects",
  "list_workspaces",
  "list_workers",
  "dispatch_worker",
  "inspect_worker",
  "send_worker",
]);

export type BridgeCommandAction = z.infer<typeof BridgeCommandActionSchema>;

export const BridgeCommandEventSchema = z.object({
  requestId: z.string(),
  serverId: z.string(),
  action: BridgeCommandActionSchema,
  payload: z.record(z.string(), z.unknown()).default({}),
});

export type BridgeCommandEvent = z.infer<typeof BridgeCommandEventSchema>;

export const ThinkingOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string().optional(),
  isDefault: z.boolean().optional(),
});

export type ThinkingOption = z.infer<typeof ThinkingOptionSchema>;

export const ProviderModelOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
  isDefault: z.boolean().optional(),
  thinkingOptions: z.array(ThinkingOptionSchema).default([]),
  defaultThinkingOptionId: z.string().optional(),
});

export type ProviderModelOption = z.infer<typeof ProviderModelOptionSchema>;

export const ProviderModeOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string().optional(),
});

export type ProviderModeOption = z.infer<typeof ProviderModeOptionSchema>;

export const ProviderOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
  available: z.boolean(),
  source: z.enum(["builtin", "custom"]).optional(),
  error: z.string().optional(),
  defaultModeId: z.string().nullable().optional(),
  modes: z.array(ProviderModeOptionSchema).default([]),
  models: z.array(ProviderModelOptionSchema).default([]),
});

export type ProviderOption = z.infer<typeof ProviderOptionSchema>;

export const ProviderControlSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("toggle"),
    key: z.string(),
    label: z.string(),
    description: z.string().optional(),
    defaultValue: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("select"),
    key: z.string(),
    label: z.string(),
    description: z.string().optional(),
    defaultValue: z.string().optional(),
    choices: z.array(
      z.object({
        value: z.string(),
        label: z.string(),
        description: z.string().optional(),
      }),
    ),
  }),
]);

export type ProviderControl = z.infer<typeof ProviderControlSchema>;

export const BatchDispatchTargetSchema = z.object({
  serverId: z.string().trim().min(1),
  projectId: z.string().trim().optional(),
  rootPath: z.string().trim().min(1),
  workspaceId: z.string().trim().optional(),
  title: z.string().trim().optional(),
  provider: z.string().trim().optional(),
});

export type BatchDispatchTarget = z.infer<typeof BatchDispatchTargetSchema>;

export const BatchDispatchResultSchema = z.object({
  serverId: z.string(),
  rootPath: z.string(),
  ok: z.boolean(),
  workspaceId: z.string().optional(),
  agentId: z.string().optional(),
  error: z.string().optional(),
});

export type BatchDispatchResult = z.infer<typeof BatchDispatchResultSchema>;

export const fleetBotSettings = defineSettings({
  id: "fleet-bot",
  scope: "host",
  version: 1,
  schema: z.object({
    defaultProvider: z.string().default(""),
    notificationsEnabled: z.boolean().default(true),
    notifyOnNeedsInput: z.boolean().default(true),
    notifyOnFailed: z.boolean().default(true),
    pollIntervalSec: z.number().int().min(5).max(300).default(15),
    filePluginId: z.string().default("server-files"),
  }),
});

export type FleetBotSettingsValues = z.infer<typeof fleetBotSettings.schema>;

export function projectMetaKey(serverId: string, rootPath: string): string {
  return `${serverId}::${rootPath}`;
}
