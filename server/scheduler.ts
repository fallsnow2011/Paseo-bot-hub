import type { PaseoApi } from "@getpaseo/client";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import type { ScheduledTask } from "../shared/schemas";
import { ensureBotSession } from "./host-pool";
import type { BotStore } from "./storage";

type PluginNotifications = PluginServerContext["notifications"];

export function composeScheduledRunPrompt(schedule: ScheduledTask, nowIso: string): string {
  const remainingFollowUps = Math.max(0, schedule.maxFollowUps - schedule.chainDepth - 1);
  const lines: string[] = [
    `[Scheduled Task Triggered]`,
    `- scheduleId: ${schedule.id}`,
    `- title: ${schedule.title}`,
    `- triggeredAt: ${nowIso}`,
    `- mode: ${schedule.kind === "interval" ? `every ${schedule.intervalMinutes ?? 60}m` : "delayed once"}`,
    `- runNumber: ${schedule.runCount + 1}`,
    `- autoChain: round ${schedule.chainDepth + 1} / max ${schedule.maxFollowUps} (remaining follow-ups: ${remainingFollowUps})`,
    `- autoFixPolicy: ${schedule.autoFixPolicy}`,
  ];

  if (schedule.target) {
    lines.push("", "## Target Scope");
    if (schedule.target.serverId || schedule.target.hostLabel) {
      lines.push(
        `- host: ${schedule.target.hostLabel || schedule.target.serverId} (serverId: \`${schedule.target.serverId ?? "unspecified"}\`)`,
      );
    }
    if (schedule.target.rootPath) {
      lines.push(`- projectPath: \`${schedule.target.rootPath}\``);
    }
    if (schedule.target.projectId) {
      lines.push(`- projectId: \`${schedule.target.projectId}\``);
    }
    if (schedule.target.agentId) {
      lines.push(`- targetAgentId: \`${schedule.target.agentId}\``);
    }
  }

  lines.push("", "## Execution Policy");
  if (schedule.autoFixPolicy === "report_only") {
    lines.push(
      "- Policy is `report_only`: inspect the target status/logs ONLY. Do NOT edit code or restart jobs. If issues are detected, escalate via `bot_notify_user`.",
    );
  } else if (schedule.autoFixPolicy === "auto_fix") {
    lines.push(
      "- Policy is `auto_fix`: inspect the target job/worker. If a failure, crash, OOM/NaN, or stall occurred, diagnose the root cause and dispatch a focused fix/retry worker via `fleet_dispatch_worker` or `fleet_send_worker`.",
      `- If the job is still running or you launched a fix/retry run and remaining follow-ups > 0, call \`fleet_schedule_followup\` with \`parentScheduleId: "${schedule.id}"\` to schedule the next check-in.`,
    );
  } else {
    lines.push(
      "- Policy is `notify_and_fix`: inspect the target job/worker. If a failure, crash, OOM/NaN, or stall occurred, diagnose the root cause, dispatch a focused fix/retry worker via `fleet_dispatch_worker` or `fleet_send_worker`, AND send a clear summary via `bot_notify_user`.",
      `- If the job is still running or you launched a fix/retry run and remaining follow-ups > 0, call \`fleet_schedule_followup\` with \`parentScheduleId: "${schedule.id}"\` to schedule the next check-in.`,
    );
  }
  lines.push(
    "- Record transient observations via `bot_append_daily_note` (keep `MEMORY.md` clean).",
    "",
    "## Task Instructions",
    schedule.prompt,
  );

  return lines.join("\n");
}

