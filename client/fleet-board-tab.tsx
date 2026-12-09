import { type PluginScreenProps, useRpc, useTranslation } from "@getpaseo/plugin/client";
import { Icon, Modal, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { botRunHeartbeatRpc, fleetMetaSaveRpc } from "../shared/rpcs";
import type {
  BatchDispatchResult,
  BatchDispatchTarget,
  BotProfile,
  ProviderOption,
  ScheduledTask,
} from "../shared/schemas";
import { BotAvatar } from "./components/bot-avatar";
import { ActionButton, Badge, EmptyState, HorizontalScroller, SectionCard } from "./components/ui-kit";
import { messages } from "./i18n";
import type { FleetProjectRow } from "./use-fleet-data";

type GroupByMode = "none" | "bot" | "tag" | "host";

function formatProjectMissionPrompt(targets: FleetProjectRow[], instruction: string): string {
  const lines = [
    instruction.trim(),
    "",
    "Target projects selected from the Cross-Server War Room:",
    ...targets.map((row) => {
      const runningWorkers = row.workers
        .filter((w) => w.status === "running" || w.pendingPermissions.length > 0 || w.status === "error")
        .slice(0, 5)
        .map((w) => `${w.title || w.id} (${w.id}, status=${w.status})`)
        .join("; ");
      return [
        `- **${row.displayName}**`,
        `  - serverId: \`${row.serverId}\` (${row.hostLabel})`,
        `  - projectId: \`${row.project.projectId}\``,
        `  - rootPath: \`${row.project.projectRootPath}\``,
        ...(row.tags.length > 0 ? [`  - tags: ${row.tags.join(", ")}`] : []),
        ...(runningWorkers ? [`  - mainConversations: ${runningWorkers}`] : []),
      ].join("\n");
    }),
  ];
  return lines.join("\n");
}

export function FleetBoardTab({
  theme,
  layout,
  navigation,
  projects,
  hosts,
  providers,
  bots,
  schedules,
  openScreen,
  onScheduleProject,
  hostErrors = [],
  onDispatch,
}: {
  theme: PluginScreenProps["theme"];
  layout: PluginScreenProps["layout"];
  navigation: PluginScreenProps["navigation"];
  projects: FleetProjectRow[];
  hosts: ReadonlyArray<{ serverId: string; label: string }>;
  providers: ProviderOption[];
  bots: BotProfile[];
  schedules: ScheduledTask[];
  openScreen: PluginScreenProps["openScreen"];
  onScheduleProject: (row: FleetProjectRow) => void;
  hostErrors?: ReadonlyArray<{ serverId: string; hostLabel: string; error: string }>;
  onDispatch: (input: {
    targets: BatchDispatchTarget[];
    prompt: string;
    isolation: "worktree" | "directory";
    branchName?: string;
    baseBranch?: string;
    provider?: string;
  }) => Promise<BatchDispatchResult[]>;
}) {
  const { t } = useTranslation(messages);
  const toast = useToast();
  const queryClient = useQueryClient();
  const saveMeta = useRpc(fleetMetaSaveRpc);
  const runHeartbeat = useRpc(botRunHeartbeatRpc);

  const [search, setSearch] = useState("");
  const [hostFilter, setHostFilter] = useState("all");
  const [tagFilter, setTagFilter] = useState("all");
  const [groupBy, setGroupBy] = useState<GroupByMode>("none");
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [expandedWorkers, setExpandedWorkers] = useState<Record<string, boolean>>({});

  const [editingRow, setEditingRow] = useState<FleetProjectRow | null>(null);
  const [aliasDraft, setAliasDraft] = useState("");
  const [tagsDraft, setTagsDraft] = useState("");
  const [providerDraft, setProviderDraft] = useState("");
  const [notesDraft, setNotesDraft] = useState("");
  const [assignedBotsDraft, setAssignedBotsDraft] = useState<string[]>([]);

  const [handOpen, setHandOpen] = useState(false);
  const [handTargets, setHandTargets] = useState<FleetProjectRow[]>([]);
  const [handBotId, setHandBotId] = useState("");
  const [handPrompt, setHandPrompt] = useState("");

  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [promptDraft, setPromptDraft] = useState("");
  const [isolation, setIsolation] = useState<"worktree" | "directory">("worktree");
  const [branchDraft, setBranchDraft] = useState("");
  const [baseBranchDraft, setBaseBranchDraft] = useState("");
  const [dispatchProvider, setDispatchProvider] = useState("");
  const [dispatchResults, setDispatchResults] = useState<BatchDispatchResult[] | null>(null);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const p of projects) {
      for (const tag of p.tags) set.add(tag);
    }
    return Array.from(set).sort();
  }, [projects]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (hostFilter !== "all" && p.serverId !== hostFilter) return false;
      if (tagFilter !== "all" && !p.tags.includes(tagFilter)) return false;
      if (!q) return true;
      return (
        p.displayName.toLowerCase().includes(q) ||
        p.project.projectRootPath.toLowerCase().includes(q) ||
        p.hostLabel.toLowerCase().includes(q) ||
        p.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [projects, search, hostFilter, tagFilter]);

  const selectedRows = useMemo(
    () => projects.filter((p) => selectedKeys.includes(p.key)),
    [projects, selectedKeys],
  );

  const metaMutation = useMutation({
    mutationFn: saveMeta,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["fleetBot", "meta"] });
      toast.show(t("common.saved"), { variant: "success" });
      setEditingRow(null);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const dispatchMutation = useMutation({
    mutationFn: async () => {
      const targets: BatchDispatchTarget[] = selectedRows.map((row) => ({
        serverId: row.serverId,
        projectId: row.project.projectId,
        rootPath: row.project.projectRootPath,
        title: row.displayName,
        provider: row.meta?.defaultProvider,
      }));
      return onDispatch({
        targets,
        prompt: promptDraft.trim(),
        isolation,
        branchName: branchDraft.trim() || undefined,
        baseBranch: baseBranchDraft.trim() || undefined,
        provider: dispatchProvider.trim() || undefined,
      });
    },
    onSuccess: (results) => {
      setDispatchResults(results);
      const okCount = results.filter((r) => r.ok).length;
      toast.show(t("board.dispatchSuccess", { ok: okCount, total: results.length }), {
        variant: okCount === results.length ? "success" : "warning",
      });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const botById = useMemo(() => new Map(bots.map((b) => [b.id, b])), [bots]);

  const activeScheduleCountByProject = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of schedules) {
      if (s.status !== "active" || !s.target?.serverId || !s.target?.rootPath) continue;
      const k = `${s.target.serverId}::${s.target.rootPath}`;
      map.set(k, (map.get(k) ?? 0) + 1);
    }
    return map;
  }, [schedules]);

  const groupedSections = useMemo<
    Array<{ id: string; title: string; bot?: BotProfile; rows: FleetProjectRow[] }>
  >(() => {
    if (groupBy === "none") {
      return [{ id: "all", title: "", bot: undefined as BotProfile | undefined, rows: filtered }];
    }
    if (groupBy === "bot") {
      const sections: Array<{
        id: string;
        title: string;
        bot?: BotProfile;
        rows: FleetProjectRow[];
      }> = [];
      for (const bot of bots) {
        const rows = filtered.filter((r) => r.assignedBotIds.includes(bot.id));
        if (rows.length > 0) {
          sections.push({ id: `bot-${bot.id}`, title: bot.name, bot, rows });
        }
      }
      const unassigned = filtered.filter(
        (r) => !r.assignedBotIds.some((id) => botById.has(id)),
      );
      if (unassigned.length > 0) {
        sections.push({
          id: "bot-unassigned",
          title: t("board.unassignedGroup"),
          rows: unassigned,
        });
      }
      return sections;
    }
    if (groupBy === "tag") {
      const sections: Array<{
        id: string;
        title: string;
        bot?: BotProfile;
        rows: FleetProjectRow[];
      }> = [];
      for (const tag of allTags) {
        const rows = filtered.filter((r) => r.tags.includes(tag));
        if (rows.length > 0) {
          sections.push({ id: `tag-${tag}`, title: `#${tag}`, rows });
        }
      }
      const untagged = filtered.filter((r) => r.tags.length === 0);
      if (untagged.length > 0) {
        sections.push({
          id: "tag-untagged",
          title: t("board.untaggedGroup"),
          rows: untagged,
        });
      }
      return sections;
    }

    const byHost = new Map<string, { label: string; rows: FleetProjectRow[] }>();
    for (const r of filtered) {
      const entry = byHost.get(r.serverId) ?? { label: r.hostLabel, rows: [] };
      entry.rows.push(r);
      byHost.set(r.serverId, entry);
    }
    return Array.from(byHost.entries()).map(([serverId, val]) => ({
      id: `host-${serverId}`,
      title: val.label,
      rows: val.rows,
    }));
  }, [groupBy, filtered, bots, botById, allTags, t]);

  const handMutation = useMutation({
    mutationFn: async () => {
      const targetBot = botById.get(handBotId);
      if (!targetBot) throw new Error("Select a Bot first");
      const customPrompt = formatProjectMissionPrompt(handTargets, handPrompt);
      const res = await runHeartbeat({ botId: targetBot.id, customPrompt });
      return { bot: targetBot, res };
    },
    onSuccess: ({ bot }) => {
      toast.show(t("board.handDispatched", { name: bot.name }), { variant: "success" });
      setHandOpen(false);
      openScreen({ screenId: "bot", params: { botId: bot.id } });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  function toggleSelect(key: string) {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  function openHandModal(targets: FleetProjectRow[]) {
    setHandTargets(targets);
    const preferredBotId =
      targets
        .flatMap((r) => r.assignedBotIds)
        .find((id) => botById.has(id)) ??
      bots[0]?.id ??
      "";
    setHandBotId(preferredBotId);
    setHandPrompt(t("board.handPresetInspect"));
    setHandOpen(true);
  }

  function openMetaEditor(row: FleetProjectRow) {
    setEditingRow(row);
    setAliasDraft(row.meta?.alias ?? "");
    setTagsDraft((row.meta?.tags ?? []).join(", "));
    setProviderDraft(row.meta?.defaultProvider ?? "");
    setNotesDraft(row.meta?.notes ?? "");
    setAssignedBotsDraft(row.assignedBotIds);
  }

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
            {t("board.title")}
          </Text>
          <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }}>
            {t("board.subtitle")}
          </Text>
        </View>
        {selectedRows.length > 0 ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <Badge label={t("board.selectedCount", { count: selectedRows.length })} tone="accent" theme={theme} />
            <ActionButton
              label={t("board.clearSelection")}
              theme={theme}
              onPress={() => setSelectedKeys([])}
            />
            <ActionButton
              label={t("board.handToBotBatch", { count: selectedRows.length })}
              icon="Bot"
              variant="primary"
              disabled={bots.length === 0}
              theme={theme}
              onPress={() => openHandModal(selectedRows)}
            />
            <ActionButton
              label={t("board.batchDispatch")}
              icon="Send"
              theme={theme}
              onPress={() => {
                setDispatchResults(null);
                setDispatchOpen(true);
              }}
            />
          </View>
        ) : null}
      </View>

      <View style={{ gap: 8 }}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder={t("common.searchPlaceholder")}
          placeholderTextColor={theme.colors.foregroundMuted}
          style={inputStyle}
        />

        <HorizontalScroller theme={theme} contentGap={8}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setHostFilter("all")}
            style={{
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 999,
              backgroundColor: hostFilter === "all" ? theme.colors.accent : theme.colors.surface1,
              borderWidth: 1,
              borderColor: hostFilter === "all" ? theme.colors.accent : theme.colors.border,
            }}
          >
            <Text
              style={{
                fontSize: 12,
                fontWeight: "600",
                color: hostFilter === "all" ? theme.colors.accentForeground : theme.colors.foreground,
              }}
            >
              {t("board.filterHost")}: {t("common.all")}
            </Text>
          </Pressable>
          {hosts.map((h) => {
            const active = hostFilter === h.serverId;
            return (
              <Pressable
                key={h.serverId}
                accessibilityRole="button"
                onPress={() => setHostFilter(h.serverId)}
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
                  {h.label}
                </Text>
              </Pressable>
            );
          })}
          {allTags.map((tag) => {
            const active = tagFilter === tag;
            return (
              <Pressable
                key={`tag-${tag}`}
                accessibilityRole="button"
                onPress={() => setTagFilter(active ? "all" : tag)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 999,
                  backgroundColor: active ? theme.colors.accent : theme.colors.surface2,
                  borderWidth: 1,
                  borderColor: active ? theme.colors.accent : theme.colors.border,
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: "600",
                    color: active ? theme.colors.accentForeground : theme.colors.foregroundMuted,
                  }}
                >
                  #{tag}
                </Text>
              </Pressable>
            );
          })}
        </HorizontalScroller>

        <HorizontalScroller theme={theme} contentGap={6}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foregroundMuted }}>
            {t("board.groupBy")}:
          </Text>
          {(
            [
              { id: "none", label: t("board.groupNone") },
              { id: "bot", label: t("board.groupBot") },
              { id: "tag", label: t("board.groupTag") },
              { id: "host", label: t("board.groupHost") },
            ] as const
          ).map((g) => {
            const active = groupBy === g.id;
            return (
              <Pressable
                key={g.id}
                accessibilityRole="button"
                onPress={() => setGroupBy(g.id)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 8,
                  backgroundColor: active ? theme.colors.accent : theme.colors.surface2,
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
                  {g.label}
                </Text>
              </Pressable>
            );
          })}
        </HorizontalScroller>
      </View>

      {hostErrors.length > 0 ? (
        <View
          style={{
            padding: 10,
            borderRadius: 8,
            backgroundColor: theme.colors.surface1,
            borderWidth: 1,
            borderColor: theme.colors.statusWarning,
            gap: 4,
          }}
        >
          {hostErrors.map((he) => (
            <Text key={he.serverId} style={{ fontSize: 12, color: theme.colors.statusWarning }}>
              {he.hostLabel} ({he.serverId}): {he.error}
            </Text>
          ))}
        </View>
      ) : null}

      {filtered.length === 0 ? (
        <EmptyState
          icon="FolderGit2"
          title={t("board.emptyTitle")}
          body={t("board.emptyBody")}
          theme={theme}
        />
      ) : (
        <View style={{ gap: 16 }}>
          {groupedSections.map((section) => (
            <View key={section.id} style={{ gap: 10 }}>
              {section.title ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  {section.bot ? (
                    <BotAvatar
                      avatar={section.bot.avatar}
                      botId={section.bot.id}
                      size={22}
                      theme={theme}
                    />
                  ) : null}
                  <Text style={{ fontSize: 14, fontWeight: "700", color: theme.colors.foreground }}>
                    {section.title}
                  </Text>
                  <Badge label={String(section.rows.length)} tone="muted" theme={theme} />
                </View>
              ) : null}

              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: 12,
                }}
              >
                {section.rows.map((row) => {
                  const selected = selectedKeys.includes(row.key);
                  const workersOpen = Boolean(expandedWorkers[row.key]);
                  const activeTimers = activeScheduleCountByProject.get(row.key) ?? 0;
                  const assignedBots = row.assignedBotIds
                    .map((id) => botById.get(id))
                    .filter((b): b is BotProfile => Boolean(b));

                  return (
                    <View
                      key={`${section.id}::${row.key}`}
                      style={{
                        width: layout.compact ? "100%" : "48%",
                        minWidth: layout.compact ? undefined : 300,
                      }}
                    >
                      <SectionCard theme={theme} highlighted={selected}>
                        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap", flex: 1 }}>
                            <Badge label={row.hostLabel} tone="muted" theme={theme} />
                            <Badge label={row.project.projectKind} tone="muted" theme={theme} />
                            <Pressable
                              accessibilityRole="button"
                              onPress={() =>
                                metaMutation.mutate({
                                  meta: {
                                    key: row.key,
                                    serverId: row.serverId,
                                    projectId: row.project.projectId,
                                    rootPath: row.project.projectRootPath,
                                    alias: row.meta?.alias,
                                    isCore: !row.isCore,
                                    assignedBotIds: row.assignedBotIds,
                                    tags: row.tags,
                                    defaultProvider: row.meta?.defaultProvider,
                                    notes: row.meta?.notes,
                                  },
                                })
                              }
                              style={{
                                paddingHorizontal: 8,
                                paddingVertical: 3,
                                borderRadius: 999,
                                backgroundColor: row.isCore ? theme.colors.accent : theme.colors.surface2,
                                borderWidth: 1,
                                borderColor: row.isCore ? theme.colors.accent : theme.colors.border,
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 11,
                                  fontWeight: "600",
                                  color: row.isCore ? theme.colors.accentForeground : theme.colors.foregroundMuted,
                                }}
                              >
                                {row.isCore ? t("board.coreProject") : t("board.markCore")}
                              </Text>
                            </Pressable>
                            {activeTimers > 0 ? (
                              <Badge
                                label={t("board.activeSchedulesCount", { count: activeTimers })}
                                tone="accent"
                                theme={theme}
                              />
                            ) : null}
                            {row.attentionCount > 0 ? (
                              <Badge
                                label={t("board.attentionCount", { count: row.attentionCount })}
                                tone="warning"
                                theme={theme}
                              />
                            ) : null}
                          </View>
                          <Pressable
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: selected }}
                            onPress={() => toggleSelect(row.key)}
                            style={{
                              paddingHorizontal: 10,
                              paddingVertical: 4,
                              borderRadius: 6,
                              backgroundColor: selected ? theme.colors.accent : theme.colors.surface2,
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 12,
                                fontWeight: "600",
                                color: selected ? theme.colors.accentForeground : theme.colors.foreground,
                              }}
                            >
                              {selected ? t("board.selected") : t("board.selectProject")}
                            </Text>
                          </Pressable>
                        </View>

                        <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.foreground }} numberOfLines={1}>
                          {row.displayName}
                        </Text>
                        <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }} numberOfLines={1}>
                          {row.project.projectRootPath}
                        </Text>

                        {assignedBots.length > 0 || row.tags.length > 0 ? (
                          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                            {assignedBots.map((bot) => (
                              <View
                                key={bot.id}
                                style={{
                                  flexDirection: "row",
                                  alignItems: "center",
                                  gap: 4,
                                  paddingHorizontal: 7,
                                  paddingVertical: 2,
                                  borderRadius: 999,
                                  backgroundColor: theme.colors.surface0,
                                  borderWidth: 1,
                                  borderColor: theme.colors.border,
                                }}
                              >
                                <BotAvatar avatar={bot.avatar} botId={bot.id} size={15} theme={theme} />
                                <Text style={{ fontSize: 11, fontWeight: "600", color: theme.colors.foreground }}>
                                  {bot.name}
                                </Text>
                              </View>
                            ))}
                            {row.tags.map((tag) => (
                              <Badge key={tag} label={`#${tag}`} tone="muted" theme={theme} />
                            ))}
                          </View>
                        ) : null}

                        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", paddingTop: 2 }}>
                          <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }}>
                            {t("board.workspacesCount", { count: row.workspaceCount })} ·{" "}
                            {t("board.activeWorkers", { count: row.activeWorkerCount })} ·{" "}
                            {t("board.totalWorkers", { count: row.workers.length })}
                          </Text>
                          <Pressable
                            accessibilityRole="button"
                            onPress={() =>
                              setExpandedWorkers((prev) => ({ ...prev, [row.key]: !prev[row.key] }))
                            }
                            style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
                          >
                            <Icon
                              name={workersOpen ? "ChevronDown" : "ChevronRight"}
                              size={13}
                              color={theme.colors.accent}
                            />
                            <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.accent }}>
                              {workersOpen
                                ? t("board.hideWorkers")
                                : t("board.expandWorkers", { count: row.workers.length })}
                            </Text>
                          </Pressable>
                        </View>

                        {workersOpen ? (
                          <View
                            style={{
                              gap: 6,
                              padding: 8,
                              borderRadius: 8,
                              backgroundColor: theme.colors.surface0,
                              borderWidth: 1,
                              borderColor: theme.colors.border,
                            }}
                          >
                            {row.workers.length === 0 ? (
                              <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted }}>
                                {t("board.noWorkers")}
                              </Text>
                            ) : (
                              row.workers.map((w) => {
                                const needs =
                                  w.pendingPermissions.length > 0 ||
                                  w.status === "error" ||
                                  Boolean(w.requiresAttention);
                                return (
                                  <View
                                    key={w.id}
                                    style={{
                                      flexDirection: "row",
                                      alignItems: "center",
                                      justifyContent: "space-between",
                                      gap: 8,
                                      paddingVertical: 4,
                                    }}
                                  >
                                    <View style={{ flex: 1, gap: 1 }}>
                                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                                        <Badge
                                          label={w.status}
                                          tone={
                                            needs
                                              ? "warning"
                                              : w.status === "running"
                                                ? "accent"
                                                : "muted"
                                          }
                                          theme={theme}
                                        />
                                        <Text
                                          style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground, flex: 1 }}
                                          numberOfLines={1}
                                        >
                                          {w.title || w.id}
                                        </Text>
                                      </View>
                                      <Text style={{ fontSize: 10, color: theme.colors.foregroundMuted }} numberOfLines={1}>
                                        {w.provider} · {w.id}
                                      </Text>
                                    </View>
                                    {navigation ? (
                                      <ActionButton
                                        label={t("common.openInTab")}
                                        icon="ExternalLink"
                                        theme={theme}
                                        onPress={() =>
                                          navigation.openAgent({
                                            agentId: w.id,
                                            serverId: row.serverId,
                                            ...(navigation.supportsFocusHost ? { focusHost: true } : {}),
                                          })
                                        }
                                      />
                                    ) : null}
                                  </View>
                                );
                              })
                            )}
                          </View>
                        ) : null}

                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "flex-end",
                            gap: 6,
                            flexWrap: "wrap",
                            paddingTop: 4,
                          }}
                        >
                          <ActionButton
                            label={t("board.handToBot")}
                            icon="Bot"
                            variant="primary"
                            disabled={bots.length === 0}
                            theme={theme}
                            onPress={() => openHandModal([row])}
                          />
                          <ActionButton
                            label={t("board.scheduleProject")}
                            icon="Clock"
                            disabled={bots.length === 0}
                            theme={theme}
                            onPress={() => onScheduleProject(row)}
                          />
                          <ActionButton
                            label={t("board.editMeta")}
                            icon="Pencil"
                            theme={theme}
                            onPress={() => openMetaEditor(row)}
                          />
                        </View>
                      </SectionCard>
                    </View>
                  );
                })}
              </View>
            </View>
          ))}
        </View>
      )}

      <Modal
        title={t("board.metaModalTitle")}
        open={Boolean(editingRow)}
        onOpenChange={(open) => {
          if (!open) setEditingRow(null);
        }}
      >
        <Modal.Content>
          {editingRow ? (
            <View style={{ gap: 12 }}>
              <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }}>
                {editingRow.hostLabel} · {editingRow.project.projectRootPath}
              </Text>
              <View style={{ gap: 4 }}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                  {t("board.aliasLabel")}
                </Text>
                <TextInput
                  value={aliasDraft}
                  onChangeText={setAliasDraft}
                  placeholder={editingRow.project.projectDisplayName}
                  placeholderTextColor={theme.colors.foregroundMuted}
                  style={inputStyle}
                />
              </View>
              <View style={{ gap: 4 }}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                  {t("board.tagsLabel")}
                </Text>
                <TextInput
                  value={tagsDraft}
                  onChangeText={setTagsDraft}
                  placeholder="backend, prod, gpu"
                  placeholderTextColor={theme.colors.foregroundMuted}
                  style={inputStyle}
                />
              </View>
              <View style={{ gap: 4 }}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                  {t("board.defaultProviderLabel")}
                </Text>
                <TextInput
                  value={providerDraft}
                  onChangeText={setProviderDraft}
                  placeholder="claude / codex"
                  placeholderTextColor={theme.colors.foregroundMuted}
                  style={inputStyle}
                />
              </View>
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                  {t("board.assignedBotsLabel")}
                </Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {bots.length === 0 ? (
                    <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted }}>
                      {t("board.noBotsHint")}
                    </Text>
                  ) : (
                    bots.map((bot) => {
                      const active = assignedBotsDraft.includes(bot.id);
                      return (
                        <Pressable
                          key={bot.id}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: active }}
                          onPress={() =>
                            setAssignedBotsDraft((prev) =>
                              prev.includes(bot.id)
                                ? prev.filter((id) => id !== bot.id)
                                : [...prev, bot.id],
                            )
                          }
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 6,
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: 8,
                            backgroundColor: active ? theme.colors.accent : theme.colors.surface2,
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
                    })
                  )}
                </View>
              </View>

              <View style={{ gap: 4 }}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                  {t("board.notesLabel")}
                </Text>
                <TextInput
                  value={notesDraft}
                  onChangeText={setNotesDraft}
                  multiline
                  numberOfLines={3}
                  placeholderTextColor={theme.colors.foregroundMuted}
                  style={[inputStyle, { minHeight: 72, textAlignVertical: "top" }]}
                />
              </View>
              <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
                <ActionButton label={t("common.cancel")} theme={theme} onPress={() => setEditingRow(null)} />
                <ActionButton
                  label={metaMutation.isPending ? t("common.saving") : t("common.save")}
                  variant="primary"
                  disabled={metaMutation.isPending}
                  theme={theme}
                  onPress={() => {
                    const tags = tagsDraft
                      .split(",")
                      .map((s) => s.trim())
                      .filter(Boolean);
                    metaMutation.mutate({
                      meta: {
                        key: editingRow.key,
                        serverId: editingRow.serverId,
                        projectId: editingRow.project.projectId,
                        rootPath: editingRow.project.projectRootPath,
                        alias: aliasDraft.trim() || undefined,
                        isCore: editingRow.isCore,
                        assignedBotIds: assignedBotsDraft,
                        tags,
                        defaultProvider: providerDraft.trim() || undefined,
                        notes: notesDraft.trim() || undefined,
                      },
                    });
                  }}
                />
              </View>
            </View>
          ) : null}
        </Modal.Content>
      </Modal>

      <Modal
        title={t("board.dispatchModalTitle")}
        open={dispatchOpen}
        onOpenChange={setDispatchOpen}
      >
        <Modal.Content>
          <View style={{ gap: 12 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {selectedRows.map((r) => (
                <Badge key={r.key} label={`${r.hostLabel}: ${r.displayName}`} tone="accent" theme={theme} />
              ))}
            </View>

            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("board.dispatchPromptLabel")}
              </Text>
              <TextInput
                value={promptDraft}
                onChangeText={setPromptDraft}
                multiline
                numberOfLines={4}
                placeholder={t("board.dispatchPromptPlaceholder")}
                placeholderTextColor={theme.colors.foregroundMuted}
                style={[inputStyle, { minHeight: 96, textAlignVertical: "top" }]}
              />
            </View>

            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("board.dispatchIsolation")}
              </Text>
              <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                {(["worktree", "directory"] as const).map((mode) => {
                  const active = isolation === mode;
                  return (
                    <Pressable
                      key={mode}
                      accessibilityRole="button"
                      onPress={() => setIsolation(mode)}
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
                        {mode === "worktree" ? t("board.isolationWorktree") : t("board.isolationDirectory")}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {isolation === "worktree" ? (
              <View style={{ flexDirection: layout.compact ? "column" : "row", gap: 8 }}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                    {t("board.branchNameLabel")}
                  </Text>
                  <TextInput
                    value={branchDraft}
                    onChangeText={setBranchDraft}
                    placeholder="fleet/task-1"
                    placeholderTextColor={theme.colors.foregroundMuted}
                    style={inputStyle}
                  />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                    {t("board.baseBranchLabel")}
                  </Text>
                  <TextInput
                    value={baseBranchDraft}
                    onChangeText={setBaseBranchDraft}
                    placeholder="origin/main"
                    placeholderTextColor={theme.colors.foregroundMuted}
                    style={inputStyle}
                  />
                </View>
              </View>
            ) : null}

            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("board.providerOverrideLabel")}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setDispatchProvider("")}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 8,
                    backgroundColor: !dispatchProvider ? theme.colors.accent : theme.colors.surface2,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      color: !dispatchProvider ? theme.colors.accentForeground : theme.colors.foreground,
                    }}
                  >
                    Auto
                  </Text>
                </Pressable>
                {providers.filter((p) => p.available).map((p) => {
                  const active = dispatchProvider === p.id;
                  return (
                    <Pressable
                      key={p.id}
                      accessibilityRole="button"
                      onPress={() => setDispatchProvider(p.id)}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 8,
                        backgroundColor: active ? theme.colors.accent : theme.colors.surface2,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          color: active ? theme.colors.accentForeground : theme.colors.foreground,
                        }}
                      >
                        {p.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {dispatchResults ? (
              <View style={{ gap: 8, paddingTop: 4 }}>
                <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.foreground }}>
                  {t("board.dispatchResults")}
                </Text>
                {dispatchResults.map((res, idx) => (
                  <View
                    key={`${res.serverId}-${res.rootPath}-${idx}`}
                    style={{
                      padding: 10,
                      borderRadius: 8,
                      backgroundColor: theme.colors.surface0,
                      borderWidth: 1,
                      borderColor: res.ok ? theme.colors.statusSuccess : theme.colors.statusDanger,
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                        {res.serverId} · {res.rootPath}
                      </Text>
                      <Text
                        style={{
                          fontSize: 11,
                          color: res.ok ? theme.colors.statusSuccess : theme.colors.statusDanger,
                        }}
                      >
                        {res.ok ? `Agent: ${res.agentId}` : res.error}
                      </Text>
                    </View>
                    {res.ok && res.agentId && navigation ? (
                      <ActionButton
                        label={t("common.openInTab")}
                        icon="ExternalLink"
                        theme={theme}
                        onPress={() => {
                          navigation.openAgent({
                            agentId: res.agentId!,
                            serverId: res.serverId,
                            ...(navigation.supportsFocusHost ? { focusHost: true } : {}),
                          });
                        }}
                      />
                    ) : null}
                  </View>
                ))}
              </View>
            ) : null}

            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
              <ActionButton label={t("common.close")} theme={theme} onPress={() => setDispatchOpen(false)} />
              <ActionButton
                label={
                  dispatchMutation.isPending
                    ? t("board.dispatching")
                    : t("board.runDispatch", { count: selectedRows.length })
                }
                icon="Send"
                variant="primary"
                disabled={dispatchMutation.isPending || !promptDraft.trim() || selectedRows.length === 0}
                theme={theme}
                onPress={() => dispatchMutation.mutate()}
              />
            </View>
          </View>
        </Modal.Content>
      </Modal>

      <Modal title={t("board.handModalTitle")} open={handOpen} onOpenChange={setHandOpen}>
        <Modal.Content>
          <View style={{ gap: 12 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {handTargets.map((r) => (
                <Badge key={r.key} label={`${r.hostLabel}: ${r.displayName}`} tone="accent" theme={theme} />
              ))}
            </View>

            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("board.chooseBotLabel")}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {bots.map((bot) => {
                  const active = handBotId === bot.id;
                  return (
                    <Pressable
                      key={bot.id}
                      accessibilityRole="button"
                      onPress={() => setHandBotId(bot.id)}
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
                      <BotAvatar avatar={bot.avatar} botId={bot.id} size={18} theme={theme} />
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
              </View>
            </View>

            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("board.handPresetLabel")}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {[
                  t("board.handPresetInspect"),
                  t("board.handPresetWatchGpu"),
                  t("board.handPresetDigest"),
                ].map((presetText) => (
                  <Pressable
                    key={presetText}
                    accessibilityRole="button"
                    onPress={() => setHandPrompt(presetText)}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 5,
                      borderRadius: 8,
                      backgroundColor:
                        handPrompt === presetText ? theme.colors.accent : theme.colors.surface2,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        color:
                          handPrompt === presetText
                            ? theme.colors.accentForeground
                            : theme.colors.foreground,
                      }}
                    >
                      {presetText}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("board.handPromptLabel")}
              </Text>
              <TextInput
                value={handPrompt}
                onChangeText={setHandPrompt}
                multiline
                numberOfLines={4}
                style={[inputStyle, { minHeight: 96, textAlignVertical: "top" }]}
              />
            </View>

            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
              <ActionButton
                label={t("common.cancel")}
                theme={theme}
                onPress={() => setHandOpen(false)}
              />
              <ActionButton
                label={t("board.handSubmit")}
                icon="Bot"
                variant="primary"
                disabled={
                  handMutation.isPending ||
                  !handBotId ||
                  !handPrompt.trim() ||
                  handTargets.length === 0
                }
                theme={theme}
                onPress={() => handMutation.mutate()}
              />
            </View>
          </View>
        </Modal.Content>
      </Modal>
    </View>
  );
}
