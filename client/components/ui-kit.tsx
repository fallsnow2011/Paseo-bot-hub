import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useRef, useState } from "react";
import { type ScrollView as NativeScrollView, Pressable, Text, View } from "react-native";

export type BadgeTone = "muted" | "accent" | "success" | "warning" | "danger";

export function Badge({
  label,
  tone = "muted",
  theme,
}: {
  label: string;
  tone?: BadgeTone;
  theme: PluginTheme;
}) {
  const palette = getToneColors(tone, theme);
  return (
    <View
      style={{
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 999,
        backgroundColor: palette.bg,
        borderWidth: 1,
        borderColor: palette.border,
        alignSelf: "flex-start",
      }}
    >
      <Text style={{ fontSize: 11, fontWeight: "600", color: palette.fg }} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

function getToneColors(tone: BadgeTone, theme: PluginTheme) {
  switch (tone) {
    case "accent":
      return {
        bg: theme.colors.accent,
        fg: theme.colors.accentForeground,
        border: theme.colors.accent,
      };
    case "success":
      return {
        bg: theme.colors.surface2,
        fg: theme.colors.statusSuccess,
        border: theme.colors.statusSuccess,
      };
    case "warning":
      return {
        bg: theme.colors.surface2,
        fg: theme.colors.statusWarning,
        border: theme.colors.statusWarning,
      };
    case "danger":
      return {
        bg: theme.colors.surface2,
        fg: theme.colors.statusDanger,
        border: theme.colors.statusDanger,
      };
    case "muted":
    default:
      return {
        bg: theme.colors.surface2,
        fg: theme.colors.foregroundMuted,
        border: theme.colors.border,
      };
  }
}

export function ActionButton({
  label,
  icon,
  variant = "secondary",
  disabled = false,
  onPress,
  theme,
}: {
  label: string;
  icon?: string;
  variant?: "primary" | "secondary" | "danger";
  disabled?: boolean;
  onPress: () => void;
  theme: PluginTheme;
}) {
  const bg =
    variant === "primary"
      ? theme.colors.accent
      : variant === "danger"
        ? theme.colors.statusDanger
        : theme.colors.surface2;
  const fg =
    variant === "primary"
      ? theme.colors.accentForeground
      : variant === "danger"
        ? theme.colors.accentForeground
        : theme.colors.foreground;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 8,
        backgroundColor: bg,
        borderWidth: variant === "secondary" ? 1 : 0,
        borderColor: theme.colors.border,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {icon ? <Icon name={icon} size={15} color={fg} /> : null}
      <Text style={{ fontSize: 13, fontWeight: "600", color: fg }} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

export function SegmentedTabs<T extends string>({
  items,
  activeId,
  onChange,
  theme,
  wrap = false,
}: {
  items: ReadonlyArray<{ id: T; label: string; icon?: string; badge?: string | number }>;
  activeId: T;
  onChange: (id: T) => void;
  theme: PluginTheme;
  wrap?: boolean;
}) {
  const buttons = items.map((item) => {
    const active = item.id === activeId;
    const fg = active ? theme.colors.accentForeground : theme.colors.foreground;
    return (
      <Pressable
        key={item.id}
        accessibilityRole="tab"
        accessibilityState={{ selected: active }}
        onPress={() => onChange(item.id)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 5,
          paddingHorizontal: wrap ? 10 : 12,
          paddingVertical: wrap ? 6 : 8,
          borderRadius: 8,
          backgroundColor: active ? theme.colors.accent : theme.colors.surface1,
          borderWidth: 1,
          borderColor: active ? theme.colors.accent : theme.colors.border,
        }}
      >
        {item.icon ? <Icon name={item.icon} size={14} color={fg} /> : null}
        <Text style={{ fontSize: wrap ? 12 : 13, fontWeight: "600", color: fg }} numberOfLines={1}>
          {item.label}
        </Text>
        {item.badge !== undefined && item.badge !== "" && item.badge !== 0 ? (
          <View
            style={{
              paddingHorizontal: 6,
              paddingVertical: 1,
              borderRadius: 999,
              backgroundColor: active ? theme.colors.surface0 : theme.colors.surface2,
            }}
          >
            <Text
              style={{
                fontSize: 11,
                fontWeight: "700",
                color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
              }}
            >
              {String(item.badge)}
            </Text>
          </View>
        ) : null}
      </Pressable>
    );
  });

  if (wrap) {
    return (
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {buttons}
      </View>
    );
  }

  return (
    <HorizontalScroller theme={theme} contentGap={8}>
      {buttons}
    </HorizontalScroller>
  );
}

export function HorizontalScroller({
  children,
  theme,
  contentGap = 8,
  stepRatio = 0.72,
}: {
  children: ReactNode;
  theme: PluginTheme;
  contentGap?: number;
  stepRatio?: number;
}) {
  const scrollRef = useRef<NativeScrollView | null>(null);
  const [scrollX, setScrollX] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(0);
  const [contentWidth, setContentWidth] = useState(0);

  const hasOverflow = viewportWidth > 0 && contentWidth > viewportWidth + 4;
  const maxScroll = Math.max(0, contentWidth - viewportWidth);
  const canScrollLeft = hasOverflow && scrollX > 4;
  const canScrollRight = hasOverflow && scrollX + viewportWidth < contentWidth - 4;

  const scrollBy = (direction: -1 | 1) => {
    const step = Math.max(120, Math.round(viewportWidth * stepRatio));
    const nextX =
      direction < 0 ? Math.max(0, scrollX - step) : Math.min(maxScroll, scrollX + step);
    scrollRef.current?.scrollTo({ x: nextX, animated: true });
    setScrollX(nextX);
  };

  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
      {hasOverflow ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Scroll left"
          disabled={!canScrollLeft}
          onPress={() => scrollBy(-1)}
          style={{
            width: 28,
            height: 28,
            borderRadius: 7,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: theme.colors.surface1,
            borderWidth: 1,
            borderColor: theme.colors.border,
            opacity: canScrollLeft ? 1 : 0.35,
          }}
        >
          <Icon name="ChevronLeft" size={14} color={theme.colors.foreground} />
        </Pressable>
      ) : null}

      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flex: 1, minWidth: 0 }}
        contentContainerStyle={{ gap: contentGap, paddingVertical: 2, alignItems: "center" }}
        scrollEventThrottle={16}
        onLayout={(event) => {
          setViewportWidth(event.nativeEvent.layout.width);
        }}
        onContentSizeChange={(width) => {
          setContentWidth(width);
        }}
        onScroll={(event) => {
          setScrollX(Math.max(0, event.nativeEvent.contentOffset.x));
        }}
      >
        {children}
      </ScrollView>

      {hasOverflow ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Scroll right"
          disabled={!canScrollRight}
          onPress={() => scrollBy(1)}
          style={{
            width: 28,
            height: 28,
            borderRadius: 7,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: theme.colors.surface1,
            borderWidth: 1,
            borderColor: theme.colors.border,
            opacity: canScrollRight ? 1 : 0.35,
          }}
        >
          <Icon name="ChevronRight" size={14} color={theme.colors.foreground} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function SectionCard({
  children,
  theme,
  highlighted = false,
}: {
  children: ReactNode;
  theme: PluginTheme;
  highlighted?: boolean;
}) {
  return (
    <View
      style={{
        backgroundColor: theme.colors.surface1,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: highlighted ? theme.colors.accent : theme.colors.border,
        padding: 14,
        gap: 10,
      }}
    >
      {children}
    </View>
  );
}

export function EmptyState({
  icon,
  title,
  body,
  theme,
}: {
  icon: string;
  title: string;
  body: string;
  theme: PluginTheme;
}) {
  return (
    <View
      style={{
        alignItems: "center",
        justifyContent: "center",
        padding: 28,
        gap: 10,
        backgroundColor: theme.colors.surface1,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: theme.colors.border,
      }}
    >
      <Icon name={icon} size={28} color={theme.colors.foregroundMuted} />
      <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.foreground, textAlign: "center" }}>
        {title}
      </Text>
      <Text
        style={{
          fontSize: 13,
          color: theme.colors.foregroundMuted,
          textAlign: "center",
          maxWidth: 420,
        }}
      >
        {body}
      </Text>
    </View>
  );
}
