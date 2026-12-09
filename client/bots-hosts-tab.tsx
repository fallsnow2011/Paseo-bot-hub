import { type PluginScreenProps, useRpc, useTranslation } from "@getpaseo/plugin/client";
import { copyText, Modal, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { botCreateRpc, daemonHostAddRpc, daemonHostRemoveRpc } from "../shared/rpcs";
import { DEFAULT_BOT_AVATAR } from "../shared/avatars";
import type { BotProfile, ProviderOption } from "../shared/schemas";
import { BOT_TEMPLATES, type BotTemplate } from "../shared/templates";
import { AvatarPicker, BotAvatar } from "./components/bot-avatar";
import { ActionButton, Badge, EmptyState, HorizontalScroller, SectionCard } from "./components/ui-kit";
import { messages } from "./i18n";
import type { HostOverviewItem } from "./use-fleet-data";

function slugifyBotId(input: string): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "bot";
}

export function BotsHostsTab({
  theme,
  layout,
  openScreen,
  bots,
  providers,
  hostOverview,
}: {
  theme: PluginScreenProps["theme"];
  layout: PluginScreenProps["layout"];
  openScreen: PluginScreenProps["openScreen"];
  bots: BotProfile[];
  providers: ProviderOption[];
  hostOverview: HostOverviewItem[];
}) {
  const { t, locale } = useTranslation(messages);
  const isZh = locale.toLowerCase().startsWith("zh");
  const toast = useToast();
  const queryClient = useQueryClient();

  const createBot = useRpc(botCreateRpc);
  const addDaemonHost = useRpc(daemonHostAddRpc);
  const removeDaemonHost = useRpc(daemonHostRemoveRpc);

  const [newBotOpen, setNewBotOpen] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("blank");
  const [botName, setBotName] = useState("");
  const [botId, setBotId] = useState("");
  const [botIdEdited, setBotIdEdited] = useState(false);
  const [botDesc, setBotDesc] = useState("");
  const [botAvatar, setBotAvatar] = useState(DEFAULT_BOT_AVATAR);
  const [botProvider, setBotProvider] = useState("");
  const [botModel, setBotModel] = useState("");
  const [botCwd, setBotCwd] = useState("");
  const [botTags, setBotTags] = useState("");

  function uniqueSlug(base: string): string {
    const existing = new Set(bots.map((b) => b.id));
    if (!existing.has(base)) return base;
    let i = 2;
    while (existing.has(`${base}-${i}`)) i += 1;
    return `${base}-${i}`;
  }

  function applyTemplate(tpl: BotTemplate | null) {
    if (!tpl) {
      setSelectedTemplateId("blank");
      setBotName("");
      setBotId("");
      setBotIdEdited(false);
      setBotDesc("");
      setBotAvatar(DEFAULT_BOT_AVATAR);
      setBotTags("");
      return;
    }
    setSelectedTemplateId(tpl.id);
    setBotName(isZh ? tpl.nameZh : tpl.nameEn);
    setBotId(uniqueSlug(tpl.defaultSlug));
    setBotIdEdited(false);
    setBotDesc(isZh ? tpl.descriptionZh : tpl.descriptionEn);
    setBotAvatar(tpl.avatar);
    setBotTags(tpl.tags.join(", "));
  }

  const activeTemplate =
    BOT_TEMPLATES.find((tpl) => tpl.id === selectedTemplateId) ?? null;

  const [linkHostOpen, setLinkHostOpen] = useState(false);
  const [hostConn, setHostConn] = useState("");
  const [hostLabel, setHostLabel] = useState("");

  const createBotMutation = useMutation({
    mutationFn: () =>
      createBot({
        id: botId.trim() || slugifyBotId(botName),
        name: botName.trim(),
        description: botDesc.trim(),
        icon: "Bot",
        avatar: botAvatar,
        provider: botProvider.trim(),
        model: botModel.trim() || undefined,
        defaultCwd: botCwd.trim() || undefined,
        tags: botTags
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        ...(activeTemplate
          ? {
              systemPrompt: activeTemplate.systemPrompt,
              soul: activeTemplate.soul,
              memory: activeTemplate.memory,
              heartbeat: activeTemplate.heartbeat,
              quickPrompts: activeTemplate.quickPrompts,
              enabledToolGroups: activeTemplate.enabledToolGroups,
            }
          : {}),
      }),
    onSuccess: async ({ bot }) => {
      await queryClient.invalidateQueries({ queryKey: ["fleetBot", "bots"] });
      setNewBotOpen(false);
      setSelectedTemplateId("blank");
      setBotName("");
      setBotId("");
      setBotIdEdited(false);
      setBotDesc("");
      setBotAvatar(DEFAULT_BOT_AVATAR);
      setBotModel("");
      setBotCwd("");
      setBotTags("");
      openScreen({ screenId: "bot", params: { botId: bot.id } });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const addHostMutation = useMutation({
    mutationFn: () =>
      addDaemonHost({
        connection: hostConn.trim(),
        label: hostLabel.trim() || undefined,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["fleetBot", "daemonHosts"] });
      toast.show(t("common.saved"), { variant: "success" });
      setLinkHostOpen(false);
      setHostConn("");
      setHostLabel("");
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const removeHostMutation = useMutation({
    mutationFn: (registrationId: string) => removeDaemonHost({ registrationId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["fleetBot", "daemonHosts"] });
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

  return (
    <View style={{ gap: 20 }}>
      <View style={{ gap: 10 }}>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <View style={{ flex: 1, minWidth: 200, gap: 2 }}>
            <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.foreground }}>
              {t("botsHosts.botsTitle")}
            </Text>
            <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }}>
              {t("botsHosts.botsSubtitle")}
            </Text>
          </View>
          <ActionButton
            label={t("botsHosts.newBot")}
            icon="Plus"
            variant="primary"
            theme={theme}
            onPress={() => setNewBotOpen(true)}
          />
        </View>

        {bots.length === 0 ? (
          <EmptyState
            icon="Bot"
            title={t("botsHosts.emptyBotsTitle")}
            body={t("botsHosts.emptyBotsBody")}
            theme={theme}
          />
        ) : (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
            {bots.map((bot) => (
              <View
                key={bot.id}
                style={{
                  width: layout.compact ? "100%" : "48%",
                  minWidth: layout.compact ? undefined : 280,
                }}
              >
                <SectionCard theme={theme}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }}>
                      <BotAvatar avatar={bot.avatar} botId={bot.id} size={38} theme={theme} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.foreground }} numberOfLines={1}>
                          {bot.name}
                        </Text>
                        <Badge
                          label={bot.provider ? `${bot.provider}${bot.model ? `/${bot.model}` : ""}` : t("botsHosts.providerUnset")}
                          tone={bot.provider ? "accent" : "muted"}
                          theme={theme}
                        />
                      </View>
                    </View>
                    {bot.agentId ? <Badge label={bot.agentId.slice(0, 10)} tone="success" theme={theme} /> : null}
                  </View>

                  {bot.description ? (
                    <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }} numberOfLines={2}>
                      {bot.description}
                    </Text>
                  ) : null}

                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                    <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted }}>@{bot.id}</Text>
                    <ActionButton
                      label={t("botsHosts.openBot")}
                      icon="Bot"
                      variant="primary"
                      theme={theme}
                      onPress={() => openScreen({ screenId: "bot", params: { botId: bot.id } })}
                    />
                  </View>
                </SectionCard>
              </View>
            ))}
          </View>
        )}
      </View>

      <View style={{ gap: 10 }}>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <View style={{ flex: 1, minWidth: 200, gap: 2 }}>
            <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.foreground }}>
              {t("botsHosts.hostsTitle")}
            </Text>
            <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }}>
              {t("botsHosts.hostsSubtitle")}
            </Text>
          </View>
          <ActionButton
            label={t("botsHosts.linkDaemonHost")}
            icon="Server"
            variant="secondary"
            theme={theme}
            onPress={() => setLinkHostOpen(true)}
          />
        </View>

        <View style={{ gap: 8 }}>
          {hostOverview.map((host) => (
            <SectionCard key={host.serverId} theme={theme}>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <View style={{ flex: 1, minWidth: 180, gap: 2 }}>
                  <Text style={{ fontSize: 14, fontWeight: "700", color: theme.colors.foreground }}>
                    {host.label}
                  </Text>
                  <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted }}>
                    {host.serverId}
                    {host.daemonInfo?.targetDescription ? ` · ${host.daemonInfo.targetDescription}` : ""}
                  </Text>
                </View>

                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  {host.daemonInfo?.isSelf ? (
                    <Badge label={t("common.localSelf")} tone="accent" theme={theme} />
                  ) : null}
                  <Badge
                    label={t("botsHosts.appStatus", { status: host.appStatus })}
                    tone={host.appStatus === "online" ? "success" : "muted"}
                    theme={theme}
                  />
                  <Badge
                    label={
                      host.daemonInfo?.channel === "app_bridge"
                        ? t("botsHosts.appBridged")
                        : host.daemonLinked
                          ? t("botsHosts.daemonLinked")
                          : t("botsHosts.daemonNotLinked")
                    }
                    tone={
                      host.daemonInfo?.reachable
                        ? "success"
                        : host.daemonLinked
                          ? "warning"
                          : "muted"
                    }
                    theme={theme}
                  />
                  {host.daemonInfo?.registrationId && !host.daemonInfo.isSelf ? (
                    <ActionButton
                      label={t("botsHosts.daemonRemoveConfirm")}
                      icon="Trash2"
                      theme={theme}
                      onPress={() => removeHostMutation.mutate(host.daemonInfo!.registrationId!)}
                    />
                  ) : null}
                </View>
              </View>
            </SectionCard>
          ))}
        </View>
      </View>

      <Modal title={t("botsHosts.createBotTitle")} open={newBotOpen} onOpenChange={setNewBotOpen}>
        <Modal.Content>
          <View style={{ gap: 12 }}>
            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("botsHosts.templateSection")}
              </Text>
              <HorizontalScroller theme={theme} contentGap={8}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => applyTemplate(null)}
                  style={{
                    width: 148,
                    padding: 10,
                    borderRadius: 10,
                    backgroundColor: selectedTemplateId === "blank" ? theme.colors.surface2 : theme.colors.surface0,
                    borderWidth: selectedTemplateId === "blank" ? 2 : 1,
                    borderColor: selectedTemplateId === "blank" ? theme.colors.accent : theme.colors.border,
                    gap: 6,
                  }}
                >
                  <BotAvatar avatar={DEFAULT_BOT_AVATAR} size={28} theme={theme} />
                  <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.foreground }} numberOfLines={1}>
                    {t("botsHosts.blankTemplate")}
                  </Text>
                </Pressable>
                {BOT_TEMPLATES.map((tpl) => {
                  const active = selectedTemplateId === tpl.id;
                  return (
                    <Pressable
                      key={tpl.id}
                      accessibilityRole="button"
                      onPress={() => applyTemplate(tpl)}
                      style={{
                        width: 186,
                        padding: 10,
                        borderRadius: 10,
                        backgroundColor: active ? theme.colors.surface2 : theme.colors.surface0,
                        borderWidth: active ? 2 : 1,
                        borderColor: active ? theme.colors.accent : theme.colors.border,
                        gap: 6,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                        <BotAvatar avatar={tpl.avatar} size={28} theme={theme} />
                        <Badge
                          label={
                            tpl.category === "research"
                              ? t("botsHosts.researchBadge")
                              : t("botsHosts.engineeringBadge")
                          }
                          tone={tpl.category === "research" ? "accent" : "muted"}
                          theme={theme}
                        />
                      </View>
                      <Text style={{ fontSize: 12, fontWeight: "700", color: theme.colors.foreground }} numberOfLines={1}>
                        {isZh ? tpl.nameZh : tpl.nameEn}
                      </Text>
                      <Text style={{ fontSize: 10, color: theme.colors.foregroundMuted }} numberOfLines={2}>
                        {isZh ? tpl.descriptionZh : tpl.descriptionEn}
                      </Text>
                    </Pressable>
                  );
                })}
              </HorizontalScroller>
            </View>

            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("botsHosts.avatarLabel")}
              </Text>
              <AvatarPicker value={botAvatar} onChange={setBotAvatar} locale={locale} theme={theme} />
            </View>

            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("botsHosts.botNameLabel")}
              </Text>
              <TextInput
                value={botName}
                onChangeText={(text) => {
                  setBotName(text);
                  if (!botIdEdited) setBotId(slugifyBotId(text));
                }}
                placeholder="Release Coordinator"
                placeholderTextColor={theme.colors.foregroundMuted}
                style={inputStyle}
              />
            </View>

            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("botsHosts.botIdLabel")}
              </Text>
              <TextInput
                value={botId}
                onChangeText={(text) => {
                  setBotIdEdited(true);
                  setBotId(text);
                }}
                placeholder="release-coordinator"
                placeholderTextColor={theme.colors.foregroundMuted}
                style={inputStyle}
              />
            </View>

            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("botsHosts.botDescLabel")}
              </Text>
              <TextInput
                value={botDesc}
                onChangeText={setBotDesc}
                placeholder="Coordinates builds and cross-server checks"
                placeholderTextColor={theme.colors.foregroundMuted}
                style={inputStyle}
              />
            </View>

            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("botsHosts.botProviderLabel")}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setBotProvider("")}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 8,
                    backgroundColor: !botProvider ? theme.colors.accent : theme.colors.surface2,
                  }}
                >
                  <Text style={{ fontSize: 12, color: !botProvider ? theme.colors.accentForeground : theme.colors.foreground }}>
                    Auto
                  </Text>
                </Pressable>
                {providers.map((p) => {
                  const active = botProvider === p.id;
                  return (
                    <Pressable
                      key={p.id}
                      accessibilityRole="button"
                      onPress={() => setBotProvider(p.id)}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 5,
                        borderRadius: 8,
                        backgroundColor: active ? theme.colors.accent : theme.colors.surface2,
                        opacity: p.available ? 1 : 0.6,
                      }}
                    >
                      <Text style={{ fontSize: 12, color: active ? theme.colors.accentForeground : theme.colors.foreground }}>
                        {p.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("botsHosts.botModelLabel")}
              </Text>
              <TextInput
                value={botModel}
                onChangeText={setBotModel}
                placeholder="opus / gpt-5.4"
                placeholderTextColor={theme.colors.foregroundMuted}
                style={inputStyle}
              />
            </View>

            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("botsHosts.botCwdLabel")}
              </Text>
              <TextInput
                value={botCwd}
                onChangeText={setBotCwd}
                placeholder="/path/to/workspace"
                placeholderTextColor={theme.colors.foregroundMuted}
                style={inputStyle}
              />
            </View>

            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("botsHosts.botTagsLabel")}
              </Text>
              <TextInput
                value={botTags}
                onChangeText={setBotTags}
                placeholder="ops, deploy"
                placeholderTextColor={theme.colors.foregroundMuted}
                style={inputStyle}
              />
            </View>

            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
              <ActionButton label={t("common.cancel")} theme={theme} onPress={() => setNewBotOpen(false)} />
              <ActionButton
                label={createBotMutation.isPending ? t("common.saving") : t("botsHosts.botCreateAction")}
                variant="primary"
                disabled={createBotMutation.isPending || !botName.trim()}
                theme={theme}
                onPress={() => createBotMutation.mutate()}
              />
            </View>
          </View>
        </Modal.Content>
      </Modal>

      <Modal title={t("botsHosts.daemonAddTitle")} open={linkHostOpen} onOpenChange={setLinkHostOpen}>
        <Modal.Content>
          <View style={{ gap: 12 }}>
            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("botsHosts.daemonConnectionLabel")}
              </Text>
              <TextInput
                value={hostConn}
                onChangeText={setHostConn}
                placeholder={t("botsHosts.daemonConnectionPlaceholder")}
                placeholderTextColor={theme.colors.foregroundMuted}
                style={inputStyle}
              />
            </View>
            <View style={{ gap: 4 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}>
                {t("botsHosts.daemonLabelLabel")}
              </Text>
              <TextInput
                value={hostLabel}
                onChangeText={setHostLabel}
                placeholder="build-gpu-1"
                placeholderTextColor={theme.colors.foregroundMuted}
                style={inputStyle}
              />
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                void copyText("paseo host add <address> --label <name>").then(
                  () => toast.show(t("common.copied"), { variant: "success" }),
                  () => toast.error(t("common.copyFailed")),
                );
              }}
              style={{
                padding: 10,
                borderRadius: 8,
                backgroundColor: theme.colors.surface0,
                borderWidth: 1,
                borderColor: theme.colors.border,
              }}
            >
              <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }}>
                {t("botsHosts.daemonCliHint")}
              </Text>
            </Pressable>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
              <ActionButton label={t("common.cancel")} theme={theme} onPress={() => setLinkHostOpen(false)} />
              <ActionButton
                label={addHostMutation.isPending ? t("common.saving") : t("botsHosts.daemonLinkAction")}
                variant="primary"
                disabled={addHostMutation.isPending || !hostConn.trim()}
                theme={theme}
                onPress={() => addHostMutation.mutate()}
              />
            </View>
          </View>
        </Modal.Content>
      </Modal>
    </View>
  );
}
