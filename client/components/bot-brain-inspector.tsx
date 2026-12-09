import { type PluginScreenProps, useRpc, useTranslation } from "@getpaseo/plugin/client";
import {
  copyText,
  Icon,
  Markdown,
  Modal,
  ScrollView,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  botDeleteRpc,
  botPreviewPromptRpc,
  botReloadSessionRpc,
  botRunHeartbeatRpc,
  botSaveDocsRpc,
  botUpdateRpc,
  scheduleRunNowRpc,
  schedulesListRpc,
  scheduleUpdateRpc,
} from "../../shared/rpcs";
import type {
  BotDocs,
  BotProfile,
  BotQuickPrompt,
  BotToolGroups,
  DaemonHostInfo,
  FleetArtifactRef,
} from "../../shared/schemas";
import { resolveBotAvatar } from "../../shared/avatars";
import { messages } from "../i18n";
import { AvatarPicker } from "./bot-avatar";
import { ActionButton, Badge, SectionCard, SegmentedTabs } from "./ui-kit";

type StudioTab = "prompt" | "memory" | "tools" | "heartbeat" | "config";
type PromptDocKey = "systemPrompt" | "soul" | "userProfile" | "globalPolicy";
type MemoryTarget = "memory" | "dailyMemory";

function parseBulletLines(markdown: string): Array<{ lineIndex: number; text: string }> {
  const lines = markdown.split("\n");
  const items: Array<{ lineIndex: number; text: string }> = [];
  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
      items.push({ lineIndex: idx, text: trimmed.slice(2).trim() });
    }
  });
  return items;
}

