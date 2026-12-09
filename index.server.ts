import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  botApplyRuntimeRpc,
  botCreateRpc,
  botDeleteRpc,
  botEnsureSessionRpc,
  botGetRpc,
  botPreviewPromptRpc,
  botReloadSessionRpc,
  botRunHeartbeatRpc,
  botSaveDocsRpc,
  botsListRpc,
  botUpdateRpc,
  bridgeRegisterHostsRpc,
  bridgeReplyRpc,
  daemonHostAddRpc,
  daemonHostRemoveRpc,
  daemonHostsListRpc,
  fleetBatchDispatchRpc,
  fleetMetaGetRpc,
  fleetMetaSaveRpc,
  fleetNotifyTestRpc,
  providerControlsRpc,
  scheduleCreateRpc,
  scheduleDeleteRpc,
  scheduleRunNowRpc,
  schedulesListRpc,
  scheduleUpdateRpc,
} from "./shared/rpcs";
import { type BatchDispatchResult, fleetBotSettings, type FleetBotSettingsValues } from "./shared/schemas";
import { bridgeCommandsSub, fleetStateSub } from "./shared/subscriptions";
import { AppHostBridge } from "./server/app-bridge";
import { AttentionWatcher } from "./server/attention-watcher";
import { createBotTools } from "./server/bot-tools";
import {
  applyBotRuntimeConfig,
  dispatchWorkerOnClient,
  ensureBotSession,
  getAvailableProviders,
  getProviderControls,
  getSelfHostInfo,
  listAllKnownHosts,
  reloadBotSession,
  withHostClient,
} from "./server/host-pool";
import { composeBotSystemPrompt } from "./server/prompt-composer";
import { FleetScheduler } from "./server/scheduler";
import { BotStore } from "./server/storage";

