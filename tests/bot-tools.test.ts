import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppHostBridge } from "../server/app-bridge";
import { createBotTools } from "../server/bot-tools";
import { BotStore } from "../server/storage";

describe("bot-tools", () => {
  let tempDir: string;
  let store: BotStore;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "fleet-bot-tools-"));
    store = new BotStore({ baseDir: tempDir });
    await store.ensureInitialized();
    await store.createBot({
      id: "fleet-commander",
      name: "Fleet Commander",
    });
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  function makeMockContext() {
    const disposeSpy = vi.fn().mockResolvedValue(undefined);
    const remoteAgentCreate = vi.fn().mockResolvedValue({ id: "agent_remote_1" });
    const remoteWsCreate = vi.fn().mockResolvedValue({
      id: "ws_remote_1",
      agents: { create: remoteAgentCreate },
    });
    const remoteClient = {
      workspaces: { create: remoteWsCreate, ref: vi.fn(), list: vi.fn() },
      projects: { list: vi.fn().mockResolvedValue({ projects: [] }) },
      agents: { list: vi.fn().mockResolvedValue({ entries: [] }), ref: vi.fn() },
      providers: {
        snapshot: vi.fn().mockResolvedValue({
          entries: [{ provider: "claude", label: "Claude", status: "ready", enabled: true }],
        }),
      },
      dispose: disposeSpy,
    };

    const paseo = {
      hosts: {
        list: vi.fn().mockResolvedValue({
          self: { serverId: "srv_self", label: "Main" },
          hosts: [
            {
              registrationId: "reg_1",
              serverId: "srv_remote",
              label: "GPU Box",
              status: "online",
              targetDescription: "gpu-box.example:6767",
            },
          ],
        }),
        client: vi.fn().mockResolvedValue(remoteClient),
      },
      providers: {
        snapshot: vi.fn().mockResolvedValue({
          entries: [{ provider: "codex", label: "Codex", status: "ready", enabled: true }],
        }),
      },
    };

    const notifications = {
      send: vi.fn().mockResolvedValue({ status: "sent", notificationId: "notif_1" }),
    };

    return { paseo, notifications, disposeSpy, remoteWsCreate, remoteAgentCreate, remoteClient };
  }

  function makeToolCtx(paseo: unknown) {
    return {
      agent: {
        id: "bot_agent_1",
        workspaceId: "ws_1",
        parentAgentId: null,
        provider: "claude",
        cwd: tempDir,
        title: "Fleet Commander",
        background: false,
        metadata: {},
      },
      paseo: paseo as never,
      signal: new AbortController().signal,
    };
  }

  it("dispatches remote worker and always disposes remote host client", async () => {
    const ctx = makeMockContext();
    const bot = (await store.getBot("fleet-commander"))!;
    const tools = createBotTools({
      bot,
      store,
      notifications: ctx.notifications as never,
    });
    const dispatchTool = tools.find((t) => t.name === "fleet_dispatch_worker")!;

    const res = await dispatchTool.execute(
      {
        serverId: "srv_remote",
        projectPath: "/srv/repo",
        prompt: "Run tests",
        isolation: "worktree",
      },
      makeToolCtx(ctx.paseo),
    );

    expect(res.isError).toBe(false);
    expect(ctx.remoteWsCreate).toHaveBeenCalledTimes(1);
    expect(ctx.remoteAgentCreate).toHaveBeenCalledTimes(1);
    expect(ctx.disposeSpy).toHaveBeenCalledTimes(1);
  });

  it("blocks dispatch to servers outside allowedHosts guardrail", async () => {
    const ctx = makeMockContext();
    const bot = await store.updateBot("fleet-commander", {
      allowedHosts: ["srv_self"],
    });
    const tools = createBotTools({
      bot,
      store,
      notifications: ctx.notifications as never,
    });
    const dispatchTool = tools.find((t) => t.name === "fleet_dispatch_worker")!;

    const res = await dispatchTool.execute(
      {
        serverId: "srv_remote",
        projectPath: "/srv/repo",
        prompt: "Run tests",
        isolation: "worktree",
      },
      makeToolCtx(ctx.paseo),
    );

    expect(res.isError).toBe(true);
    expect(res.text).toContain("allowedHosts");
    expect(ctx.remoteWsCreate).not.toHaveBeenCalled();
  });

  it("omits disabled capability groups from generated tools", async () => {
    const ctx = makeMockContext();
    const bot = await store.updateBot("fleet-commander", {
      enabledToolGroups: {
        fleetRead: true,
        workerDispatch: false,
        memoryWrite: false,
        artifacts: false,
        notifications: false,
      },
    });
    const tools = createBotTools({
      bot,
      store,
      notifications: ctx.notifications as never,
    });
    const names = tools.map((t) => t.name);
    expect(names).toContain("fleet_list_hosts");
    expect(names).toContain("bot_read_context");
    expect(names).not.toContain("fleet_dispatch_worker");
    expect(names).not.toContain("bot_update_memory");
    expect(names).not.toContain("bot_notify_user");
  });

  it("disposes remote client even when dispatch fails", async () => {
    const ctx = makeMockContext();
    ctx.remoteWsCreate.mockRejectedValueOnce(new Error("boom"));

    const bot = (await store.getBot("fleet-commander"))!;
    const tools = createBotTools({
      bot,
      store,
      notifications: ctx.notifications as never,
    });
    const dispatchTool = tools.find((t) => t.name === "fleet_dispatch_worker")!;

    const res = await dispatchTool.execute(
      {
        serverId: "srv_remote",
        projectPath: "/srv/repo",
        prompt: "Run tests",
        isolation: "worktree",
      },
      makeToolCtx(ctx.paseo),
    );

    expect(res.isError).toBe(true);
    expect(ctx.disposeSpy).toHaveBeenCalledTimes(1);
  });

  it("updates memory, appends daily notes, registers artifacts, and sends notifications", async () => {
    const ctx = makeMockContext();
    const bot = (await store.getBot("fleet-commander"))!;
    const tools = createBotTools({
      bot,
      store,
      notifications: ctx.notifications as never,
    });

    const toolCtx = makeToolCtx(ctx.paseo);

    const memTool = tools.find((t) => t.name === "bot_update_memory")!;
    await memTool.execute({ mode: "append", content: "- Cluster B uses pnpm" }, toolCtx);

    const dailyTool = tools.find((t) => t.name === "bot_append_daily_note")!;
    await dailyTool.execute({ note: "Verified CI pipeline" }, toolCtx);

    const readTool = tools.find((t) => t.name === "bot_read_context")!;
    const readRes = await readTool.execute({}, toolCtx);
    expect(readRes.text).toContain("Cluster B uses pnpm");
    expect(readRes.text).toContain("Verified CI pipeline");

    const artTool = tools.find((t) => t.name === "fleet_register_artifact")!;
    await artTool.execute(
      { serverId: "srv_remote", filePath: "/tmp/out.pdf", label: "Summary PDF" },
      toolCtx,
    );
    expect(await store.listArtifacts("fleet-commander")).toHaveLength(1);

    const notifyTool = tools.find((t) => t.name === "bot_notify_user")!;
    const notifyRes = await notifyTool.execute(
      {
        title: "Blocked",
        body: "Need approval",
        targetServerId: "srv_remote",
        targetAgentId: "ag_1",
      },
      toolCtx,
    );
    expect(notifyRes.text).toContain("sent");
    expect(ctx.notifications.send).toHaveBeenCalledTimes(1);
  });

  it("routes fleet_list_hosts, fleet_list_projects, and fleet_dispatch_worker for app-bridged host 'gpu-node-1' when daemon host list is empty", async () => {
    const ctx = makeMockContext();
    // Simulate empty daemon host list (only self)
    ctx.paseo.hosts.list.mockResolvedValue({
      self: { serverId: "srv_self", label: "Main" },
      hosts: [],
    });

    const bridge = new AppHostBridge();
    const ac = new AbortController();
    bridge.registerHosts("app_1", [
      { serverId: "srv_gpu_1", label: "gpu-node-1", status: "online" },
    ]);
    bridge.attachSubscriber(
      "app_1",
      async (event) => {
        queueMicrotask(() => {
          if (event.action === "list_projects") {
            bridge.handleReply({
              requestId: event.requestId,
              ok: true,
              data: [
                {
                  projectId: "proj_gpu_1",
                  name: "vision-service",
                  rootPath: "/srv/vision-service",
                  kind: "git",
                },
              ],
            });
          } else if (event.action === "dispatch_worker") {
            bridge.handleReply({
              requestId: event.requestId,
              ok: true,
              data: {
                serverId: "srv_gpu_1",
                rootPath: "/srv/vision-service",
                ok: true,
                workspaceId: "ws_gpu_1",
                agentId: "agent_gpu_1",
              },
            });
          }
        });
      },
      ac.signal,
    );

    const bot = (await store.getBot("fleet-commander"))!;
    const tools = createBotTools({
      bot,
      store,
      notifications: ctx.notifications as never,
      bridge,
    });
    const toolCtx = makeToolCtx(ctx.paseo);

    const listHostsTool = tools.find((t) => t.name === "fleet_list_hosts")!;
    const hostsRes = await listHostsTool.execute({}, toolCtx);
    expect(hostsRes.text).toContain("srv_gpu_1");
    expect(hostsRes.text).toContain("app_bridge");

    const listProjTool = tools.find((t) => t.name === "fleet_list_projects")!;
    const projRes = await listProjTool.execute({ serverId: "gpu-node-1" }, toolCtx);
    expect(projRes.isError).toBeFalsy();
    expect(projRes.text).toContain("vision-service");

    const dispatchTool = tools.find((t) => t.name === "fleet_dispatch_worker")!;
    const dispatchRes = await dispatchTool.execute(
      {
        serverId: "gpu-node-1",
        projectPath: "/srv/vision-service",
        prompt: "Check logs",
        isolation: "worktree",
      },
      toolCtx,
    );
    expect(dispatchRes.isError).toBe(false);
    expect(dispatchRes.text).toContain("agent_gpu_1");

    bridge.dispose();
  });
});
