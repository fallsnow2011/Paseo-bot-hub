import type { PluginTheme } from "@getpaseo/plugin";
import { usePaseo, useRpc, useTranslation } from "@getpaseo/plugin/client";
import { Icon, Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { botApplyRuntimeRpc, botEnsureSessionRpc, providerControlsRpc } from "../../shared/rpcs";
import type { BotProfile, ProviderControl, ProviderOption } from "../../shared/schemas";
import { messages } from "../i18n";

type PickerKind = "provider" | "model" | "thinking" | "mode" | { controlKey: string } | null;

function PillButton({
  icon,
  label,
  value,
  active = false,
  disabled = false,
  onPress,
  theme,
}: {
  icon: string;
  label?: string;
  value: string;
  active?: boolean;
  disabled?: boolean;
  onPress: () => void;
  theme: PluginTheme;
}) {
  const fg = active ? theme.colors.accentForeground : theme.colors.foreground;
  const muted = active ? theme.colors.accentForeground : theme.colors.foregroundMuted;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 999,
        backgroundColor: active ? theme.colors.accent : theme.colors.surface2,
        borderWidth: 1,
        borderColor: active ? theme.colors.accent : theme.colors.border,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Icon name={icon} size={13} color={fg} />
      {label ? (
        <Text style={{ fontSize: 11, color: muted }} numberOfLines={1}>
          {label}:
        </Text>
      ) : null}
      <Text style={{ fontSize: 12, fontWeight: "600", color: fg }} numberOfLines={1}>
        {value}
      </Text>
      <Icon name="ChevronDown" size={12} color={muted} />
    </Pressable>
  );
}

