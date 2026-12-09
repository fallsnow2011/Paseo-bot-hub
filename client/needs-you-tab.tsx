import { type PluginScreenProps, useTranslation } from "@getpaseo/plugin/client";
import { AgentChat, Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { ActionButton, Badge, EmptyState, HorizontalScroller, SectionCard } from "./components/ui-kit";
import { messages } from "./i18n";
import type { AttentionItem } from "./use-fleet-data";

export function NeedsYouTab({
  theme,
  layout,
  navigation,
  items,
  hasCoreProjects = false,
  hosts,
  onRefresh,
}: {
  theme: PluginScreenProps["theme"];
  layout: PluginScreenProps["layout"];
  navigation: PluginScreenProps["navigation"];
  items: AttentionItem[];
  hasCoreProjects?: boolean;
  hosts: ReadonlyArray<{ serverId: string; label: string }>;
  onRefresh: () => void;
}) {
  const { t } = useTranslation(messages);
  const [hostFilter, setHostFilter] = useState<string>("all");
  const [coreOnly, setCoreOnly] = useState<boolean>(true);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  const scopedItems = useMemo(() => {
    if (!hasCoreProjects || !coreOnly) return items;
    return items.filter((item) => item.isCoreProject);
  }, [items, hasCoreProjects, coreOnly]);

  const filtered = useMemo(() => {
    if (hostFilter === "all") return scopedItems;
    return scopedItems.filter((item) => item.serverId === hostFilter);
  }, [scopedItems, hostFilter]);

  const activeItem = useMemo(() => {
    if (selectedKey) {
      const found = filtered.find((item) => item.key === selectedKey);
      if (found) return found;
    }
    return filtered[0] ?? null;
  }, [filtered, selectedKey]);

  function openAgentTab(item: AttentionItem) {
    if (!navigation) return;
    if (navigation.supportsFocusHost) {
      navigation.openAgent({
        agentId: item.agent.id,
        serverId: item.serverId,
        focusHost: true,
      });
    } else {
      navigation.openAgent({
        agentId: item.agent.id,
        serverId: item.serverId,
      });
    }
  }

  function renderChatPreview(item: AttentionItem) {
    return (
      <View style={{ flex: 1, minHeight: 360, gap: 10 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <View style={{ flex: 1, minWidth: 160, gap: 2 }}>
            <Text style={{ fontSize: 15, fontWeight: "700", color: theme.colors.foreground }} numberOfLines={1}>
              {item.agent.title || item.agent.id}
            </Text>
            <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }} numberOfLines={1}>
              {item.hostLabel} · {item.agent.provider} · {item.agent.cwd}
            </Text>
          </View>
          {navigation ? (
            <ActionButton
              label={t("common.openInTab")}
              icon="ExternalLink"
              variant="primary"
              theme={theme}
              onPress={() => openAgentTab(item)}
            />
          ) : null}
        </View>

        <View
          style={{
            flex: 1,
            minHeight: 320,
            borderRadius: 10,
            overflow: "hidden",
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surface0,
          }}
        >
          {typeof AgentChat === "function" ? (
            <AgentChat
              agentId={item.agent.id}
              hostId={item.serverId}
              composer={{ controls: "none" }}
            />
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
                  onPress={() => openAgentTab(item)}
                />
              ) : null}
            </View>
          )}
        </View>
      </View>
    );
  }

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
            {t("needsYou.title")}
          </Text>
          <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }}>
            {t("needsYou.subtitle")}
          </Text>
        </View>
        <ActionButton label={t("common.refresh")} icon="RefreshCw" theme={theme} onPress={onRefresh} />
      </View>

      <HorizontalScroller theme={theme} contentGap={8}>
        {hasCoreProjects ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setCoreOnly((v) => !v)}
            style={{
              paddingHorizontal: 10,
              paddingVertical: 6,
              borderRadius: 999,
              backgroundColor: coreOnly ? theme.colors.accent : theme.colors.surface1,
              borderWidth: 1,
              borderColor: coreOnly ? theme.colors.accent : theme.colors.border,
            }}
          >
            <Text
              style={{
                fontSize: 12,
                fontWeight: "600",
                color: coreOnly ? theme.colors.accentForeground : theme.colors.foreground,
              }}
            >
              {coreOnly ? t("needsYou.coreOnly") : t("needsYou.allProjects")}
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={() => setHostFilter("all")}
          style={{
            paddingHorizontal: 10,
            paddingVertical: 6,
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
            {t("common.all")} ({scopedItems.length})
          </Text>
        </Pressable>
        {hosts.map((h) => {
          const active = hostFilter === h.serverId;
          const count = scopedItems.filter((i) => i.serverId === h.serverId).length;
          return (
            <Pressable
              key={h.serverId}
              accessibilityRole="button"
              onPress={() => setHostFilter(h.serverId)}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 6,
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
                {h.label} ({count})
              </Text>
            </Pressable>
          );
        })}
      </HorizontalScroller>

      {filtered.length === 0 ? (
        <EmptyState
          icon="Check"
          title={t("needsYou.emptyTitle")}
          body={t("needsYou.emptyBody")}
          theme={theme}
        />
      ) : layout.compact ? (
        <View style={{ gap: 10 }}>
          {filtered.map((item) => (
            <Pressable
              key={item.key}
              accessibilityRole="button"
              onPress={() => {
                setSelectedKey(item.key);
                setMobileOpen(true);
              }}
            >
              <SectionCard theme={theme} highlighted={activeItem?.key === item.key}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
                  <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                    <Badge label={item.hostLabel} tone="muted" theme={theme} />
                    {item.projectName ? (
                      <Badge label={item.projectName} tone={item.isCoreProject ? "accent" : "muted"} theme={theme} />
                    ) : null}
                  </View>
                  <Badge
                    label={
                      item.reasonLabel === "permission"
                        ? t("needsYou.permissionBadge", { count: item.pendingCount })
                        : item.reasonLabel === "error"
                          ? t("needsYou.errorBadge")
                          : t("needsYou.attentionBadge")
                    }
                    tone={item.isError ? "danger" : "warning"}
                    theme={theme}
                  />
                </View>
                <Text style={{ fontSize: 14, fontWeight: "700", color: theme.colors.foreground }} numberOfLines={1}>
                  {item.agent.title || item.agent.id}
                </Text>
                <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }} numberOfLines={1}>
                  {item.agent.provider} · {item.agent.cwd}
                </Text>
              </SectionCard>
            </Pressable>
          ))}

          {activeItem ? (
            <Modal
              title={activeItem.agent.title || activeItem.agent.id}
              open={mobileOpen}
              onOpenChange={setMobileOpen}
            >
              <Modal.Content scrollable={false} contentContainerStyle={{ padding: 14, gap: 10 }}>
                {renderChatPreview(activeItem)}
              </Modal.Content>
            </Modal>
          ) : null}
        </View>
      ) : (
        <View style={{ flex: 1, flexDirection: "row", gap: 14, minHeight: 420 }}>
          <ScrollView style={{ width: 320, maxWidth: 360, flexGrow: 0 }} contentContainerStyle={{ gap: 10 }}>
            {filtered.map((item) => {
              const selected = activeItem?.key === item.key;
              return (
                <Pressable
                  key={item.key}
                  accessibilityRole="button"
                  onPress={() => setSelectedKey(item.key)}
                >
                  <SectionCard theme={theme} highlighted={selected}>
                    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 6, flexWrap: "wrap" }}>
                      <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                        <Badge label={item.hostLabel} tone="muted" theme={theme} />
                        {item.projectName ? (
                          <Badge label={item.projectName} tone={item.isCoreProject ? "accent" : "muted"} theme={theme} />
                        ) : null}
                      </View>
                      <Badge
                        label={
                          item.reasonLabel === "permission"
                            ? t("needsYou.permissionBadge", { count: item.pendingCount })
                            : item.reasonLabel === "error"
                              ? t("needsYou.errorBadge")
                              : t("needsYou.attentionBadge")
                        }
                        tone={item.isError ? "danger" : "warning"}
                        theme={theme}
                      />
                    </View>
                    <Text
                      style={{ fontSize: 14, fontWeight: "700", color: theme.colors.foreground }}
                      numberOfLines={1}
                    >
                      {item.agent.title || item.agent.id}
                    </Text>
                    <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }} numberOfLines={1}>
                      {item.agent.provider} · {item.agent.cwd}
                    </Text>
                  </SectionCard>
                </Pressable>
              );
            })}
          </ScrollView>

          <View
            style={{
              flex: 1,
              backgroundColor: theme.colors.surface1,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: theme.colors.border,
              padding: 14,
            }}
          >
            {activeItem ? (
              renderChatPreview(activeItem)
            ) : (
              <Text style={{ fontSize: 13, color: theme.colors.foregroundMuted }}>
                {t("needsYou.selectHint")}
              </Text>
            )}
          </View>
        </View>
      )}
    </View>
  );
}