export default function contribute(server: PluginServerContext) {
  const store = new BotStore();
  void store.ensureInitialized().catch((error) => {
    console.error("[fleet-bot] failed to initialize bot store", error);
  });

  const bridge = new AppHostBridge();
  const unsubBridge = bridge.onHostsChange(() => {
    store.emit("hosts_changed");
  });

  const settings = server.registerSettings(fleetBotSettings);
  let latestSettings: FleetBotSettingsValues = fleetBotSettings.schema.parse({});
  const watcher = new AttentionWatcher(server.notifications, latestSettings);
  const scheduler = new FleetScheduler(store, server.notifications, {
    getDefaultProvider: () => latestSettings.defaultProvider,
  });
  scheduler.start();

  void settings
    .read()
    .then((state) => {
      if (state.status === "ready") {
        latestSettings = state.values;
        watcher.updateSettings(state.values);
      }
      watcher.start();
    })
    .catch((error) => {
      console.error("[fleet-bot] failed to read initial settings", error);
      watcher.start();
    });

  const unsubSettings = settings.subscribe((state) => {
    if (state.status === "ready") {
      latestSettings = state.values;
      watcher.updateSettings(state.values);
    }
  });

  server.handle(botsListRpc, async (_input, { paseo }) => {
    watcher.setPaseo(paseo);
    scheduler.setPaseo(paseo);
    const [bots, providers, self] = await Promise.all([
      store.listBots(),
      getAvailableProviders(paseo),
      getSelfHostInfo(paseo),
    ]);
    return {
      bots,
      providers,
      selfServerId: self.serverId,
      selfLabel: self.label,
      botsDir: store.baseDir,
    };
  });

  server.handle(botGetRpc, async ({ botId }) => {
    const bot = await store.getBot(botId);
    if (!bot) {
      throw new Error(`Bot "${botId}" not found`);
    }
    const [docs, artifacts] = await Promise.all([
      store.getBotDocs(botId),
      store.listArtifacts(botId),
    ]);
    return { bot, docs, artifacts };
  });

  server.handle(botCreateRpc, async (input) => {
    const bot = await store.createBot(input);
    return { bot };
  });

  server.handle(botUpdateRpc, async ({ botId, ...patch }) => {
    const bot = await store.updateBot(botId, patch);
    return { bot };
  });

  server.handle(botDeleteRpc, async ({ botId }) => {
    const deleted = await store.deleteBot(botId);
    return { deleted };
  });

  server.handle(botSaveDocsRpc, async ({ botId, ...updates }) => {
    const docs = await store.saveDocs(botId, updates);
    return { docs };
  });

  server.handle(botEnsureSessionRpc, async ({ botId, forceNew, providerOverride }, { paseo }) => {
    watcher.setPaseo(paseo);
    scheduler.setPaseo(paseo);
    return ensureBotSession(paseo, store, botId, {
      forceNew,
      providerOverride,
      defaultProviderSetting: latestSettings.defaultProvider,
    });
  });

  server.handle(providerControlsRpc, async (input, { paseo }) => {
    return getProviderControls(paseo, { ...input, cwd: store.baseDir });
  });

  server.handle(botApplyRuntimeRpc, async (input, { paseo }) => {
    watcher.setPaseo(paseo);
    scheduler.setPaseo(paseo);
    return applyBotRuntimeConfig(paseo, store, {
      ...input,
      defaultProviderSetting: latestSettings.defaultProvider,
    });
  });

  server.handle(botReloadSessionRpc, async ({ botId }, { paseo }) => {
    watcher.setPaseo(paseo);
    scheduler.setPaseo(paseo);
    return reloadBotSession(paseo, store, botId);
  });

  server.handle(botPreviewPromptRpc, async ({ botId }, { paseo }) => {
    watcher.setPaseo(paseo);
    scheduler.setPaseo(paseo);
    const bot = await store.getBot(botId);
    if (!bot) {
      throw new Error(`Bot "${botId}" not found`);
    }
    const [docs, directory, metaMap, activeSchedules] = await Promise.all([
      store.getBotDocs(botId),
      listAllKnownHosts(paseo, bridge).catch(() => ({
        selfServerId: "self",
        selfLabel: "Local",
        hosts: [],
      })),
      store.getProjectMetaMap(),
      store.listSchedules({ botId, status: "active" }),
    ]);
    const assignedProjects = Object.values(metaMap).filter((m) =>
      m.assignedBotIds?.includes(botId),
    );
    const composed = composeBotSystemPrompt({
      bot,
      docs,
      daemonHosts: directory.hosts,
      assignedProjects,
      activeSchedules,
    });
    const tools = createBotTools({
      bot,
      store,
      notifications: server.notifications,
      bridge,
    });
    return {
      composedPrompt: composed.prompt,
      charCount: composed.prompt.length,
      memoryChars: composed.memoryChars,
      memoryTruncated: composed.memoryTruncated,
      activeTools: tools.map((t) => t.name),
    };
  });

  server.handle(botRunHeartbeatRpc, async ({ botId, customPrompt }, { paseo }) => {
    watcher.setPaseo(paseo);
    scheduler.setPaseo(paseo);
    const docs = await store.getBotDocs(botId);
    const ensured = await ensureBotSession(paseo, store, botId, {
      forceNew: false,
      defaultProviderSetting: latestSettings.defaultProvider,
    });
    const sentPrompt =
      customPrompt?.trim() ||
      `Run your Heartbeat patrol now using HEARTBEAT.md:\n\n${docs.heartbeat}`;
    const handle = paseo.agents.ref(ensured.agentId);
    try {
      await handle.send(sentPrompt, { activeTurnBehavior: "queue" });
    } catch {
      await handle.send(sentPrompt);
    }
    return {
      ok: true,
      agentId: ensured.agentId,
      sentPrompt,
    };
  });

  server.handle(daemonHostsListRpc, async (_input, { paseo }) => {
    return listAllKnownHosts(paseo, bridge);
  });

  server.handle(daemonHostAddRpc, async ({ connection, label }, { paseo }) => {
    const summary = await paseo.hosts.add({
      connection,
      ...(label ? { label } : {}),
    });
    store.emit("hosts_changed");
    return {
      registrationId: summary.registrationId,
      serverId: summary.serverId,
      label: summary.label,
    };
  });

  server.handle(daemonHostRemoveRpc, async ({ registrationId }, { paseo }) => {
    await paseo.hosts.remove(registrationId);
    store.emit("hosts_changed");
    return { removed: true };
  });

  server.handle(fleetMetaGetRpc, async () => {
    const [projectMeta, artifacts] = await Promise.all([
      store.getProjectMetaMap(),
      store.listArtifacts(),
    ]);
    return { projectMeta, artifacts };
  });

  server.handle(fleetMetaSaveRpc, async ({ meta }) => {
    const projectMeta = await store.saveProjectMeta(meta);
    return { projectMeta };
  });

  server.handle(fleetBatchDispatchRpc, async (input, { paseo }) => {
    const known = await listAllKnownHosts(paseo, bridge).catch(() => ({ hosts: [] }));
    const results = await Promise.all(
      input.targets.map(async (target) => {
        try {
          const matched = known.hosts.find((h) => h.serverId === target.serverId);
          if (matched?.channel === "app_bridge") {
            return await bridge.execute<BatchDispatchResult>(target.serverId, "dispatch_worker", {
              projectId: target.projectId,
              rootPath: target.rootPath,
              workspaceId: target.workspaceId,
              title: target.title,
              isolation: input.isolation,
              branchName: input.branchName,
              baseBranch: input.baseBranch,
              provider: input.provider ?? target.provider,
              prompt: input.prompt,
              botId: input.botId,
            });
          }

          return await withHostClient(paseo, target.serverId, (client) =>
            dispatchWorkerOnClient(client, target, {
              prompt: input.prompt,
              isolation: input.isolation,
              branchName: input.branchName,
              baseBranch: input.baseBranch,
              provider: input.provider,
              botId: input.botId,
            }),
          );
        } catch (error) {
          return {
            serverId: target.serverId,
            rootPath: target.rootPath,
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          };
        }
      }),
    );
    return { results };
  });

  server.handle(fleetNotifyTestRpc, async ({ title, body }) => {
    const res = await server.notifications.send({
      title,
      body,
      open: { type: "screen", screenId: "fleet", params: { tab: "needs-you" } },
      data: { kind: "test" },
    });
    return { status: res.status };
  });

  server.handle(bridgeRegisterHostsRpc, ({ clientId, hosts }) => {
    const bridgedCount = bridge.registerHosts(clientId, hosts);
    return { ok: true, bridgedCount };
  });

  server.handle(bridgeReplyRpc, (input) => {
    const accepted = bridge.handleReply(input);
    return { accepted };
  });

  server.handle(schedulesListRpc, async ({ botId }, { paseo }) => {
    watcher.setPaseo(paseo);
    scheduler.setPaseo(paseo);
    const schedules = await store.listSchedules({ botId });
    return { schedules };
  });

  server.handle(scheduleCreateRpc, async (input, { paseo }) => {
    watcher.setPaseo(paseo);
    scheduler.setPaseo(paseo);
    const schedule = await store.createSchedule(input);
    return { schedule };
  });

  server.handle(scheduleUpdateRpc, async ({ scheduleId, ...patch }, { paseo }) => {
    watcher.setPaseo(paseo);
    scheduler.setPaseo(paseo);
    const schedule = await store.updateSchedule(scheduleId, patch);
    return { schedule };
  });

  server.handle(scheduleDeleteRpc, async ({ scheduleId }, { paseo }) => {
    watcher.setPaseo(paseo);
    scheduler.setPaseo(paseo);
    const deleted = await store.deleteSchedule(scheduleId);
    return { deleted };
  });

  server.handle(scheduleRunNowRpc, async ({ scheduleId }, { paseo }) => {
    watcher.setPaseo(paseo);
    scheduler.setPaseo(paseo);
    const res = await scheduler.runNow(scheduleId, paseo);
    return {
      ok: res.ok,
      agentId: res.agentId,
      error: res.error ?? null,
    };
  });

  server.handle(bridgeCommandsSub, ({ clientId }, { push, signal }) => {
    bridge.attachSubscriber(clientId, push, signal);
  });

  server.handle(fleetStateSub, (_input, { paseo, push, signal }) => {
    watcher.setPaseo(paseo);
    scheduler.setPaseo(paseo);
    const unsub = store.onChange(({ kind, botId }) => {
      if (signal.aborted) return;
      void push({
        kind,
        ...(botId ? { botId } : {}),
        timestamp: new Date().toISOString(),
      }).catch(() => {});
    });
    signal.addEventListener("abort", () => unsub(), { once: true });
  });

  const unhookOpen = server.addHook("agent.open.before", async ({ request }, { paseo }) => {
    watcher.setPaseo(paseo);
    scheduler.setPaseo(paseo);
    if (request.purpose === "history") return;
    const botId = request.labels["fleet-bot/id"];
    if (!botId) return;

    const bot = await store.getBot(botId);
    if (!bot) return;

    const [docs, directory, metaMap, activeSchedules] = await Promise.all([
      store.getBotDocs(botId),
      listAllKnownHosts(paseo, bridge).catch(() => ({
        selfServerId: "self",
        selfLabel: "Local",
        hosts: [],
      })),
      store.getProjectMetaMap(),
      store.listSchedules({ botId, status: "active" }),
    ]);

    const assignedProjects = Object.values(metaMap).filter((m) =>
      m.assignedBotIds?.includes(botId),
    );

    const composed = composeBotSystemPrompt({
      bot,
      docs,
      daemonHosts: directory.hosts,
      assignedProjects,
      activeSchedules,
    });

    const tools = createBotTools({
      bot,
      store,
      notifications: server.notifications,
      bridge,
    });

    return {
      ...request,
      appendSystemPrompt: [...(request.appendSystemPrompt ?? []), composed.prompt],
      tools: [...request.tools, ...tools],
    };
  });

  const unhookPerm = server.addHook("agent.permission.before", async ({ agent, request }, { paseo }) => {
    watcher.setPaseo(paseo);
    if (agent.background || agent.parentAgentId) return;
    const self = await getSelfHostInfo(paseo).catch(() => ({ serverId: "self", label: "Local" }));
    await watcher.notifyPermission({
      serverId: self.serverId,
      agentId: agent.id,
      agentTitle: agent.title,
      requestId: request.id,
    });
  });

  const unhookTurnAfter = server.addHook("agent.turn.after", async ({ agent, outcome }, { paseo }) => {
    watcher.setPaseo(paseo);
    if (agent.background || agent.parentAgentId || outcome.kind !== "failed") return;
    const self = await getSelfHostInfo(paseo).catch(() => ({ serverId: "self", label: "Local" }));
    await watcher.notifyTurnFailed({
      serverId: self.serverId,
      agentId: agent.id,
      agentTitle: agent.title,
      message: outcome.error.message,
    });
  });

  return () => {
    watcher.stop();
    scheduler.stop();
    bridge.dispose();
    unsubBridge();
    unsubSettings();
    unhookOpen();
    unhookPerm();
    unhookTurnAfter();
  };
}
