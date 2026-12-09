import type { PluginClientContext } from "@getpaseo/plugin/client";
import { BotScreen } from "./client/bot-screen";
import { FleetScreen } from "./client/fleet-screen";
import { messages } from "./client/i18n";
import { FleetSettingsScreen } from "./client/settings-screen";
import { FleetSidebarItem } from "./client/sidebar";

export default function contribute(client: PluginClientContext) {
  const cleanups: Array<() => void> = [];

  cleanups.push(
    client.addScreen({
      id: "fleet",
      title: messages.message("nav.fleetControl"),
      Component: FleetScreen,
    }),
  );

  cleanups.push(
    client.addScreen({
      id: "bot",
      title: (params) => (params.botId ? `Bot: ${params.botId}` : "Bot"),
      Component: BotScreen,
    }),
  );

  cleanups.push(
    client.addSidebarHeaderItem({
      id: "fleet-bots",
      title: messages.message("nav.fleetControl"),
      Component: FleetSidebarItem,
    }),
  );

  cleanups.push(
    client.addSettingsScreen({
      id: "fleet-bot-settings",
      title: messages.message("nav.fleetSettings"),
      icon: "Radar",
      Component: FleetSettingsScreen,
    }),
  );

  cleanups.push(
    client.addCommandCenterItem({
      id: "open-fleet",
      title: messages.message("nav.openFleet"),
      icon: "Radar",
      context: "global",
      onSelect({ openScreen }) {
        openScreen({ screenId: "fleet" });
      },
    }),
  );

  cleanups.push(
    client.addCommandCenterItem({
      id: "open-needs-you",
      title: messages.message("nav.openNeedsYou"),
      icon: "Inbox",
      context: "global",
      onSelect({ openScreen }) {
        openScreen({ screenId: "fleet", params: { tab: "needs-you" } });
      },
    }),
  );

  cleanups.push(
    client.onNotificationOpen(({ event, navigation, openScreen }) => {
      const data = event.data;
      const agentId = typeof data?.agentId === "string" && data.agentId ? data.agentId : null;
      const serverId = typeof data?.serverId === "string" && data.serverId ? data.serverId : undefined;
      const botId = typeof data?.botId === "string" && data.botId ? data.botId : null;

      if (agentId) {
        navigation.openAgent({ agentId, serverId, focusHost: true });
        return;
      }

      if (botId) {
        openScreen({ screenId: "bot", params: { botId } });
        return;
      }

      openScreen({ screenId: "fleet", params: { tab: "needs-you" } });
    }),
  );

  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}
