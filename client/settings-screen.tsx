import { type PluginSurfaceProps, useRpc, useSettings, useTranslation } from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ActivityIndicator, Text, View } from "react-native";
import { botsListRpc, fleetNotifyTestRpc } from "../shared/rpcs";
import { fleetBotSettings } from "../shared/schemas";
import { messages } from "./i18n";

export function FleetSettingsScreen({ theme }: PluginSurfaceProps) {
  const { t } = useTranslation(messages);
  const toast = useToast();
  const settings = useSettings(fleetBotSettings);
  const listBots = useRpc(botsListRpc);
  const testNotify = useRpc(fleetNotifyTestRpc);

  const botsQuery = useQuery({
    queryKey: ["fleetBot", "bots"],
    queryFn: () => listBots({}),
  });

  const testNotifyMutation = useMutation({
    mutationFn: () =>
      testNotify({
        title: t("nav.fleetSettings"),
        body: "Bot Hub notifications are active.",
      }),
    onSuccess: (res) => {
      toast.show(t("settings.testNotificationSent", { status: res.status }), { variant: "info" });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  if (settings.status === "loading") {
    return (
      <View style={{ padding: 24, alignItems: "center", gap: 8 }}>
        <ActivityIndicator color={theme.colors.accent} />
        <Text style={{ fontSize: 13, color: theme.colors.foregroundMuted }}>{t("common.loading")}</Text>
      </View>
    );
  }

  if (settings.status !== "ready") {
    return (
      <View style={{ padding: 24, gap: 10 }}>
        <Text style={{ fontSize: 13, color: theme.colors.statusDanger }}>{settings.error}</Text>
      </View>
    );
  }

  const values = settings.values;
  const revision = settings.revision;

  const providerOptions = [
    { label: t("settings.autoProvider"), value: "" },
    ...(botsQuery.data?.providers ?? []).map((p) => ({
      label: p.available ? p.label : `${p.label} (${t("common.offline")})`,
      value: p.id,
    })),
  ];

  const pollOptions = [
    { label: "10s", value: "10" },
    { label: "15s", value: "15" },
    { label: "30s", value: "30" },
    { label: "60s", value: "60" },
  ];

  return (
    <View style={{ gap: 20 }}>
      <SettingsSection title={t("settings.generalSection")}>
        <SettingsCard>
          <SettingsSelect
            label={t("settings.defaultProvider")}
            hint={t("settings.defaultProviderHint")}
            value={values.defaultProvider}
            options={providerOptions}
            onValueChange={(next) => {
              void settings.save({ ...values, defaultProvider: next }, revision);
            }}
          />
          <SettingsInput
            label={t("settings.filePluginId")}
            hint={t("settings.filePluginIdHint")}
            initialValue={values.filePluginId}
            onChangeText={(text) => {
              void settings.save({ ...values, filePluginId: text.trim() || "server-files" }, revision);
            }}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t("settings.notificationsSection")}>
        <SettingsCard>
          <SettingsSwitch
            label={t("settings.notificationsEnabled")}
            hint={t("settings.notificationsEnabledHint")}
            value={values.notificationsEnabled}
            onValueChange={(next) => {
              void settings.save({ ...values, notificationsEnabled: next }, revision);
            }}
          />
          <SettingsSwitch
            label={t("settings.notifyOnNeedsInput")}
            value={values.notifyOnNeedsInput}
            disabled={!values.notificationsEnabled}
            onValueChange={(next) => {
              void settings.save({ ...values, notifyOnNeedsInput: next }, revision);
            }}
          />
          <SettingsSwitch
            label={t("settings.notifyOnFailed")}
            value={values.notifyOnFailed}
            disabled={!values.notificationsEnabled}
            onValueChange={(next) => {
              void settings.save({ ...values, notifyOnFailed: next }, revision);
            }}
          />
          <SettingsSelect
            label={t("settings.pollInterval")}
            value={String(values.pollIntervalSec)}
            options={pollOptions}
            disabled={!values.notificationsEnabled}
            onValueChange={(next) => {
              const num = Number(next) || 15;
              void settings.save({ ...values, pollIntervalSec: num }, revision);
            }}
          />
          <SettingsAction
            label={t("settings.testNotification")}
            actionLabel={t("settings.testNotificationAction")}
            disabled={testNotifyMutation.isPending}
            onPress={() => testNotifyMutation.mutate()}
          />
        </SettingsCard>
      </SettingsSection>
    </View>
  );
}