export class FleetScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private paseo: PaseoApi | null = null;
  private ticking = false;
  private runningIds = new Set<string>();
  private readonly tickIntervalMs: number;
  private readonly getDefaultProvider: () => string;

  constructor(
    private readonly store: BotStore,
    private readonly notifications: PluginNotifications,
    options?: {
      tickIntervalMs?: number;
      getDefaultProvider?: () => string;
    },
  ) {
    this.tickIntervalMs = Math.max(1000, options?.tickIntervalMs ?? 15_000);
    this.getDefaultProvider = options?.getDefaultProvider ?? (() => "");
  }

  setPaseo(paseo: PaseoApi): void {
    this.paseo = paseo;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick().catch((error) => {
        console.error("[fleet-bot] scheduler tick failed", error);
      });
    }, this.tickIntervalMs);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async tick(now = new Date()): Promise<number> {
    if (this.ticking || !this.paseo) return 0;
    this.ticking = true;
    let count = 0;
    try {
      const nowMs = now.getTime();
      const active = await this.store.listSchedules({ status: "active" });
      for (const schedule of active) {
        if (this.runningIds.has(schedule.id)) continue;
        if (!schedule.nextRunAt) continue;
        const dueMs = Date.parse(schedule.nextRunAt);
        if (!Number.isFinite(dueMs) || dueMs > nowMs) continue;
        count += 1;
        await this.executeSchedule(schedule, { trigger: "timer" });
      }
      return count;
    } finally {
      this.ticking = false;
    }
  }

  async runNow(
    scheduleId: string,
    paseoOverride?: PaseoApi,
  ): Promise<{ ok: boolean; agentId: string | null; error?: string }> {
    const schedule = await this.store.getSchedule(scheduleId);
    if (!schedule) {
      return { ok: false, agentId: null, error: `Schedule "${scheduleId}" not found` };
    }
    return this.executeSchedule(schedule, { trigger: "manual", paseoOverride });
  }

  async executeSchedule(
    schedule: ScheduledTask,
    options: { trigger: "timer" | "manual"; paseoOverride?: PaseoApi },
  ): Promise<{ ok: boolean; agentId: string | null; error?: string }> {
    const paseo = options.paseoOverride ?? this.paseo;
    if (!paseo) {
      return { ok: false, agentId: null, error: "Paseo daemon client not attached yet" };
    }
    if (this.runningIds.has(schedule.id)) {
      return { ok: false, agentId: null, error: "Schedule is already running" };
    }

    this.runningIds.add(schedule.id);
    const startedAt = new Date().toISOString();
    const runId = `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

    try {
      const bot = await this.store.getBot(schedule.botId);
      if (!bot) {
        await this.store.updateSchedule(schedule.id, { status: "cancelled" });
        return {
          ok: false,
          agentId: null,
          error: `Bot "${schedule.botId}" no longer exists; schedule cancelled`,
        };
      }

      const ensured = await ensureBotSession(paseo, this.store, schedule.botId, {
        forceNew: false,
        defaultProviderSetting: this.getDefaultProvider(),
      });

      const prompt = composeScheduledRunPrompt(schedule, startedAt);
      const handle = paseo.agents.ref(ensured.agentId);
      try {
        await handle.send(prompt, { activeTurnBehavior: "queue" });
      } catch {
        await handle.send(prompt);
      }

      const finishedAt = new Date().toISOString();
      const nextUpdate =
        options.trigger === "manual"
          ? {
              lastRunAt: startedAt,
              lastError: null,
              incrementRunCount: true,
            }
          : schedule.kind === "interval"
            ? {
                status: "active" as const,
                nextRunAt: new Date(
                  Date.now() + Math.max(5, schedule.intervalMinutes ?? 60) * 60_000,
                ).toISOString(),
                lastRunAt: startedAt,
                lastError: null,
                incrementRunCount: true,
              }
            : {
                status: "completed" as const,
                nextRunAt: null,
                lastRunAt: startedAt,
                lastError: null,
                incrementRunCount: true,
              };

      await this.store.recordScheduleRun(
        schedule.id,
        {
          id: runId,
          startedAt,
          finishedAt,
          status: "dispatched",
          botAgentId: ensured.agentId,
          summary: `${options.trigger === "manual" ? "Manual" : "Scheduled"} dispatch to ${bot.name}`,
        },
        nextUpdate,
      );

      if (schedule.notifyPolicy === "always") {
        await this.notifications
          .send({
            title: `Bot Scheduled Check: ${schedule.title}`,
            body: `${bot.name} started scheduled task (${schedule.autoFixPolicy})`,
            key: `fleet-sched:${schedule.id}`.slice(0, 128),
            open: { type: "screen", screenId: "bot", params: { botId: schedule.botId } },
            data: { kind: "schedule_dispatched", botId: schedule.botId, scheduleId: schedule.id },
          })
          .catch(() => {});
      }

      return { ok: true, agentId: ensured.agentId };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const finishedAt = new Date().toISOString();
      const failUpdate =
        options.trigger === "manual"
          ? { lastRunAt: startedAt, lastError: msg, incrementRunCount: false }
          : schedule.kind === "interval"
            ? {
                status: "active" as const,
                nextRunAt: new Date(
                  Date.now() + Math.max(5, schedule.intervalMinutes ?? 60) * 60_000,
                ).toISOString(),
                lastRunAt: startedAt,
                lastError: msg,
                incrementRunCount: false,
              }
            : {
                status: "failed" as const,
                nextRunAt: null,
                lastRunAt: startedAt,
                lastError: msg,
                incrementRunCount: false,
              };

      await this.store.recordScheduleRun(
        schedule.id,
        {
          id: runId,
          startedAt,
          finishedAt,
          status: "failed",
          error: msg,
        },
        failUpdate,
      );

      if (schedule.notifyPolicy !== "never") {
        await this.notifications
          .send({
            title: `Scheduled Task Failed: ${schedule.title}`,
            body: msg,
            key: `fleet-sched-err:${schedule.id}`.slice(0, 128),
            open: { type: "screen", screenId: "fleet", params: { tab: "schedules" } },
            data: { kind: "schedule_failed", botId: schedule.botId, scheduleId: schedule.id },
          })
          .catch(() => {});
      }

      return { ok: false, agentId: null, error: msg };
    } finally {
      this.runningIds.delete(schedule.id);
    }
  }
}
