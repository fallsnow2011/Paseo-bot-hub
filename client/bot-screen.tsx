import { type PluginScreenProps, useRpc, useTranslation } from "@getpaseo/plugin/client";
import { AgentChat, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import {
  botEnsureSessionRpc,
  botGetRpc,
  botReloadSessionRpc,
  botsListRpc,
  daemonHostsListRpc,
} from "../shared/rpcs";
import { BotBrainInspector } from "./components/bot-brain-inspector";
import { BotAvatar } from "./components/bot-avatar";
import { BotRuntimeBar } from "./components/runtime-bar";
import { ActionButton } from "./components/ui-kit";
import { messages } from "./i18n";
import { useFleetSubscriptionSync } from "./use-fleet-data";

export function BotScreen({
  theme,
  layout,
  host,
  params,
  openScreen,
  navigation,
}: PluginScreenProps) {
  useFleetSubscriptionSync();
  const { t } = useTranslation(messages);
  const toast = useToast();
  const queryClient = useQueryClient();

  const botId = params.botId || "";
  const getBot = useRpc(botGetRpc);
  const listBots = useRpc(botsListRpc);
  const listDaemonHosts = useRpc(daemonHostsListRpc);
  const ensureSession = useRpc(botEnsureSessionRpc);
  const reloadSession = useRpc(botReloadSessionRpc);

  const [inspectorOpen, setInspectorOpen] = useState(!layout.compact);

  const botQuery = useQuery({
    queryKey: ["fleetBot", "bot", botId],
    queryFn: () => getBot({ botId }),
    enabled: Boolean(botId),
  });

  const botsListQuery = useQuery({
    queryKey: ["fleetBot", "bots"],
    queryFn: () => listBots({}),
  });

  const daemonHostsQuery = useQuery({
    queryKey: ["fleetBot", "daemonHosts"],
    queryFn: () => listDaemonHosts({}),
  });

  const bot = botQuery.data?.bot;
  const docs = botQuery.data?.docs;
  const artifacts = botQuery.data?.artifacts ?? [];
  const providers = botsListQuery.data?.providers ?? [];
  const daemonHosts = daemonHostsQuery.data?.hosts ?? [];

  const ensureMutation = useMutation({
    mutationFn: (opts: { forceNew?: boolean; providerOverride?: string }) =>
      ensureSession({
        botId,
        forceNew: opts.forceNew ?? false,
        providerOverride: opts.providerOverride,
      }),
    onSuccess: async (_res, vars) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["fleetBot", "bot", botId] }),
        queryClient.invalidateQueries({ queryKey: ["fleetBot", "bots"] }),
      ]);
      if (vars.forceNew) {
        toast.show(t("botScreen.sessionStarted"), { variant: "success" });
      }
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const reloadMutation = useMutation({
    mutationFn: () => reloadSession({ botId }),
    onSuccess: (res) => {
      toast.show(res.reloaded ? t("botScreen.reloaded") : res.message, { variant: "info" });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  useEffect(() => {
    if (bot && !bot.agentId && !ensureMutation.isPending && !ensureMutation.isError) {
      ensureMutation.mutate({ forceNew: false });
    }
  }, [bot?.id, bot?.agentId]);

  if (botQuery.isLoading) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: theme.colors.surface0,
          gap: 10,
        }}
      >
        <ActivityIndicator color={theme.colors.accent} />
        <Text style={{ fontSize: 13, color: theme.colors.foregroundMuted }}>{t("common.loading")}</Text>
      </View>
    );
  }

  if (!botId || botQuery.isError || !bot || !docs) {
    return (
      <View
        style={{
          flex: 1,
          padding: 24,
          backgroundColor: theme.colors.surface0,
          gap: 12,
        }}
      >
        <Text style={{ fontSize: 14, color: theme.colors.statusDanger }}>
          {botQuery.error instanceof Error ? botQuery.error.message : `Bot "${botId}" not found`}
        </Text>
        <ActionButton
          label={t("nav.fleetControl")}
          icon="Radar"
          theme={theme}
          onPress={() => openScreen({ screenId: "fleet" })}
        />
      </View>
    );
  }

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: theme.colors.surface0,
        padding: layout.compact ? 12 : 16,
        gap: 10,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 10,
          flexWrap: "wrap",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flex: 1, minWidth: 180 }}>
          <BotAvatar avatar={bot.avatar} botId={bot.id} size={36} theme={theme} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 16, fontWeight: "700", color: theme.colors.foreground }}>
              {bot.name}
            </Text>
            {bot.description ? (
              <Text style={{ fontSize: 11, color: theme.colors.foregroundMuted }} numberOfLines={1}>
                {bot.description}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          {bot.agentId ? (
            <ActionButton
              label={t("botScreen.reloadPrompt")}
              icon="RefreshCw"
              disabled={reloadMutation.isPending}
              theme={theme}
              onPress={() => reloadMutation.mutate()}
            />
          ) : null}
          <ActionButton
            label={t("botScreen.newSession")}
            icon="Plus"
            disabled={ensureMutation.isPending}
            theme={theme}
            onPress={() => ensureMutation.mutate({ forceNew: true })}
          />
          {bot.agentId && navigation ? (
            <ActionButton
              label={t("common.openInTab")}
              icon="ExternalLink"
              theme={theme}
              onPress={() => {
                navigation.openAgent({
                  agentId: bot.agentId!,
                  serverId: host.id,
                  ...(navigation.supportsFocusHost ? { focusHost: true } : {}),
                });
              }}
            />
          ) : null}
          <ActionButton
            label={inspectorOpen ? t("botScreen.hideInspector") : t("botScreen.inspector")}
            icon="Brain"
            variant={inspectorOpen ? "primary" : "secondary"}
            theme={theme}
            onPress={() => setInspectorOpen((v) => !v)}
          />
        </View>
      </View>

      <View
        style={{
          flex: 1,
          flexDirection: layout.compact ? "column" : "row",
          gap: 12,
          minHeight: 360,
        }}
      >
        {!(layout.compact && inspectorOpen) ? (
          <View style={{ flex: 1, gap: 8, minHeight: 320 }}>
            <BotRuntimeBar bot={bot} providers={providers} theme={theme} />

            <View
              style={{
                flex: 1,
                minHeight: 280,
                backgroundColor: theme.colors.surface1,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: theme.colors.border,
                overflow: "hidden",
              }}
            >
              {bot.agentId ? (
                typeof AgentChat === "function" ? (
                  <AgentChat agentId={bot.agentId} hostId={host.id} />
                ) : (
                  <View style={{ padding: 20, gap: 12 }}>
                    <Text style={{ fontSize: 13, color: theme.colors.foregroundMuted }}>
                      {t("needsYou.chatFallback")}
                    </Text>
                    {navigation ? (
                      <ActionButton
                        label={t("common.openInTab")}
                        icon="ExternalLink"
                        variant="primary"
                        theme={theme}
                        onPress={() => navigation.openAgent({ agentId: bot.agentId!, serverId: host.id })}
                      />
                    ) : null}
                  </View>
                )
              ) : (
                <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 12 }}>
                  {ensureMutation.isPending ? (
                    <>
                      <ActivityIndicator color={theme.colors.accent} />
                      <Text style={{ fontSize: 13, color: theme.colors.foregroundMuted }}>
                        {t("botScreen.starting")}
                      </Text>
                    </>
                  ) : (
                    <ActionButton
                      label={t("botScreen.startSession")}
                      icon="Bot"
                      variant="primary"
                      theme={theme}
                      onPress={() => ensureMutation.mutate({ forceNew: false })}
                    />
                  )}
                </View>
              )}
            </View>
          </View>
        ) : null}

        {inspectorOpen ? (
          <BotBrainInspector
            bot={bot}
            docs={docs}
            artifacts={artifacts}
            daemonHosts={daemonHosts}
            theme={theme}
            layout={layout}
            openScreen={openScreen}
          />
        ) : null}
      </View>
    </View>
  );
}
