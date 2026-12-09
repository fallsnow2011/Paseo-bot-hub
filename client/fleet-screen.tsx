import { type PluginScreenProps, useTranslation } from "@getpaseo/plugin/client";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { BotsHostsTab } from "./bots-hosts-tab";
import { SegmentedTabs } from "./components/ui-kit";
import { FleetBoardTab } from "./fleet-board-tab";
import { messages } from "./i18n";
import { NeedsYouTab } from "./needs-you-tab";
import { SchedulesTab } from "./schedules-tab";
import { type FleetProjectRow, useFleetData } from "./use-fleet-data";

type FleetTabId = "needs-you" | "projects" | "schedules" | "bots-hosts";

function parseTab(raw?: string): FleetTabId {
  if (
    raw === "projects" ||
    raw === "schedules" ||
    raw === "bots-hosts" ||
    raw === "needs-you"
  ) {
    return raw;
  }
  return "needs-you";
}

export function FleetScreen({ theme, layout, params, openScreen, navigation }: PluginScreenProps) {
  const { t } = useTranslation(messages);
  const [activeTab, setActiveTab] = useState<FleetTabId>(() => parseTab(params.tab));
  const [schedulePrefillProject, setSchedulePrefillProject] = useState<FleetProjectRow | null>(null);

  useEffect(() => {
    if (params.tab) {
      setActiveTab(parseTab(params.tab));
    }
  }, [params.tab]);

  const {
    hosts,
    botsQuery,
    attentionItems,
    coreAttentionItems,
    hasCoreProjects,
    fleetProjects,
    schedules,
    hostOverview,
    hostErrors,
    dispatchToTargets,
    refetchAll,
  } = useFleetData();

  const bots = botsQuery.data?.bots ?? [];
  const providers = botsQuery.data?.providers ?? [];
  const activeScheduleCount = schedules.filter((s) => s.status === "active").length;

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: theme.colors.surface0,
        padding: layout.compact ? 12 : 20,
        gap: 14,
      }}
    >
      <SegmentedTabs<FleetTabId>
        theme={theme}
        activeId={activeTab}
        onChange={setActiveTab}
        items={[
          {
            id: "needs-you",
            label: t("tabs.needsYou"),
            icon: "Inbox",
            badge: coreAttentionItems.length > 0 ? coreAttentionItems.length : undefined,
          },
          {
            id: "projects",
            label: t("tabs.projects"),
            icon: "FolderGit2",
            badge: fleetProjects.length > 0 ? fleetProjects.length : undefined,
          },
          {
            id: "schedules",
            label: t("tabs.schedules"),
            icon: "Clock",
            badge: activeScheduleCount > 0 ? activeScheduleCount : undefined,
          },
          {
            id: "bots-hosts",
            label: t("tabs.botsHosts"),
            icon: "Bot",
            badge: bots.length,
          },
        ]}
      />

      {botsQuery.isError ? (
        <Text style={{ fontSize: 13, color: theme.colors.statusDanger }}>
          {botsQuery.error instanceof Error ? botsQuery.error.message : String(botsQuery.error)}
        </Text>
      ) : null}

      {activeTab === "needs-you" && !layout.compact ? (
        <View style={{ flex: 1 }}>
          <NeedsYouTab
            theme={theme}
            layout={layout}
            navigation={navigation}
            items={attentionItems}
            hasCoreProjects={hasCoreProjects}
            hosts={hosts}
            onRefresh={() => void refetchAll()}
          />
        </View>
      ) : (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 24 }}>
          {activeTab === "needs-you" ? (
            <NeedsYouTab
              theme={theme}
              layout={layout}
              navigation={navigation}
              items={attentionItems}
              hasCoreProjects={hasCoreProjects}
              hosts={hosts}
              onRefresh={() => void refetchAll()}
            />
          ) : activeTab === "projects" ? (
            <FleetBoardTab
              theme={theme}
              layout={layout}
              navigation={navigation}
              projects={fleetProjects}
              hosts={hosts}
              providers={providers}
              bots={bots}
              schedules={schedules}
              openScreen={openScreen}
              onScheduleProject={(row) => {
                setSchedulePrefillProject(row);
                setActiveTab("schedules");
              }}
              hostErrors={hostErrors}
              onDispatch={dispatchToTargets}
            />
          ) : activeTab === "schedules" ? (
            <SchedulesTab
              theme={theme}
              layout={layout}
              bots={bots}
              projects={fleetProjects}
              hostOverview={hostOverview}
              schedules={schedules}
              openScreen={openScreen}
              prefillProject={schedulePrefillProject}
              onClearPrefill={() => setSchedulePrefillProject(null)}
            />
          ) : (
            <BotsHostsTab
              theme={theme}
              layout={layout}
              openScreen={openScreen}
              bots={bots}
              providers={providers}
              hostOverview={hostOverview}
            />
          )}
        </ScrollView>
      )}
    </View>
  );
}
