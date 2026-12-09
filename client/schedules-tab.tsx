import { type PluginScreenProps, useRpc, useTranslation } from "@getpaseo/plugin/client";
import { Icon, Modal, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  scheduleCreateRpc,
  scheduleDeleteRpc,
  scheduleRunNowRpc,
  scheduleUpdateRpc,
} from "../shared/rpcs";
import type {
  AutoFixPolicy,
  BotProfile,
  ScheduledTask,
  ScheduleKind,
  ScheduleNotifyPolicy,
} from "../shared/schemas";
import { BotAvatar } from "./components/bot-avatar";
import { ActionButton, Badge, EmptyState, HorizontalScroller, SectionCard } from "./components/ui-kit";
import { messages } from "./i18n";
import type { FleetProjectRow, HostOverviewItem } from "./use-fleet-data";

type StatusFilter = "all" | "active" | "paused" | "done";

function formatLocalTimestamp(iso: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatCountdown(iso: string | null): string {
  if (!iso) return "";
  const diffMs = Date.parse(iso) - Date.now();
  if (!Number.isFinite(diffMs)) return "";
  if (diffMs <= 0) return "due now";
  const mins = Math.round(diffMs / 60_000);
  if (mins < 60) return `in ${mins}m`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `in ${hrs}h ${rem}m` : `in ${hrs}h`;
}

export function SchedulesTab({
  theme,
  layout,
  bots,
  projects,
  hostOverview,
  schedules,
  openScreen,
  prefillProject,
  onClearPrefill,
}: {
  theme: PluginScreenProps["theme"];
  layout: PluginScreenProps["layout"];
  bots: BotProfile[];
  projects: FleetProjectRow[];
  hostOverview: HostOverviewItem[];
  schedules: ScheduledTask[];
  openScreen: PluginScreenProps["openScreen"];
  prefillProject: FleetProjectRow | null;
  onClearPrefill: () => void;
}) {
  const { t, locale } = useTranslation(messages);
  const isZh = locale.toLowerCase().startsWith("zh");
  const toast = useToast();
  const queryClient = useQueryClient();

  const createSchedule = useRpc(scheduleCreateRpc);
  const updateSchedule = useRpc(scheduleUpdateRpc);
  const deleteSchedule = useRpc(scheduleDeleteRpc);
  const runNow = useRpc(scheduleRunNowRpc);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [botFilter, setBotFilter] = useState<string>("all");
  const [expandedRuns, setExpandedRuns] = useState<Record<string, boolean>>({});

  const [createOpen, setCreateOpen] = useState(false);
  const [botIdDraft, setBotIdDraft] = useState(bots[0]?.id ?? "");
  const [targetProjectKey, setTargetProjectKey] = useState("");
  const [kindDraft, setKindDraft] = useState<ScheduleKind>("once");
  const [minutesDraft, setMinutesDraft] = useState("120");
  const [autoFixDraft, setAutoFixDraft] = useState<AutoFixPolicy>("notify_and_fix");
  const [notifyDraft, setNotifyDraft] = useState<ScheduleNotifyPolicy>("issues_only");
  const [maxFollowUpsDraft, setMaxFollowUpsDraft] = useState("6");
  const [titleDraft, setTitleDraft] = useState("");
  const [promptDraft, setPromptDraft] = useState("");

  function applyPreset(
    preset: "gpu2h" | "hourly" | "digest",
    projectOverride?: FleetProjectRow | null,
  ) {
    const proj = projectOverride ?? projects.find((p) => p.key === targetProjectKey) ?? null;
    const targetName = proj ? `${proj.hostLabel}/${proj.displayName}` : isZh ? "目标 GPU 项目" : "target GPU project";
    if (preset === "gpu2h") {
      setKindDraft("once");
      setMinutesDraft("120");
      setAutoFixDraft("notify_and_fix");
      setNotifyDraft("issues_only");
      setMaxFollowUpsDraft("6");
      setTitleDraft(
        isZh ? `GPU 训练 2h 验收: ${targetName}` : `GPU 2h Check: ${targetName}`,
      );
      setPromptDraft(
        isZh
          ? `检查 ${targetName} 上的 GPU 训练任务是否仍在正常推进或已顺利完成：\n1. 先查看该服务器/项目下对应 Worker 状态、最近日志与指标变化。\n2. 如果训练尚未结束，用 fleet_schedule_followup 结合当前 eta 续约下一次复查（记得传入 parentScheduleId）。\n3. 如果半夜出现报错、OOM、NaN 或进程意外退出，立即定位根因并派发隔离 worktree Worker 修复与重启训练，同时通过 bot_notify_user 通知我处理结果。\n4. 将关键结论记入每日日志（避免污染 MEMORY.md）。`
          : `Inspect the GPU training run on ${targetName}:\n1. Check worker state, recent timeline/logs, and progress metrics.\n2. If still running cleanly, schedule the next check-in with fleet_schedule_followup (pass parentScheduleId).\n3. If it crashed, stalled, or hit OOM/NaN overnight, diagnose root cause, dispatch a focused fix/retry worker, and notify me via bot_notify_user.\n4. Log transient observations in daily notes (keep MEMORY.md clean).`,
      );
    } else if (preset === "hourly") {
      setKindDraft("interval");
      setMinutesDraft("60");
      setAutoFixDraft("notify_and_fix");
      setNotifyDraft("issues_only");
      setMaxFollowUpsDraft("8");
      setTitleDraft(isZh ? `每小时实验防卡死巡检: ${targetName}` : `Hourly Patrol: ${targetName}`);
      setPromptDraft(
        isZh
          ? `每小时巡检 ${targetName}：\n1. 检查活跃 Worker 与运行脚本是否卡住、待审批或报错。\n2. 若发现可自动恢复的异常，按 autoFixPolicy 诊断并派发修复 Worker。\n3. 遇到需要人类决断或权限确认时发送通知。`
          : `Run an hourly check on ${targetName}:\n1. Inspect active workers for stalls, pending permissions, or failures.\n2. Diagnose and dispatch a fix/retry worker for recoverable failures.\n3. Notify me if human decision or permission is required.`,
      );
    } else {
      setKindDraft("interval");
      setMinutesDraft("720");
      setAutoFixDraft("report_only");
      setNotifyDraft("always");
      setMaxFollowUpsDraft("6");
      setTitleDraft(isZh ? `每 12h 科研进展日报: ${targetName}` : `12h Digest: ${targetName}`);
      setPromptDraft(
        isZh
          ? `对 ${targetName} 做一次只读巡检（禁止修改代码或重启任务），汇总当前进展、最近产物与待处理事项，并推送简报。`
          : `Run a read-only check on ${targetName} (do NOT edit code or restart jobs), summarize progress, recent outputs, and blockers, and notify me.`,
      );
    }
  }

  useEffect(() => {
    if (!prefillProject) return;
    const preferredBot =
      prefillProject.assignedBotIds.find((id) => bots.some((b) => b.id === id)) ??
      bots[0]?.id ??
      "";
    setBotIdDraft(preferredBot);
    setTargetProjectKey(prefillProject.key);
    applyPreset("gpu2h", prefillProject);
    setCreateOpen(true);
    onClearPrefill();
  }, [prefillProject]);

  async function invalidateSchedules() {
    await queryClient.invalidateQueries({ queryKey: ["fleetBot", "schedules"] });
  }

  const createMutation = useMutation({
    mutationFn: async () => {
      const mins = Math.max(kindDraft === "interval" ? 5 : 1, Number(minutesDraft) || 60);
      const maxFollowUps = Math.max(1, Math.min(20, Number(maxFollowUpsDraft) || 6));
      const proj = projects.find((p) => p.key === targetProjectKey);
      return createSchedule({
        botId: botIdDraft,
        title: titleDraft.trim(),
        prompt: promptDraft.trim(),
        kind: kindDraft,
        ...(kindDraft === "once" ? { delayMinutes: mins } : { intervalMinutes: mins }),
        ...(proj
          ? {
              target: {
                serverId: proj.serverId,
                hostLabel: proj.hostLabel,
                projectId: proj.project.projectId,
                rootPath: proj.project.projectRootPath,
                label: proj.displayName,
              },
            }
          : {}),
        autoFixPolicy: autoFixDraft,
        notifyPolicy: notifyDraft,
        maxFollowUps,
        createdBy: "user",
      });
    },
    onSuccess: async () => {
      await invalidateSchedules();
      toast.show(t("schedules.createdToast"), { variant: "success" });
      setCreateOpen(false);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const updateMutation = useMutation({
    mutationFn: updateSchedule,
    onSuccess: async () => {
      await invalidateSchedules();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteSchedule,
    onSuccess: async () => {
      await invalidateSchedules();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const runNowMutation = useMutation({
    mutationFn: runNow,
    onSuccess: async (res) => {
      await invalidateSchedules();
      if (res.ok) {
        toast.show(t("schedules.triggeredToast", { agentId: res.agentId ?? "-" }), {
          variant: "success",
        });
      } else {
        toast.error(res.error || "Trigger failed");
      }
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const filtered = schedules.filter((s) => {
    if (botFilter !== "all" && s.botId !== botFilter) return false;
    if (statusFilter === "active" && s.status !== "active") return false;
    if (statusFilter === "paused" && s.status !== "paused") return false;
    if (
      statusFilter === "done" &&
      s.status !== "completed" &&
      s.status !== "cancelled" &&
      s.status !== "failed"
    ) {
      return false;
    }
    return true;
  });

  const hasAppOnlyActiveTarget = schedules.some((s) => {
    if (s.status !== "active" || !s.target?.serverId) return false;
    const h = hostOverview.find((item) => item.serverId === s.target?.serverId);
    return Boolean(h && !h.daemonLinked && !h.daemonInfo?.isSelf);
  });

  const botMap = new Map(bots.map((b) => [b.id, b]));
  const inputStyle = {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: theme.colors.foreground,
    backgroundColor: theme.colors.surface0,
    fontSize: 13,
  };

  function policyLabel(policy: AutoFixPolicy): string {
    if (policy === "report_only") return t("schedules.policyReportOnly");
    if (policy === "auto_fix") return t("schedules.policyAutoFix");
    return t("schedules.policyNotifyFix");
  }

  function statusMeta(status: ScheduledTask["status"]): {
    label: string;
    tone: "accent" | "muted" | "success" | "warning" | "danger";
  } {
    switch (status) {
      case "active":
        return { label: t("schedules.statusActive"), tone: "accent" };
      case "paused":
        return { label: t("schedules.statusPaused"), tone: "warning" };
      case "completed":
        return { label: t("schedules.statusCompleted"), tone: "success" };
      case "failed":
        return { label: t("schedules.statusFailed"), tone: "danger" };
      default:
        return { label: t("schedules.statusCancelled"), tone: "muted" };
    }
  }

  return (
    <View style={{ flex: 1, gap: 12 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <View style={{ flex: 1, minWidth: 200, gap: 2 }}>
          <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.foreground }}>
            {t("schedules.title")}
          </Text>
          <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }}>
            {t("schedules.subtitle")}
          </Text>
        </View>
        <ActionButton
          label={t("schedules.newSchedule")}
          icon="Plus"
          variant="primary"
          disabled={bots.length === 0}
          theme={theme}
          onPress={() => {
            setBotIdDraft(bots[0]?.id ?? "");
            setTargetProjectKey("");
            applyPreset("gpu2h", null);
            setCreateOpen(true);
          }}
        />
      </View>

      <HorizontalScroller theme={theme} contentGap={8}>
        {(
          [
            { id: "all", label: `${t("common.all")} (${schedules.length})` },
            { id: "active", label: t("schedules.filterActive") },
            { id: "paused", label: t("schedules.filterPaused") },
            { id: "done", label: t("schedules.filterDone") },
          ] as const
        ).map((chip) => {
          const active = statusFilter === chip.id;
          return (
            <Pressable
              key={chip.id}
              accessibilityRole="button"
              onPress={() => setStatusFilter(chip.id)}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 999,
                backgroundColor: active ? theme.colors.accent : theme.colors.surface1,
                borderWidth: 1,
                borderColor: active ? theme.colors.accent : theme.colors.border,
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: "600",
                  color: active ? theme.colors.accentForeground : theme.colors.foreground,
                }}
              >
                {chip.label}
              </Text>
            </Pressable>
          );
        })}
        {bots.map((bot) => {
          const active = botFilter === bot.id;
          return (
            <Pressable
              key={`bf-${bot.id}`}
              accessibilityRole="button"
              onPress={() => setBotFilter(active ? "all" : bot.id)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: 999,
                backgroundColor: active ? theme.colors.accent : theme.colors.surface2,
                borderWidth: 1,
                borderColor: active ? theme.colors.accent : theme.colors.border,
              }}
            >
              <BotAvatar avatar={bot.avatar} botId={bot.id} size={16} theme={theme} />
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: "600",
                  color: active ? theme.colors.accentForeground : theme.colors.foreground,
                }}
              >
                {bot.name}
              </Text>
            </Pressable>
          );
        })}
      </HorizontalScroller>

      {hasAppOnlyActiveTarget ? (
        <SectionCard theme={theme}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Icon name="Bell" size={16} color={theme.colors.statusWarning} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.statusWarning }}>
                {t("schedules.daemonWarningTitle")}
              </Text>
              <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted }}>
                {t("schedules.daemonWarningBody")}
              </Text>
            </View>
          </View>
        </SectionCard>
      ) : null}

      {filtered.length === 0 ? (
        <EmptyState
          icon="Clock"
          title={t("schedules.emptyTitle")}
          body={bots.length === 0 ? t("board.noBotsHint") : t("schedules.emptyBody")}
          theme={theme}
        />
      ) : (
        <View style={{ gap: 10 }}>
          {filtered.map((item) => {
            const owner = botMap.get(item.botId);
            const st = statusMeta(item.status);
            const runsExpanded = Boolean(expandedRuns[item.id]);
            const kindBadge =
              item.kind === "interval"
                ? t("schedules.kindInterval", { mins: item.intervalMinutes ?? 60 })
                : t("schedules.kindOnce", { mins: item.delayMinutes ?? 60 });

            return (
              <SectionCard key={item.id} theme={theme} highlighted={item.status === "active"}>
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    gap: 10,
                    flexWrap: "wrap",
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1, minWidth: 220 }}>
                    <BotAvatar avatar={owner?.avatar} botId={item.botId} size={32} theme={theme} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ fontSize: 14, fontWeight: "700", color: theme.colors.foreground }}>
                        {item.title}
                      </Text>
                      <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted }}>
                        {owner?.name ?? item.botId} ·{" "}
                        {item.createdBy === "bot"
                          ? t("schedules.createdByBot")
                          : t("schedules.createdByUser")}{" "}
                        · {t("schedules.runsCount", { count: item.runCount })}
                      </Text>
                    </View>
                  </View>

                  <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                    <Badge label={st.label} tone={st.tone} theme={theme} />
                    <Badge label={kindBadge} tone="muted" theme={theme} />
                    <Badge
                      label={policyLabel(item.autoFixPolicy)}
                      tone={item.autoFixPolicy === "report_only" ? "muted" : "warning"}
                      theme={theme}
                    />
                    <Badge
                      label={t("schedules.chainRound", {
                        depth: item.chainDepth + 1,
                        max: item.maxFollowUps,
                      })}
                      tone="muted"
                      theme={theme}
                    />
                  </View>
                </View>

                {item.target?.hostLabel || item.target?.rootPath ? (
                  <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted }} numberOfLines={1}>
                    {item.target.hostLabel || item.target.serverId}
                    {item.target.rootPath ? ` · ${item.target.rootPath}` : ""}
                  </Text>
                ) : null}

                <Text style={{ fontSize: 12, color: theme.colors.foreground }} numberOfLines={3}>
                  {item.prompt}
                </Text>

                <View style={{ flexDirection: "row", gap: 14, flexWrap: "wrap" }}>
                  <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted }}>
                    {t("schedules.nextRunLabel")}: {formatLocalTimestamp(item.nextRunAt)}
                    {item.nextRunAt ? ` (${formatCountdown(item.nextRunAt)})` : ""}
                  </Text>
                  <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted }}>
                    {t("schedules.lastRunLabel")}:{" "}
                    {item.lastRunAt ? formatLocalTimestamp(item.lastRunAt) : t("schedules.neverRun")}
                  </Text>
                </View>

                {item.lastError ? (
                  <Text style={{ fontSize: 11, color: theme.colors.statusDanger }}>
                    {t("common.error")}: {item.lastError}
                  </Text>
                ) : null}

                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                    flexWrap: "wrap",
                    paddingTop: 4,
                  }}
                >
                  <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                    <ActionButton
                      label={t("schedules.runNow")}
                      icon="Play"
                      variant="primary"
                      disabled={runNowMutation.isPending}
                      theme={theme}
                      onPress={() => runNowMutation.mutate({ scheduleId: item.id })}
                    />
                    {item.status === "active" ? (
                      <ActionButton
                        label={t("schedules.pause")}
                        icon="Pause"
                        disabled={updateMutation.isPending}
                        theme={theme}
                        onPress={() =>
                          updateMutation.mutate({ scheduleId: item.id, status: "paused" })
                        }
                      />
                    ) : item.status === "paused" || item.status === "failed" ? (
                      <ActionButton
                        label={t("schedules.resume")}
                        icon="RefreshCw"
                        disabled={updateMutation.isPending}
                        theme={theme}
                        onPress={() =>
                          updateMutation.mutate({ scheduleId: item.id, status: "active" })
                        }
                      />
                    ) : null}
                    <ActionButton
                      label={t("botsHosts.openBot")}
                      icon="ExternalLink"
                      theme={theme}
                      onPress={() => openScreen({ screenId: "bot", params: { botId: item.botId } })}
                    />
                    {item.recentRuns.length > 0 ? (
                      <ActionButton
                        label={t("schedules.recentRuns", { count: item.recentRuns.length })}
                        icon={runsExpanded ? "ChevronDown" : "ChevronRight"}
                        theme={theme}
                        onPress={() =>
                          setExpandedRuns((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
                        }
                      />
                    ) : null}
                  </View>

                  <ActionButton
                    label={t("common.delete")}
                    icon="Trash2"
                    variant="danger"
                    disabled={deleteMutation.isPending}
                    theme={theme}
                    onPress={() => deleteMutation.mutate({ scheduleId: item.id })}
                  />
                </View>

                {runsExpanded && item.recentRuns.length > 0 ? (
                  <View
                    style={{
                      gap: 6,
                      paddingTop: 8,
                      borderTopWidth: 1,
                      borderTopColor: theme.colors.border,
                    }}
                  >
                    {item.recentRuns.map((run) => (
                      <View
                        key={run.id}
                        style={{
                          padding: 8,
                          borderRadius: 8,
                          backgroundColor: theme.colors.surface0,
                          borderWidth: 1,
                          borderColor: theme.colors.border,
                          gap: 2,
                        }}
                      >
                        <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 6 }}>
                          <Text style={{ fontSize: 11, fontWeight: "600", color: theme.colors.foreground }}>
                            {formatLocalTimestamp(run.startedAt)}
                          </Text>
                          <Badge
                            label={run.status}
                            tone={run.status === "dispatched" ? "success" : "danger"}
                            theme={theme}
                          />
                        </View>
                        {run.summary ? (
                          <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted }}>
                            {run.summary}
                          </Text>
                        ) : null}
                        {run.error ? (
                          <Text style={{ fontSize: 11, color: theme.colors.statusDanger }}>
                            {run.error}
                          </Text>
                        ) : null}
                      </View>
                    ))}
                  </View>
                ) : null}
              </SectionCard>
            );
          })}
        </View>
      )}

      <Modal title={t("schedules.createTitle")} open={createOpen} onOpenChange={setCreateOpen}>
        <Modal.Content>
          <View style={{ gap: 12 }}>
            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("schedules.presetSection")}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {(
                  [
                    { id: "gpu2h", label: t("schedules.presetGpu2h") },
                    { id: "hourly", label: t("schedules.presetHourly") },
                    { id: "digest", label: t("schedules.presetDailyDigest") },
                  ] as const
                ).map((preset) => (
                  <Pressable
                    key={preset.id}
                    accessibilityRole="button"
                    onPress={() => applyPreset(preset.id)}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 8,
                      backgroundColor: theme.colors.surface2,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: "600", color: theme.colors.foreground }}>
                      {preset.label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("schedules.botLabel")}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {bots.map((b) => {
                  const active = botIdDraft === b.id;
                  return (
                    <Pressable
                      key={b.id}
                      accessibilityRole="button"
                      onPress={() => setBotIdDraft(b.id)}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 8,
                        backgroundColor: active ? theme.colors.accent : theme.colors.surface2,
                      }}
                    >
                      <BotAvatar avatar={b.avatar} botId={b.id} size={18} theme={theme} />
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: "600",
                          color: active ? theme.colors.accentForeground : theme.colors.foreground,
                        }}
                      >
                        {b.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("schedules.targetLabel")}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setTargetProjectKey("")}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 8,
                    backgroundColor: !targetProjectKey ? theme.colors.accent : theme.colors.surface2,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      color: !targetProjectKey ? theme.colors.accentForeground : theme.colors.foreground,
                    }}
                  >
                    {t("schedules.noTarget")}
                  </Text>
                </Pressable>
                {projects.map((p) => {
                  const active = targetProjectKey === p.key;
                  return (
                    <Pressable
                      key={p.key}
                      accessibilityRole="button"
                      onPress={() => setTargetProjectKey(p.key)}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 8,
                        backgroundColor: active ? theme.colors.accent : theme.colors.surface2,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          color: active ? theme.colors.accentForeground : theme.colors.foreground,
                        }}
                      >
                        {p.hostLabel} · {p.displayName}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={{ flexDirection: layout.compact ? "column" : "row", gap: 10 }}>
              <View style={{ flex: 1, gap: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                  {t("schedules.modeLabel")}
                </Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {(["once", "interval"] as const).map((m) => {
                    const active = kindDraft === m;
                    return (
                      <Pressable
                        key={m}
                        accessibilityRole="button"
                        onPress={() => setKindDraft(m)}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                          borderRadius: 8,
                          backgroundColor: active ? theme.colors.accent : theme.colors.surface2,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: "600",
                            color: active ? theme.colors.accentForeground : theme.colors.foreground,
                          }}
                        >
                          {m === "once" ? t("schedules.modeOnce") : t("schedules.modeInterval")}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                  {kindDraft === "once"
                    ? t("schedules.minutesOnceLabel")
                    : t("schedules.minutesIntervalLabel")}
                </Text>
                <TextInput
                  value={minutesDraft}
                  onChangeText={setMinutesDraft}
                  keyboardType="numeric"
                  style={inputStyle}
                />
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, paddingTop: 2 }}>
                  {["30", "60", "120", "180", "360"].map((m) => (
                    <Pressable
                      key={m}
                      accessibilityRole="button"
                      onPress={() => setMinutesDraft(m)}
                      style={{
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: 6,
                        backgroundColor:
                          minutesDraft === m ? theme.colors.accent : theme.colors.surface2,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11,
                          color:
                            minutesDraft === m
                              ? theme.colors.accentForeground
                              : theme.colors.foregroundMuted,
                        }}
                      >
                        {m}m
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            </View>

            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("schedules.autoFixLabel")}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {(
                  [
                    { id: "notify_and_fix", label: t("schedules.policyNotifyFix") },
                    { id: "auto_fix", label: t("schedules.policyAutoFix") },
                    { id: "report_only", label: t("schedules.policyReportOnly") },
                  ] as const
                ).map((opt) => {
                  const active = autoFixDraft === opt.id;
                  return (
                    <Pressable
                      key={opt.id}
                      accessibilityRole="button"
                      onPress={() => setAutoFixDraft(opt.id)}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: 8,
                        backgroundColor: active ? theme.colors.accent : theme.colors.surface2,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: "600",
                          color: active ? theme.colors.accentForeground : theme.colors.foreground,
                        }}
                      >
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={{ flexDirection: layout.compact ? "column" : "row", gap: 10 }}>
              <View style={{ flex: 2, gap: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                  {t("schedules.notifyLabel")}
                </Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {(
                    [
                      { id: "issues_only", label: t("schedules.notifyIssues") },
                      { id: "always", label: t("schedules.notifyAlways") },
                      { id: "never", label: t("schedules.notifyNever") },
                    ] as const
                  ).map((opt) => {
                    const active = notifyDraft === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        accessibilityRole="button"
                        onPress={() => setNotifyDraft(opt.id)}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                          borderRadius: 8,
                          backgroundColor: active ? theme.colors.accent : theme.colors.surface2,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 11,
                            fontWeight: "600",
                            color: active ? theme.colors.accentForeground : theme.colors.foreground,
                          }}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                  {t("schedules.maxFollowUpsLabel")}
                </Text>
                <TextInput
                  value={maxFollowUpsDraft}
                  onChangeText={setMaxFollowUpsDraft}
                  keyboardType="numeric"
                  style={inputStyle}
                />
              </View>
            </View>

            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("schedules.titleLabel")}
              </Text>
              <TextInput
                value={titleDraft}
                onChangeText={setTitleDraft}
                placeholderTextColor={theme.colors.foregroundMuted}
                style={inputStyle}
              />
            </View>

            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("schedules.promptLabel")}
              </Text>
              <TextInput
                value={promptDraft}
                onChangeText={setPromptDraft}
                multiline
                numberOfLines={4}
                placeholderTextColor={theme.colors.foregroundMuted}
                style={[inputStyle, { minHeight: 100, textAlignVertical: "top" }]}
              />
            </View>

            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
              <ActionButton
                label={t("common.cancel")}
                theme={theme}
                onPress={() => setCreateOpen(false)}
              />
              <ActionButton
                label={t("schedules.createAction")}
                icon="Clock"
                variant="primary"
                disabled={
                  !botIdDraft ||
                  !titleDraft.trim() ||
                  !promptDraft.trim() ||
                  createMutation.isPending
                }
                theme={theme}
                onPress={() => createMutation.mutate()}
              />
            </View>
          </View>
        </Modal.Content>
      </Modal>
    </View>
  );
}
