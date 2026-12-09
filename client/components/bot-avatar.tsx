import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, View } from "react-native";
import {
  BOT_AVATAR_PRESETS,
  getBotAvatarSvg,
  resolveBotAvatar,
} from "../../shared/avatars";

export function BotAvatar({
  avatar,
  botId,
  size = 32,
  theme,
}: {
  avatar?: string;
  botId?: string;
  size?: number;
  theme: PluginTheme;
}) {
  const preset = resolveBotAvatar(avatar, botId);
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        backgroundColor: theme.colors.surface2,
        borderWidth: 1,
        borderColor: preset.accent,
      }}
    >
      <Icon icon={{ svg: getBotAvatarSvg(avatar, botId) }} size={size - 2} color={preset.accent} />
    </View>
  );
}

export function AvatarPicker({
  value,
  onChange,
  locale,
  theme,
}: {
  value: string;
  onChange: (avatarId: string) => void;
  locale: string;
  theme: PluginTheme;
}) {
  const isZh = locale.toLowerCase().startsWith("zh");
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, paddingVertical: 2 }}>
      {BOT_AVATAR_PRESETS.map((preset) => {
        const selected = value === preset.id;
        return (
          <Pressable
            key={preset.id}
            accessibilityRole="button"
            accessibilityLabel={isZh ? preset.nameZh : preset.nameEn}
            onPress={() => onChange(preset.id)}
            style={{
              padding: 3,
              borderRadius: 999,
              backgroundColor: selected ? theme.colors.surface2 : "transparent",
              borderWidth: 2,
              borderColor: selected ? theme.colors.accent : "transparent",
            }}
          >
            <BotAvatar avatar={preset.id} size={36} theme={theme} />
          </Pressable>
        );
      })}
    </View>
  );
}
