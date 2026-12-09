import { type PluginSidebarItemProps, useTranslation } from "@getpaseo/plugin/client";
import { SidebarRow, SidebarSeparator } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import { getBotAvatarSvg } from "../shared/avatars";
import { messages } from "./i18n";
import { useAppHostBridge } from "./use-app-bridge";
import { useFleetData } from "./use-fleet-data";

export function FleetSidebarItem({
  theme,
  currentScreen,
  openScreen,
}: PluginSidebarItemProps) {
  useAppHostBridge();
  const { t } = useTranslation(messages);
  const { botsQuery, coreAttentionItems } = useFleetData();
  const bots = botsQuery.data?.bots ?? [];
  const openBotId = currentScreen?.screenId === "bot" ? currentScreen.params.botId : null;
  const attentionCount = coreAttentionItems.length;

  return (
    <>
      <SidebarSeparator />
      <SidebarRow
        id="fleet-control"
        icon="Radar"
        label={t("nav.fleetControl")}
        active={currentScreen?.screenId === "fleet"}
        onPress={() => openScreen({ screenId: "fleet" })}
        trailing={
          attentionCount > 0 ? (
            <View
              style={{
                paddingHorizontal: 6,
                paddingVertical: 1,
                borderRadius: 999,
                backgroundColor: theme.colors.statusWarning,
              }}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: "700",
                  color: theme.colors.accentForeground,
                }}
              >
                {String(attentionCount)}
              </Text>
            </View>
          ) : undefined
        }
      />
      {bots.map((bot) => (
        <SidebarRow
          key={bot.id}
          id={`bot-${bot.id}`}
          icon={{ svg: getBotAvatarSvg(bot.avatar, bot.id) }}
          label={bot.name}
          active={openBotId === bot.id}
          onPress={() => openScreen({ screenId: "bot", params: { botId: bot.id } })}
        />
      ))}
    </>
  );
}