export function BotBrainInspector({
  bot,
  docs,
  artifacts,
  daemonHosts,
  theme,
  layout,
  openScreen,
}: {
  bot: BotProfile;
  docs: BotDocs;
  artifacts: FleetArtifactRef[];
  daemonHosts: DaemonHostInfo[];
  theme: PluginScreenProps["theme"];
  layout: PluginScreenProps["layout"];
  openScreen: PluginScreenProps["openScreen"];
}) {
  const { t, locale } = useTranslation(messages);
  const toast = useToast();
  const queryClient = useQueryClient();

  const saveDocs = useRpc(botSaveDocsRpc);
  const updateBot = useRpc(botUpdateRpc);
  const deleteBot = useRpc(botDeleteRpc);
  const reloadSession = useRpc(botReloadSessionRpc);
  const previewPrompt = useRpc(botPreviewPromptRpc);
  const runHeartbeat = useRpc(botRunHeartbeatRpc);
  const listSchedules = useRpc(schedulesListRpc);
  const runScheduleNow = useRpc(scheduleRunNowRpc);
  const updateSchedule = useRpc(scheduleUpdateRpc);

  const [tab, setTab] = useState<StudioTab>("memory");
  const [promptKey, setPromptKey] = useState<PromptDocKey>("systemPrompt");
  const [promptEditMode, setPromptEditMode] = useState(false);

  const [memoryTarget, setMemoryTarget] = useState<MemoryTarget>("memory");
  const [memoryViewMode, setMemoryViewMode] = useState<"cards" | "raw">("cards");
  const [quickFact, setQuickFact] = useState("");

  const [heartbeatEditMode, setHeartbeatEditMode] = useState(false);

  const [systemDraft, setSystemDraft] = useState(docs.systemPrompt);
  const [soulDraft, setSoulDraft] = useState(docs.soul);
  const [userDraft, setUserDraft] = useState(docs.userProfile);
  const [policyDraft, setPolicyDraft] = useState(docs.globalPolicy);
  const [memoryDraft, setMemoryDraft] = useState(docs.memory);
  const [dailyDraft, setDailyDraft] = useState(docs.dailyMemory);
  const [heartbeatDraft, setHeartbeatDraft] = useState(docs.heartbeat);

  const [toolGroupsDraft, setToolGroupsDraft] = useState<BotToolGroups>(bot.enabledToolGroups);
  const [allowedHostsDraft, setAllowedHostsDraft] = useState<string[]>(bot.allowedHosts ?? []);
  const [quickPromptsDraft, setQuickPromptsDraft] = useState<BotQuickPrompt[]>(
    bot.quickPrompts ?? [],
  );
  const [newQpLabel, setNewQpLabel] = useState("");
  const [newQpPrompt, setNewQpPrompt] = useState("");

  const [nameDraft, setNameDraft] = useState(bot.name);
  const [descDraft, setDescDraft] = useState(bot.description);
  const [avatarDraft, setAvatarDraft] = useState(resolveBotAvatar(bot.avatar, bot.id).id);
  const [cwdDraft, setCwdDraft] = useState(bot.defaultCwd ?? "");

  const [effectiveModalOpen, setEffectiveModalOpen] = useState(false);

  const botSchedulesQuery = useQuery({
    queryKey: ["fleetBot", "schedules", bot.id],
    queryFn: () => listSchedules({ botId: bot.id }),
  });

  const runScheduleNowMutation = useMutation({
    mutationFn: runScheduleNow,
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: ["fleetBot", "schedules"] });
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

  const toggleScheduleMutation = useMutation({
    mutationFn: updateSchedule,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["fleetBot", "schedules"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });
  const [effectiveData, setEffectiveData] = useState<{
    composedPrompt: string;
    charCount: number;
    memoryChars: number;
    memoryTruncated: boolean;
    activeTools: string[];
  } | null>(null);

  useEffect(() => {
    setSystemDraft(docs.systemPrompt);
    setSoulDraft(docs.soul);
    setUserDraft(docs.userProfile);
    setPolicyDraft(docs.globalPolicy);
    setMemoryDraft(docs.memory);
    setDailyDraft(docs.dailyMemory);
    setHeartbeatDraft(docs.heartbeat);
  }, [
    bot.id,
    docs.systemPrompt,
    docs.soul,
    docs.userProfile,
    docs.globalPolicy,
    docs.memory,
    docs.dailyMemory,
    docs.heartbeat,
  ]);

  useEffect(() => {
    setNameDraft(bot.name);
    setDescDraft(bot.description);
    setAvatarDraft(resolveBotAvatar(bot.avatar, bot.id).id);
    setCwdDraft(bot.defaultCwd ?? "");
    setToolGroupsDraft(bot.enabledToolGroups);
    setAllowedHostsDraft(bot.allowedHosts ?? []);
    setQuickPromptsDraft(bot.quickPrompts ?? []);
  }, [bot.id, bot.updatedAt]);

  async function invalidateBot() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["fleetBot", "bot", bot.id] }),
      queryClient.invalidateQueries({ queryKey: ["fleetBot", "bots"] }),
    ]);
  }

  const saveDocsMutation = useMutation({
    mutationFn: async (input: {
      updates: Parameters<typeof saveDocs>[0];
      hotReload?: boolean;
    }) => {
      const res = await saveDocs(input.updates);
      if (input.hotReload && bot.agentId) {
        await reloadSession({ botId: bot.id });
      }
      return { res, hotReload: Boolean(input.hotReload) };
    },
    onSuccess: async ({ hotReload }) => {
      await invalidateBot();
      setPromptEditMode(false);
      setHeartbeatEditMode(false);
      toast.show(hotReload ? t("botScreen.reloaded") : t("botScreen.docsSaved"), {
        variant: "success",
      });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const updateBotMutation = useMutation({
    mutationFn: async (input: {
      patch: Parameters<typeof updateBot>[0];
      hotReload?: boolean;
    }) => {
      const res = await updateBot(input.patch);
      if (input.hotReload && bot.agentId) {
        await reloadSession({ botId: bot.id });
      }
      return { res, hotReload: Boolean(input.hotReload) };
    },
    onSuccess: async ({ hotReload }) => {
      await invalidateBot();
      toast.show(hotReload ? t("botScreen.reloaded") : t("botScreen.botUpdated"), {
        variant: "success",
      });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const previewMutation = useMutation({
    mutationFn: () => previewPrompt({ botId: bot.id }),
    onSuccess: (data) => {
      setEffectiveData(data);
      setEffectiveModalOpen(true);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const heartbeatRunMutation = useMutation({
    mutationFn: () => runHeartbeat({ botId: bot.id }),
    onSuccess: async () => {
      await invalidateBot();
      toast.show(t("botScreen.heartbeatSent"), { variant: "success" });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const deleteBotMutation = useMutation({
    mutationFn: () => deleteBot({ botId: bot.id }),
    onSuccess: async () => {
      await invalidateBot();
      openScreen({ screenId: "fleet", params: { tab: "bots-hosts" } });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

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

  const activePromptText =
    promptKey === "systemPrompt"
      ? systemDraft
      : promptKey === "soul"
        ? soulDraft
        : promptKey === "userProfile"
          ? userDraft
          : policyDraft;

  function setActivePromptText(next: string) {
    if (promptKey === "systemPrompt") setSystemDraft(next);
    else if (promptKey === "soul") setSoulDraft(next);
    else if (promptKey === "userProfile") setUserDraft(next);
    else setPolicyDraft(next);
  }

  const activeMemText = memoryTarget === "memory" ? memoryDraft : dailyDraft;
  function setActiveMemText(next: string) {
    if (memoryTarget === "memory") setMemoryDraft(next);
    else setDailyDraft(next);
  }

  const parsedBullets = useMemo(() => parseBulletLines(activeMemText), [activeMemText]);

  function addQuickFact() {
    const fact = quickFact.trim();
    if (!fact) return;
    const base = activeMemText.trimEnd();
    const updated = base ? `${base}\n- ${fact}\n` : `- ${fact}\n`;
    setActiveMemText(updated);
    setQuickFact("");
    saveDocsMutation.mutate({
      updates: {
        botId: bot.id,
        ...(memoryTarget === "memory" ? { memory: updated } : { dailyMemory: updated }),
      },
      hotReload: false,
    });
  }

  function removeBulletLine(lineIndex: number) {
    const lines = activeMemText.split("\n");
    lines.splice(lineIndex, 1);
    const updated = lines.join("\n");
    setActiveMemText(updated);
    saveDocsMutation.mutate({
      updates: {
        botId: bot.id,
        ...(memoryTarget === "memory" ? { memory: updated } : { dailyMemory: updated }),
      },
      hotReload: false,
    });
  }

  return (
    <View
      style={{
        flex: layout.compact ? 1 : undefined,
        width: layout.compact ? "100%" : 410,
        maxWidth: layout.compact ? undefined : 460,
        minWidth: 0,
        backgroundColor: theme.colors.surface1,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: theme.colors.border,
        padding: 12,
        gap: 10,
      }}
    >
      <SegmentedTabs<StudioTab>
        theme={theme}
        wrap
        activeId={tab}
        onChange={setTab}
        items={[
          { id: "memory", label: t("botScreen.tabMemory"), icon: "Brain" },
          { id: "prompt", label: t("botScreen.tabPrompt"), icon: "FileText" },
          { id: "tools", label: t("botScreen.tabTools"), icon: "Shield" },
          { id: "heartbeat", label: t("botScreen.tabHeartbeat"), icon: "Activity" },
          { id: "config", label: t("botScreen.tabConfig"), icon: "Settings" },
        ]}
      />

      {tab === "prompt" ? (
        <View style={{ flex: 1, gap: 8, minHeight: 300, minWidth: 0 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {(
              [
                { key: "systemPrompt", label: t("botScreen.docSystem") },
                { key: "soul", label: t("botScreen.docSoul") },
                { key: "userProfile", label: t("botScreen.docUser") },
                { key: "globalPolicy", label: t("botScreen.docPolicy") },
              ] as const
            ).map((item) => {
              const active = promptKey === item.key;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="button"
                  onPress={() => {
                    setPromptKey(item.key);
                    setPromptEditMode(false);
                  }}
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
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", justifyContent: "space-between" }}>
            <View style={{ flexDirection: "row", gap: 6 }}>
              <ActionButton
                label={promptEditMode ? t("botScreen.previewMode") : t("botScreen.editMode")}
                icon={promptEditMode ? "Eye" : "Pencil"}
                theme={theme}
                onPress={() => setPromptEditMode((v) => !v)}
              />
              <ActionButton
                label={t("botScreen.previewEffective")}
                icon="Scan"
                disabled={previewMutation.isPending}
                theme={theme}
                onPress={() => previewMutation.mutate()}
              />
            </View>
            {promptEditMode ? (
              <ActionButton
                label={t("botScreen.saveAndReload")}
                icon="RefreshCw"
                variant="primary"
                disabled={saveDocsMutation.isPending}
                theme={theme}
                onPress={() =>
                  saveDocsMutation.mutate({
                    updates: {
                      botId: bot.id,
                      [promptKey]: activePromptText,
                    },
                    hotReload: true,
                  })
                }
              />
            ) : null}
          </View>

          {promptEditMode ? (
            <TextInput
              value={activePromptText}
              onChangeText={setActivePromptText}
              multiline
              style={[
                inputStyle,
                { flex: 1, minHeight: 260, textAlignVertical: "top", fontFamily: "monospace" },
              ]}
            />
          ) : (
            <ScrollView
              style={{
                flex: 1,
                backgroundColor: theme.colors.surface0,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: theme.colors.border,
                padding: 12,
              }}
            >
              <Markdown>{activePromptText || "_(empty)_"}</Markdown>
            </ScrollView>
          )}
        </View>
      ) : null}

      {tab === "memory" ? (
        <View style={{ flex: 1, gap: 8, minHeight: 300, minWidth: 0 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
            <View style={{ flexDirection: "row", gap: 6 }}>
              {(
                [
                  { id: "memory", label: t("botScreen.coreMemory") },
                  { id: "dailyMemory", label: t("botScreen.dailyMemory", { date: docs.dailyDate }) },
                ] as const
              ).map((item) => {
                const active = memoryTarget === item.id;
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    onPress={() => setMemoryTarget(item.id)}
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
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={{ flexDirection: "row", gap: 6 }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setMemoryViewMode((m) => (m === "cards" ? "raw" : "cards"))}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 5,
                  borderRadius: 8,
                  backgroundColor: theme.colors.surface2,
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: "600", color: theme.colors.foreground }}>
                  {memoryViewMode === "cards" ? t("botScreen.rawMode") : t("botScreen.cardsMode")}
                </Text>
              </Pressable>
            </View>
          </View>

          <View style={{ flexDirection: "row", gap: 6, minWidth: 0 }}>
            <TextInput
              value={quickFact}
              onChangeText={setQuickFact}
              placeholder={t("botScreen.quickFactPlaceholder")}
              placeholderTextColor={theme.colors.foregroundMuted}
              style={[inputStyle, { flex: 1, minWidth: 0 }]}
            />
            <ActionButton
              label={t("botScreen.addFact")}
              icon="Plus"
              variant="primary"
              disabled={!quickFact.trim() || saveDocsMutation.isPending}
              theme={theme}
              onPress={addQuickFact}
            />
          </View>

          {memoryViewMode === "cards" ? (
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 6, paddingBottom: 12 }}>
              {parsedBullets.length === 0 ? (
                <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted, padding: 8 }}>
                  {t("botScreen.noFacts")}
                </Text>
              ) : (
                parsedBullets.map((item) => (
                  <View
                    key={`${item.lineIndex}-${item.text.slice(0, 16)}`}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      padding: 10,
                      borderRadius: 8,
                      backgroundColor: theme.colors.surface0,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                    }}
                  >
                    <Text style={{ flex: 1, fontSize: 12, color: theme.colors.foreground }}>
                      {item.text}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t("common.delete")}
                      onPress={() => removeBulletLine(item.lineIndex)}
                      style={{ padding: 4 }}
                    >
                      <Icon name="Trash2" size={14} color={theme.colors.foregroundMuted} />
                    </Pressable>
                  </View>
                ))
              )}
            </ScrollView>
          ) : (
            <View style={{ flex: 1, gap: 8 }}>
              <TextInput
                value={activeMemText}
                onChangeText={setActiveMemText}
                multiline
                style={[
                  inputStyle,
                  { flex: 1, minHeight: 220, textAlignVertical: "top", fontFamily: "monospace" },
                ]}
              />
              <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
                <ActionButton
                  label={t("botScreen.saveAndReload")}
                  icon="RefreshCw"
                  variant="primary"
                  disabled={saveDocsMutation.isPending}
                  theme={theme}
                  onPress={() =>
                    saveDocsMutation.mutate({
                      updates: {
                        botId: bot.id,
                        ...(memoryTarget === "memory"
                          ? { memory: memoryDraft }
                          : { dailyMemory: dailyDraft }),
                      },
                      hotReload: true,
                    })
                  }
                />
              </View>
            </View>
          )}
        </View>
      ) : null}

      {tab === "tools" ? (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 12, paddingBottom: 16 }}>
          <SectionCard theme={theme}>
            <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.foreground }}>
              {t("botScreen.toolsSectionTitle")}
            </Text>
            {(
              [
                { key: "fleetRead", label: t("botScreen.toolFleetRead") },
                { key: "workerDispatch", label: t("botScreen.toolWorkerDispatch") },
                { key: "memoryWrite", label: t("botScreen.toolMemoryWrite") },
                { key: "artifacts", label: t("botScreen.toolArtifacts") },
                { key: "notifications", label: t("botScreen.toolNotifications") },
                { key: "schedules", label: t("botScreen.toolSchedules") },
              ] as const
            ).map((item) => {
              const enabled = toolGroupsDraft[item.key];
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: enabled }}
                  onPress={() =>
                    setToolGroupsDraft((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                  }
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    paddingVertical: 6,
                    gap: 8,
                  }}
                >
                  <Text style={{ flex: 1, fontSize: 12, color: theme.colors.foreground }}>
                    {item.label}
                  </Text>
                  <Badge
                    label={enabled ? "ON" : "OFF"}
                    tone={enabled ? "success" : "muted"}
                    theme={theme}
                  />
                </Pressable>
              );
            })}
          </SectionCard>

          <SectionCard theme={theme}>
            <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.foreground }}>
              {t("botScreen.allowedHostsTitle")}
            </Text>
            <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted }}>
              {t("botScreen.allowedHostsHint")}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {allowedHostsDraft.length === 0 ? (
                <Badge label={t("botScreen.allHostsAllowed")} tone="accent" theme={theme} />
              ) : null}
              {daemonHosts.map((h) => {
                const selected = allowedHostsDraft.includes(h.serverId);
                return (
                  <Pressable
                    key={h.serverId}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    onPress={() =>
                      setAllowedHostsDraft((prev) =>
                        prev.includes(h.serverId)
                          ? prev.filter((id) => id !== h.serverId)
                          : [...prev, h.serverId],
                      )
                    }
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      borderRadius: 8,
                      backgroundColor: selected ? theme.colors.accent : theme.colors.surface0,
                      borderWidth: 1,
                      borderColor: selected ? theme.colors.accent : theme.colors.border,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: "600",
                        color: selected ? theme.colors.accentForeground : theme.colors.foreground,
                      }}
                    >
                      {h.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </SectionCard>

          <ActionButton
            label={t("botScreen.saveAndReload")}
            icon="RefreshCw"
            variant="primary"
            disabled={updateBotMutation.isPending}
            theme={theme}
            onPress={() =>
              updateBotMutation.mutate({
                patch: {
                  botId: bot.id,
                  enabledToolGroups: toolGroupsDraft,
                  allowedHosts: allowedHostsDraft,
                },
                hotReload: true,
              })
            }
          />
        </ScrollView>
      ) : null}

      {tab === "heartbeat" ? (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 12, paddingBottom: 16 }}>
          <SectionCard theme={theme}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.foreground }}>
                {t("botScreen.botSchedulesTitle")}
              </Text>
              <ActionButton
                label={t("botScreen.manageAllSchedules")}
                icon="Clock"
                theme={theme}
                onPress={() => openScreen({ screenId: "fleet", params: { tab: "schedules" } })}
              />
            </View>
            {(botSchedulesQuery.data?.schedules ?? []).length === 0 ? (
              <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }}>
                {t("botScreen.botSchedulesEmpty")}
              </Text>
            ) : (
              (botSchedulesQuery.data?.schedules ?? []).slice(0, 6).map((sched) => (
                <View
                  key={sched.id}
                  style={{
                    padding: 8,
                    borderRadius: 8,
                    backgroundColor: theme.colors.surface0,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    gap: 6,
                  }}
                >
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                    <Text style={{ flex: 1, fontSize: 12, fontWeight: "700", color: theme.colors.foreground }} numberOfLines={1}>
                      {sched.title}
                    </Text>
                    <Badge
                      label={sched.status}
                      tone={sched.status === "active" ? "accent" : sched.status === "failed" ? "danger" : "muted"}
                      theme={theme}
                    />
                  </View>
                  <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted }} numberOfLines={1}>
                    {sched.nextRunAt ? `${t("schedules.nextRunLabel")}: ${new Date(sched.nextRunAt).toLocaleString()}` : sched.autoFixPolicy}
                  </Text>
                  <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                    <ActionButton
                      label={t("schedules.runNow")}
                      icon="Play"
                      disabled={runScheduleNowMutation.isPending}
                      theme={theme}
                      onPress={() => runScheduleNowMutation.mutate({ scheduleId: sched.id })}
                    />
                    {sched.status === "active" || sched.status === "paused" ? (
                      <ActionButton
                        label={sched.status === "active" ? t("schedules.pause") : t("schedules.resume")}
                        icon={sched.status === "active" ? "Pause" : "RefreshCw"}
                        disabled={toggleScheduleMutation.isPending}
                        theme={theme}
                        onPress={() =>
                          toggleScheduleMutation.mutate({
                            scheduleId: sched.id,
                            status: sched.status === "active" ? "paused" : "active",
                          })
                        }
                      />
                    ) : null}
                  </View>
                </View>
              ))
            )}
          </SectionCard>

          <SectionCard theme={theme}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.foreground }}>
                {t("botScreen.heartbeatTitle")}
              </Text>
              <ActionButton
                label={t("botScreen.runHeartbeatNow")}
                icon="Play"
                variant="primary"
                disabled={heartbeatRunMutation.isPending}
                theme={theme}
                onPress={() => heartbeatRunMutation.mutate()}
              />
            </View>

            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
              <ActionButton
                label={heartbeatEditMode ? t("botScreen.previewMode") : t("botScreen.editMode")}
                icon={heartbeatEditMode ? "Eye" : "Pencil"}
                theme={theme}
                onPress={() => setHeartbeatEditMode((v) => !v)}
              />
              {heartbeatEditMode ? (
                <ActionButton
                  label={t("common.save")}
                  icon="Check"
                  variant="primary"
                  disabled={saveDocsMutation.isPending}
                  theme={theme}
                  onPress={() =>
                    saveDocsMutation.mutate({
                      updates: { botId: bot.id, heartbeat: heartbeatDraft },
                      hotReload: false,
                    })
                  }
                />
              ) : null}
            </View>

            {heartbeatEditMode ? (
              <TextInput
                value={heartbeatDraft}
                onChangeText={setHeartbeatDraft}
                multiline
                style={[inputStyle, { minHeight: 160, textAlignVertical: "top", fontFamily: "monospace" }]}
              />
            ) : (
              <View
                style={{
                  backgroundColor: theme.colors.surface0,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  padding: 10,
                }}
              >
                <Markdown>{heartbeatDraft || "_(empty)_"}</Markdown>
              </View>
            )}
          </SectionCard>

          <SectionCard theme={theme}>
            <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.foreground }}>
              {t("botScreen.quickPromptsTitle")}
            </Text>
            {quickPromptsDraft.map((qp) => (
              <View
                key={qp.id}
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8,
                  padding: 8,
                  borderRadius: 8,
                  backgroundColor: theme.colors.surface0,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                }}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.foreground }}>
                    {qp.label}
                  </Text>
                  <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted }} numberOfLines={2}>
                    {qp.prompt}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    const next = quickPromptsDraft.filter((item) => item.id !== qp.id);
                    setQuickPromptsDraft(next);
                    updateBotMutation.mutate({
                      patch: { botId: bot.id, quickPrompts: next },
                      hotReload: false,
                    });
                  }}
                >
                  <Icon name="Trash2" size={14} color={theme.colors.foregroundMuted} />
                </Pressable>
              </View>
            ))}

            <TextInput
              value={newQpLabel}
              onChangeText={setNewQpLabel}
              placeholder={t("botScreen.quickPromptLabel")}
              placeholderTextColor={theme.colors.foregroundMuted}
              style={inputStyle}
            />
            <TextInput
              value={newQpPrompt}
              onChangeText={setNewQpPrompt}
              placeholder={t("botScreen.quickPromptText")}
              placeholderTextColor={theme.colors.foregroundMuted}
              multiline
              style={[inputStyle, { minHeight: 64, textAlignVertical: "top" }]}
            />
            <ActionButton
              label={t("botScreen.addQuickPrompt")}
              icon="Plus"
              disabled={!newQpLabel.trim() || !newQpPrompt.trim() || updateBotMutation.isPending}
              theme={theme}
              onPress={() => {
                const next = [
                  ...quickPromptsDraft,
                  {
                    id: `qp_${Date.now().toString(36)}`,
                    label: newQpLabel.trim(),
                    prompt: newQpPrompt.trim(),
                  },
                ];
                setQuickPromptsDraft(next);
                setNewQpLabel("");
                setNewQpPrompt("");
                updateBotMutation.mutate({
                  patch: { botId: bot.id, quickPrompts: next },
                  hotReload: false,
                });
              }}
            />
          </SectionCard>
        </ScrollView>
      ) : null}

      {tab === "config" ? (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 12, paddingBottom: 16 }}>
          <SectionCard theme={theme}>
            <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.foreground }}>
              {bot.name} (@{bot.id})
            </Text>
            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("botsHosts.botNameLabel")}
              </Text>
              <TextInput value={nameDraft} onChangeText={setNameDraft} style={inputStyle} />
            </View>
            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("botsHosts.botDescLabel")}
              </Text>
              <TextInput value={descDraft} onChangeText={setDescDraft} style={inputStyle} />
            </View>
            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("botScreen.avatarLabel")}
              </Text>
              <AvatarPicker value={avatarDraft} onChange={setAvatarDraft} locale={locale} theme={theme} />
            </View>
            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("botsHosts.botCwdLabel")}
              </Text>
              <TextInput
                value={cwdDraft}
                onChangeText={setCwdDraft}
                placeholder="/path/to/workspace"
                placeholderTextColor={theme.colors.foregroundMuted}
                style={inputStyle}
              />
            </View>
            <ActionButton
              label={updateBotMutation.isPending ? t("common.saving") : t("common.save")}
              variant="primary"
              disabled={updateBotMutation.isPending}
              theme={theme}
              onPress={() =>
                updateBotMutation.mutate({
                  patch: {
                    botId: bot.id,
                    name: nameDraft.trim() || bot.name,
                    description: descDraft.trim(),
                    avatar: avatarDraft,
                    defaultCwd: cwdDraft.trim() || null,
                  },
                  hotReload: false,
                })
              }
            />
          </SectionCard>

          <SectionCard theme={theme}>
            <Text style={{ fontSize: 13, fontWeight: "700", color: theme.colors.foreground }}>
              {t("botScreen.artifactsTitle")}
            </Text>
            {artifacts.length === 0 ? (
              <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }}>
                {t("botScreen.artifactsEmpty")}
              </Text>
            ) : (
              <View style={{ gap: 8 }}>
                {artifacts.map((art) => (
                  <View
                    key={art.id}
                    style={{
                      padding: 8,
                      borderRadius: 8,
                      backgroundColor: theme.colors.surface0,
                      borderWidth: 1,
                      borderColor: theme.colors.border,
                      gap: 4,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <Text
                        style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground, flex: 1 }}
                        numberOfLines={1}
                      >
                        {art.label || art.filePath}
                      </Text>
                      <ActionButton
                        label={t("common.copy")}
                        icon="Copy"
                        theme={theme}
                        onPress={() => {
                          void copyText(art.filePath).then(
                            () => toast.show(t("common.copied"), { variant: "success" }),
                            () => toast.error(t("common.copyFailed")),
                          );
                        }}
                      />
                    </View>
                    <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted }} numberOfLines={1}>
                      {art.serverId} · {art.filePath}
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </SectionCard>

          <SectionCard theme={theme}>
            <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }}>
              {t("botScreen.deleteBotHint")}
            </Text>
            <ActionButton
              label={t("botScreen.deleteBot")}
              icon="Trash2"
              variant="danger"
              disabled={deleteBotMutation.isPending}
              theme={theme}
              onPress={() => deleteBotMutation.mutate()}
            />
          </SectionCard>
        </ScrollView>
      ) : null}

      <Modal
        title={t("botScreen.effectiveTitle")}
        open={effectiveModalOpen}
        onOpenChange={setEffectiveModalOpen}
      >
        <Modal.Content>
          {effectiveData ? (
            <View style={{ gap: 10 }}>
              <Badge
                label={t("botScreen.effectiveStats", {
                  chars: effectiveData.charCount,
                  memChars: effectiveData.memoryChars,
                  tools: effectiveData.activeTools.length,
                })}
                tone="accent"
                theme={theme}
              />
              {effectiveData.memoryTruncated ? (
                <Badge label={t("botScreen.memoryTruncated")} tone="warning" theme={theme} />
              ) : null}
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                {effectiveData.activeTools.map((toolName) => (
                  <Badge key={toolName} label={toolName} tone="muted" theme={theme} />
                ))}
              </View>
              <View
                style={{
                  backgroundColor: theme.colors.surface0,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  padding: 10,
                }}
              >
                <Markdown>{effectiveData.composedPrompt}</Markdown>
              </View>
            </View>
          ) : null}
        </Modal.Content>
      </Modal>
    </View>
  );
}