export function BotRuntimeBar({
  bot,
  providers,
  theme,
}: {
  bot: BotProfile;
  providers: ProviderOption[];
  theme: PluginTheme;
}) {
  const { t } = useTranslation(messages);
  const toast = useToast();
  const paseo = usePaseo();
  const queryClient = useQueryClient();

  const fetchControls = useRpc(providerControlsRpc);
  const applyRuntime = useRpc(botApplyRuntimeRpc);
  const ensureSession = useRpc(botEnsureSessionRpc);

  const [picker, setPicker] = useState<PickerKind>(null);

  const activeProvider = useMemo(
    () => providers.find((p) => p.id === bot.provider) ?? providers.find((p) => p.available) ?? providers[0],
    [providers, bot.provider],
  );

  const models = activeProvider?.models ?? [];
  const activeModel = useMemo(
    () =>
      models.find((m) => m.id === bot.model) ??
      models.find((m) => m.isDefault) ??
      models[0],
    [models, bot.model],
  );

  const thinkingOptions = activeModel?.thinkingOptions ?? [];
  const modes = activeProvider?.modes ?? [];

  const effectiveProviderId = bot.provider || activeProvider?.id || "";

  const controlsQuery = useQuery({
    queryKey: [
      "fleetBot",
      "providerControls",
      effectiveProviderId,
      bot.model ?? "",
      bot.modeId ?? "",
      bot.thinkingOptionId ?? "",
      JSON.stringify(bot.providerOptions ?? {}),
    ],
    queryFn: () =>
      fetchControls({
        provider: effectiveProviderId,
        model: bot.model || undefined,
        modeId: bot.modeId || undefined,
        thinkingOptionId: bot.thinkingOptionId || undefined,
        providerOptions: bot.providerOptions ?? {},
      }),
    enabled: Boolean(effectiveProviderId),
  });

  const applyMutation = useMutation({
    mutationFn: (patch: {
      provider?: string;
      model?: string | null;
      modeId?: string | null;
      thinkingOptionId?: string | null;
      providerOptions?: Record<string, unknown>;
    }) =>
      applyRuntime({
        botId: bot.id,
        ...patch,
        applyToSession: true,
      }),
    onSuccess: async (res) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["fleetBot", "bot", bot.id] }),
        queryClient.invalidateQueries({ queryKey: ["fleetBot", "bots"] }),
      ]);
      if (res.appliedLive) {
        toast.show(t("runtimeBar.appliedLive"), { variant: "success" });
      } else if (res.sessionRecreated) {
        toast.show(t("runtimeBar.sessionSwitched"), { variant: "success" });
      }
      setPicker(null);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const quickPromptMutation = useMutation({
    mutationFn: async (input: { label: string; prompt: string }) => {
      let agentId = bot.agentId;
      if (!agentId) {
        const ensured = await ensureSession({ botId: bot.id, forceNew: false });
        agentId = ensured.agentId;
      }
      const handle = paseo.agents.ref(agentId);
      try {
        await handle.send(input.prompt, { activeTurnBehavior: "queue" });
      } catch {
        await handle.send(input.prompt);
      }
      return input;
    },
    onSuccess: (input) => {
      toast.show(t("runtimeBar.quickSent", { label: input.label }), { variant: "info" });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : String(err));
    },
  });

  const controls = controlsQuery.data?.controls ?? [];
  const resolvedOptions = controlsQuery.data?.options ?? bot.providerOptions ?? {};

  const currentProviderLabel =
    activeProvider?.label || bot.provider || t("runtimeBar.auto");
  const currentModelLabel =
    activeModel?.label || bot.model || t("runtimeBar.defaultChoice");
  const currentThinkingLabel =
    thinkingOptions.find((o) => o.id === bot.thinkingOptionId)?.label ||
    thinkingOptions.find((o) => o.id === activeModel?.defaultThinkingOptionId || o.isDefault)?.label ||
    bot.thinkingOptionId ||
    t("runtimeBar.defaultChoice");
  const currentModeLabel =
    modes.find((m) => m.id === bot.modeId)?.label ||
    modes.find((m) => m.id === activeProvider?.defaultModeId)?.label ||
    bot.modeId ||
    t("runtimeBar.defaultChoice");

  const activeControlForPicker: ProviderControl | null =
    picker && typeof picker === "object" && "controlKey" in picker
      ? controls.find((c) => c.key === picker.controlKey) ?? null
      : null;

  return (
    <View
      style={{
        backgroundColor: theme.colors.surface1,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: theme.colors.border,
        paddingHorizontal: 10,
        paddingVertical: 8,
        gap: 6,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 6,
          alignItems: "center",
        }}
      >
        <PillButton
          icon="Cpu"
          label={t("runtimeBar.providerLabel")}
          value={applyMutation.isPending ? t("runtimeBar.switching") : currentProviderLabel}
          active={Boolean(bot.provider)}
          disabled={applyMutation.isPending}
          theme={theme}
          onPress={() => setPicker("provider")}
        />

        <PillButton
          icon="Sparkles"
          label={t("runtimeBar.modelLabel")}
          value={currentModelLabel}
          active={Boolean(bot.model)}
          disabled={applyMutation.isPending}
          theme={theme}
          onPress={() => setPicker("model")}
        />

        {thinkingOptions.length > 0 ? (
          <PillButton
            icon="Gauge"
            label={t("runtimeBar.thinkingLabel")}
            value={currentThinkingLabel}
            active={Boolean(bot.thinkingOptionId)}
            disabled={applyMutation.isPending}
            theme={theme}
            onPress={() => setPicker("thinking")}
          />
        ) : null}

        {modes.length > 0 ? (
          <PillButton
            icon="Shield"
            label={t("runtimeBar.modeLabel")}
            value={currentModeLabel}
            active={Boolean(bot.modeId)}
            disabled={applyMutation.isPending}
            theme={theme}
            onPress={() => setPicker("mode")}
          />
        ) : null}

        {controls.map((ctrl) => {
          const currentVal = resolvedOptions[ctrl.key] ?? bot.providerOptions?.[ctrl.key] ?? ctrl.defaultValue;
          if (ctrl.type === "toggle") {
            const on = Boolean(currentVal);
            return (
              <Pressable
                key={ctrl.key}
                accessibilityRole="switch"
                accessibilityState={{ checked: on }}
                disabled={applyMutation.isPending}
                onPress={() => {
                  const nextOpts = { ...(bot.providerOptions ?? {}), [ctrl.key]: !on };
                  applyMutation.mutate({ providerOptions: nextOpts });
                }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 999,
                  backgroundColor: on ? theme.colors.accent : theme.colors.surface2,
                  borderWidth: 1,
                  borderColor: on ? theme.colors.accent : theme.colors.border,
                }}
              >
                <Icon
                  name="Zap"
                  size={13}
                  color={on ? theme.colors.accentForeground : theme.colors.foregroundMuted}
                />
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: "600",
                    color: on ? theme.colors.accentForeground : theme.colors.foreground,
                  }}
                >
                  {ctrl.label}: {on ? "ON" : "OFF"}
                </Text>
              </Pressable>
            );
          }

          const selectedChoice =
            ctrl.choices.find((c) => c.value === currentVal)?.label ??
            String(currentVal ?? t("runtimeBar.defaultChoice"));

          return (
            <PillButton
              key={ctrl.key}
              icon="SlidersHorizontal"
              label={ctrl.label}
              value={selectedChoice}
              active={currentVal !== undefined && currentVal !== ctrl.defaultValue}
              disabled={applyMutation.isPending}
              theme={theme}
              onPress={() => setPicker({ controlKey: ctrl.key })}
            />
          );
        })}
      </View>

      {(bot.quickPrompts?.length ?? 0) > 0 ? (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            gap: 6,
            alignItems: "center",
          }}
        >
          {bot.quickPrompts.map((qp) => (
            <Pressable
              key={qp.id}
              accessibilityRole="button"
              disabled={quickPromptMutation.isPending}
              onPress={() => quickPromptMutation.mutate({ label: qp.label, prompt: qp.prompt })}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                paddingHorizontal: 9,
                paddingVertical: 4,
                borderRadius: 6,
                backgroundColor: theme.colors.surface0,
                borderWidth: 1,
                borderColor: theme.colors.border,
              }}
            >
              <Icon name="Play" size={11} color={theme.colors.accent} />
              <Text style={{ fontSize: 11, fontWeight: "600", color: theme.colors.foreground }}>
                {qp.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      <Modal
        title={
          picker === "provider"
            ? t("runtimeBar.selectProvider")
            : picker === "model"
              ? t("runtimeBar.selectModel")
              : picker === "thinking"
                ? t("runtimeBar.selectThinking")
                : picker === "mode"
                  ? t("runtimeBar.selectMode")
                  : activeControlForPicker?.label ?? ""
        }
        open={picker !== null}
        onOpenChange={(open) => {
          if (!open) setPicker(null);
        }}
      >
        <Modal.Content>
          <View style={{ gap: 8 }}>
            {picker === "provider" ? (
              <>
                {providers.map((p) => {
                  const selected = bot.provider === p.id;
                  return (
                    <ChoiceRow
                      key={p.id}
                      title={p.label}
                      subtitle={p.available ? p.id : `${p.id} · ${t("common.offline")}`}
                      selected={selected}
                      theme={theme}
                      onPress={() =>
                        applyMutation.mutate({
                          provider: p.id,
                          model: null,
                          thinkingOptionId: null,
                          modeId: null,
                          providerOptions: {},
                        })
                      }
                    />
                  );
                })}
              </>
            ) : null}

            {picker === "model" ? (
              models.length === 0 ? (
                <Text style={{ fontSize: 13, color: theme.colors.foregroundMuted }}>
                  {t("runtimeBar.noModels")}
                </Text>
              ) : (
                <>
                  <ChoiceRow
                    title={t("runtimeBar.defaultChoice")}
                    subtitle={activeProvider?.label}
                    selected={!bot.model}
                    theme={theme}
                    onPress={() => applyMutation.mutate({ model: null, thinkingOptionId: null })}
                  />
                  {models.map((m) => (
                    <ChoiceRow
                      key={m.id}
                      title={m.label}
                      subtitle={
                        m.thinkingOptions.length > 0
                          ? `${m.id} · ${m.thinkingOptions.map((o) => o.label).join(" / ")}`
                          : m.id
                      }
                      selected={bot.model === m.id}
                      theme={theme}
                      onPress={() => applyMutation.mutate({ model: m.id, thinkingOptionId: null })}
                    />
                  ))}
                </>
              )
            ) : null}

            {picker === "thinking" ? (
              <>
                <ChoiceRow
                  title={t("runtimeBar.defaultChoice")}
                  selected={!bot.thinkingOptionId}
                  theme={theme}
                  onPress={() => applyMutation.mutate({ thinkingOptionId: null })}
                />
                {thinkingOptions.map((opt) => (
                  <ChoiceRow
                    key={opt.id}
                    title={opt.label}
                    subtitle={opt.description}
                    selected={bot.thinkingOptionId === opt.id}
                    theme={theme}
                    onPress={() => applyMutation.mutate({ thinkingOptionId: opt.id })}
                  />
                ))}
              </>
            ) : null}

            {picker === "mode" ? (
              <>
                <ChoiceRow
                  title={t("runtimeBar.defaultChoice")}
                  selected={!bot.modeId}
                  theme={theme}
                  onPress={() => applyMutation.mutate({ modeId: null })}
                />
                {modes.map((m) => (
                  <ChoiceRow
                    key={m.id}
                    title={m.label}
                    subtitle={m.description}
                    selected={bot.modeId === m.id}
                    theme={theme}
                    onPress={() => applyMutation.mutate({ modeId: m.id })}
                  />
                ))}
              </>
            ) : null}

            {activeControlForPicker && activeControlForPicker.type === "select" ? (
              <>
                {activeControlForPicker.choices.map((choice) => {
                  const currentVal =
                    resolvedOptions[activeControlForPicker.key] ??
                    bot.providerOptions?.[activeControlForPicker.key] ??
                    activeControlForPicker.defaultValue;
                  return (
                    <ChoiceRow
                      key={choice.value}
                      title={choice.label}
                      subtitle={choice.description}
                      selected={currentVal === choice.value}
                      theme={theme}
                      onPress={() => {
                        const nextOpts = {
                          ...(bot.providerOptions ?? {}),
                          [activeControlForPicker.key]: choice.value,
                        };
                        applyMutation.mutate({ providerOptions: nextOpts });
                      }}
                    />
                  );
                })}
              </>
            ) : null}
          </View>
        </Modal.Content>
      </Modal>
    </View>
  );
}

function ChoiceRow({
  title,
  subtitle,
  selected,
  onPress,
  theme,
}: {
  title: string;
  subtitle?: string;
  selected: boolean;
  onPress: () => void;
  theme: PluginTheme;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={{
        padding: 12,
        borderRadius: 10,
        backgroundColor: selected ? theme.colors.accent : theme.colors.surface0,
        borderWidth: 1,
        borderColor: selected ? theme.colors.accent : theme.colors.border,
        gap: 2,
      }}
    >
      <Text
        style={{
          fontSize: 13,
          fontWeight: "700",
          color: selected ? theme.colors.accentForeground : theme.colors.foreground,
        }}
      >
        {title}
      </Text>
      {subtitle ? (
        <Text
          style={{
            fontSize: 11,
            color: selected ? theme.colors.accentForeground : theme.colors.foregroundMuted,
          }}
          numberOfLines={2}
        >
          {subtitle}
        </Text>
      ) : null}
    </Pressable>
  );
}
