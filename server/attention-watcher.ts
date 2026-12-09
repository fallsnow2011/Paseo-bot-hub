import type { PaseoApi } from "@getpaseo/client";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { isMainProjectConversation } from "../shared/agent-filters";
import type { FleetBotSettingsValues } from "../shared/schemas";
import { listDaemonHosts, withHostClient } from "./host-pool";

type PluginNotifications = PluginServerContext["notifications"];

export class AttentionWatcher {
  private timer: ReturnType<typeof setInterval> | null = null;
  private alertedKeys = new Map<string, number>();
  private polling = false;
  private settings: FleetBotSettingsValues;
  private paseo: PaseoApi | null = null;

  constructor(
    private readonly notifications: PluginNotifications,
    initialSettings: FleetBotSettingsValues,
  ) {
    this.settings = initialSettings;
  }

  setPaseo(paseo: PaseoApi): void {
    this.paseo = paseo;
  }

  updateSettings(next: FleetBotSettingsValues): void {
    const intervalChanged = next.pollIntervalSec !== this.settings.pollIntervalSec;
    const enabledChanged = next.notificationsEnabled !== this.settings.notificationsEnabled;
    this.settings = next;
    if (intervalChanged || enabledChanged) {
      this.restart();
    }
  }

  start(): void {
    if (this.timer || !this.settings.notificationsEnabled) return;
    const ms = Math.max(5, this.settings.pollIntervalSec) * 1000;
    this.timer = setInterval(() => {
      void this.pollOnce().catch((error) => {
        console.error("[fleet-bot] attention poll failed", error);
      });
    }, ms);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private restart(): void {
    this.stop();
    this.start();
  }

  private shouldAlert(dedupeKey: string): boolean {
    const now = Date.now();
    const prev = this.alertedKeys.get(dedupeKey);
    if (prev !== undefined && now - prev < 120_000) {
      return false;
    }
    this.alertedKeys.set(dedupeKey, now);
    if (this.alertedKeys.size > 500) {
      const cutoff = now - 300_000;
      for (const [k, ts] of this.alertedKeys.entries()) {
        if (ts < cutoff) this.alertedKeys.delete(k);
      }
    }
    return true;
  }

  async notifyPermission(input: {
    serverId: string;
    agentId: string;
    agentTitle: string | null;
    requestId: string;
  }): Promise<void> {
    if (!this.settings.notificationsEnabled || !this.settings.notifyOnNeedsInput) return;
    const key = `perm:${input.serverId}:${input.agentId}:${input.requestId}`;
    if (!this.shouldAlert(key)) return;

    await this.notifications.send({
      title: input.agentTitle ? `${input.agentTitle} needs approval` : "Agent needs approval",
      body: `Permission request pending on ${input.serverId}`,
      key: `fleet-perm:${input.agentId}`.slice(0, 128),
      open: { type: "agent", agentId: input.agentId },
      data: {
        kind: "needs_you",
        serverId: input.serverId,
        agentId: input.agentId,
      },
    });
  }

  async notifyTurnFailed(input: {
    serverId: string;
    agentId: string;
    agentTitle: string | null;
    message: string;
  }): Promise<void> {
    if (!this.settings.notificationsEnabled || !this.settings.notifyOnFailed) return;
    const key = `fail:${input.serverId}:${input.agentId}:${input.message.slice(0, 40)}`;
    if (!this.shouldAlert(key)) return;

    await this.notifications.send({
      title: input.agentTitle ? `${input.agentTitle} failed` : "Worker failed",
      body: input.message,
      key: `fleet-fail:${input.agentId}`.slice(0, 128),
      open: { type: "agent", agentId: input.agentId },
      data: {
        kind: "needs_you",
        serverId: input.serverId,
        agentId: input.agentId,
      },
    });
  }

  async pollOnce(): Promise<void> {
    if (this.polling || !this.settings.notificationsEnabled || !this.paseo) return;
    const paseo = this.paseo;
    this.polling = true;
    try {
      const { hosts } = await listDaemonHosts(paseo);
      const remoteReachable = hosts.filter((h) => !h.isSelf && h.reachable);
      for (const host of remoteReachable) {
        try {
          const res = await withHostClient(paseo, host.serverId, (client) =>
            client.agents.list({ includeBackground: false }),
          );
          for (const entry of res.entries) {
            const a = entry.agent;
            if (!isMainProjectConversation({ agent: a })) continue;
            if (a.pendingPermissions.length > 0 && this.settings.notifyOnNeedsInput) {
              await this.notifyPermission({
                serverId: host.serverId,
                agentId: a.id,
                agentTitle: a.title,
                requestId: a.pendingPermissions[0].id,
              });
            } else if (
              (a.status === "error" || a.attentionReason === "error") &&
              this.settings.notifyOnFailed
            ) {
              await this.notifyTurnFailed({
                serverId: host.serverId,
                agentId: a.id,
                agentTitle: a.title,
                message: a.lastError || `Error on ${host.label}`,
              });
            }
          }
        } catch (error) {
          console.error(`[fleet-bot] remote attention poll failed for ${host.serverId}`, error);
        }
      }
    } finally {
      this.polling = false;
    }
  }
}
