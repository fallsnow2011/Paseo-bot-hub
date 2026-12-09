import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBotTools } from "../server/bot-tools";
import { FleetScheduler } from "../server/scheduler";
import { BotStore } from "../server/storage";

describe("War Room assignment & FleetScheduler", () => {
  let tempDir: string;
  let store: BotStore;
  let activeScheduler: FleetScheduler | null = null;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "fleet-bot-sched-"));
    store = new BotStore({ baseDir: tempDir });
    await store.ensureInitialized();
    await store.createBot({
      id: "gpu-watcher",
      name: "GPU Watcher",
      provider: "claude",
    });
  });

  afterEach(async () => {
    activeScheduler?.stop();
    activeScheduler = null;
    await rm(tempDir, { recursive: true, force: true });
  });

  function makeSchedulerMockPaseo(options?: { sendError?: Error }) {
    const sendSpy = options?.sendError
      ? vi.fn().mockRejectedValue(options.sendError)
      : vi.fn().mockResolvedValue(undefined);
    const agentCreate = vi.fn().mockResolvedValue({ id: "agent_bot_1" });
    const wsCreate = vi.fn().mockResolvedValue({
      id: "ws_bot_1",
      agents: { create: agentCreate },
    });

    const paseo = {
      hosts: {
        list: vi.fn().mockResolvedValue({
          self: { serverId: "srv_self", label: "Main" },
          hosts: [
            {
              registrationId: "reg_gpu_1",
              serverId: "srv_gpu_1",
              label: "gpu-node-1",
              status: "online",
              targetDescription: "gpu-node-1.example:6767",
            },
          ],
        }),
      },
      providers: {
        snapshot: vi.fn().mockResolvedValue({
          entries: [{ provider: "claude", label: "Claude", status: "ready", enabled: true }],
        }),
      },
      workspaces: {
        create: wsCreate,
        ref: vi.fn().mockReturnValue({
          refresh: vi.fn().mockResolvedValue({ id: "ws_bot_1", archivingAt: null }),
          agents: { create: agentCreate },
        }),
      },
      agents: {
        ref: vi.fn().mockReturnValue({
          refresh: vi.fn().mockResolvedValue({
            agent: { id: "agent_bot_1", workspaceId: "ws_bot_1", archivedAt: null },
          }),
          send: sendSpy,
        }),
      },
    };

    const notifications = {
      send: vi.fn().mockResolvedValue({ status: "sent", notificationId: "notif_sched" }),
    };

    return { paseo, notifications, sendSpy };
  }

  it("persists assignedBotIds on projectMeta and cleans up schedules & assignments on deleteBot", async () => {
    const map1 = await store.saveProjectMeta({
      key: "srv_gpu_1::/data/train",
      serverId: "srv_gpu_1",
      projectId: "proj_train",
      rootPath: "/data/train",
      alias: "Diffusion Train",
      isCore: true,
      assignedBotIds: ["gpu-watcher"],
      tags: ["gpu", "paper1"],
    });
    expect(map1["srv_gpu_1::/data/train"].assignedBotIds).toEqual(["gpu-watcher"]);

    const sched = await store.createSchedule({
      botId: "gpu-watcher",
      title: "2h GPU Check",
      prompt: "Check GPU training progress.",
      kind: "once",
      delayMinutes: 120,
      target: {
        serverId: "srv_gpu_1",
        hostLabel: "gpu-node-1",
        rootPath: "/data/train",
      },
    });
    expect(sched.status).toBe("active");
    expect(sched.delayMinutes).toBe(120);

    await store.deleteBot("gpu-watcher");

    const map2 = await store.getProjectMetaMap();
    expect(map2["srv_gpu_1::/data/train"].assignedBotIds).toEqual([]);
    expect(await store.listSchedules({ botId: "gpu-watcher" })).toHaveLength(0);
  });

  it("supports schedule CRUD and enforces maxFollowUps chain budget", async () => {
    const parent = await store.createSchedule({
      botId: "gpu-watcher",
      title: "Initial 2h check",
      prompt: "Check GPU.",
      kind: "once",
      delayMinutes: 120,
      maxFollowUps: 2,
    });
    expect(parent.chainDepth).toBe(0);

    const paused = await store.updateSchedule(parent.id, { status: "paused" });
    expect(paused.status).toBe("paused");

    const resumed = await store.updateSchedule(parent.id, { status: "active" });
    expect(resumed.status).toBe("active");
    expect(resumed.nextRunAt).toBeTruthy();

    const child = await store.createSchedule({
      botId: "gpu-watcher",
      title: "Follow-up #2",
      prompt: "Still training, check in 1h.",
      kind: "once",
      delayMinutes: 60,
      parentScheduleId: parent.id,
      createdBy: "bot",
    });
    expect(child.chainDepth).toBe(1);
    expect(child.maxFollowUps).toBe(2);

    await expect(
      store.createSchedule({
        botId: "gpu-watcher",
        title: "Follow-up #3 exceeds budget",
        prompt: "Over budget",
        kind: "once",
        delayMinutes: 60,
        parentScheduleId: child.id,
        createdBy: "bot",
      }),
    ).rejects.toThrow(/budget exhausted/i);

    expect(await store.deleteSchedule(parent.id)).toBe(true);
    expect(await store.getSchedule(parent.id)).toBeNull();
  });

  it("executes due once and interval schedules on tick() and preserves future once runs on runNow()", async () => {
    const { paseo, notifications, sendSpy } = makeSchedulerMockPaseo();
    activeScheduler = new FleetScheduler(store, notifications as never);
    activeScheduler.setPaseo(paseo as never);

    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const dueOnce = await store.createSchedule({
      botId: "gpu-watcher",
      title: "GPU 2h Verify",
      prompt: "Check train.py on gpu-node-1 and auto-fix if OOM.",
      kind: "once",
      runAt: pastIso,
      autoFixPolicy: "notify_and_fix",
      notifyPolicy: "always",
      target: { serverId: "srv_gpu_1", hostLabel: "gpu-node-1", rootPath: "/data/train" },
    });

    const futureOnce = await store.createSchedule({
      botId: "gpu-watcher",
      title: "Future Check",
      prompt: "Should remain active after manual runNow.",
      kind: "once",
      delayMinutes: 180,
    });

    // Test runNow preserves active status and future nextRunAt
    const manualRes = await activeScheduler.runNow(futureOnce.id);
    expect(manualRes.ok).toBe(true);
    const futureAfterManual = await store.getSchedule(futureOnce.id);
    expect(futureAfterManual?.status).toBe("active");
    expect(futureAfterManual?.runCount).toBe(1);
    expect(futureAfterManual?.nextRunAt).toBe(futureOnce.nextRunAt);

    // Tick executes only dueOnce
    const count = await activeScheduler.tick();
    expect(count).toBe(1);
    expect(sendSpy).toHaveBeenCalledTimes(2);
    const sentPrompt = String(sendSpy.mock.calls[1][0]);
    expect(sentPrompt).toContain("autoFixPolicy: notify_and_fix");
    expect(sentPrompt).toContain("/data/train");
    expect(notifications.send).toHaveBeenCalledTimes(1);

    const completedOnce = await store.getSchedule(dueOnce.id);
    expect(completedOnce?.status).toBe("completed");
    expect(completedOnce?.nextRunAt).toBeNull();
    expect(completedOnce?.recentRuns).toHaveLength(1);

    // Interval schedule advances nextRunAt on tick
    const intervalSched = await store.createSchedule({
      botId: "gpu-watcher",
      title: "Hourly Patrol",
      prompt: "Inspect workers.",
      kind: "interval",
      intervalMinutes: 30,
    });
    // Force due by overriding runAt via updateSchedule
    await store.updateSchedule(intervalSched.id, {
      runAt: new Date(Date.now() - 10_000).toISOString(),
    });
    const tick2 = await activeScheduler.tick();
    expect(tick2).toBe(1);
    const afterInterval = await store.getSchedule(intervalSched.id);
    expect(afterInterval?.status).toBe("active");
    expect(Date.parse(afterInterval!.nextRunAt!)).toBeGreaterThan(Date.now());
  });

  it("marks once schedule failed and sends alert notification when dispatch fails", async () => {
    const { paseo, notifications } = makeSchedulerMockPaseo({
      sendError: new Error("daemon offline"),
    });
    activeScheduler = new FleetScheduler(store, notifications as never);
    activeScheduler.setPaseo(paseo as never);

    const due = await store.createSchedule({
      botId: "gpu-watcher",
      title: "Midnight GPU Check",
      prompt: "Inspect training.",
      kind: "once",
      runAt: new Date(Date.now() - 10_000).toISOString(),
      notifyPolicy: "issues_only",
    });

    await activeScheduler.tick();
    const after = await store.getSchedule(due.id);
    expect(after?.status).toBe("failed");
    expect(after?.lastError).toContain("daemon offline");
    expect(after?.recentRuns[0]?.status).toBe("failed");
    expect(notifications.send).toHaveBeenCalledTimes(1);
  });

  it("exposes fleet_schedule_followup, fleet_list_schedules, and fleet_cancel_schedule tools with host resolution & guardrails", async () => {
    const { paseo, notifications } = makeSchedulerMockPaseo();
    const bot = (await store.getBot("gpu-watcher"))!;
    const tools = createBotTools({
      bot,
      store,
      notifications: notifications as never,
    });

    const scheduleTool = tools.find((t) => t.name === "fleet_schedule_followup")!;
    const listTool = tools.find((t) => t.name === "fleet_list_schedules")!;
    const cancelTool = tools.find((t) => t.name === "fleet_cancel_schedule")!;
    expect(scheduleTool).toBeDefined();
    expect(listTool).toBeDefined();
    expect(cancelTool).toBeDefined();

    const ctx = {
      agent: {
        id: "agent_bot_1",
        workspaceId: "ws_bot_1",
        parentAgentId: null,
        provider: "claude",
        cwd: tempDir,
        title: "GPU Watcher",
        background: false,
        metadata: {},
      },
      paseo: paseo as never,
      signal: new AbortController().signal,
    };

    const createdRes = await scheduleTool.execute(
      {
        title: "Check gpu-node-1 GPU run in 2h",
        prompt: "Verify checkpoint saved and no OOM.",
        kind: "once",
        delayMinutes: 120,
        serverId: "gpu-node-1",
        rootPath: "/data/train",
        autoFixPolicy: "notify_and_fix",
      },
      ctx as never,
    );
    expect(createdRes.isError).toBeFalsy();
    const createdStruct = createdRes.structuredContent as {
      id: string;
      target?: { serverId?: string; hostLabel?: string };
      createdBy: string;
    };
    expect(createdStruct.createdBy).toBe("bot");
    expect(createdStruct.target?.serverId).toBe("srv_gpu_1");
    expect(createdStruct.target?.hostLabel).toBe("gpu-node-1");

    const listedRes = await listTool.execute({ allBots: false }, ctx as never);
    const listedStruct = listedRes.structuredContent as { schedules: Array<{ id: string }> };
    expect(listedStruct.schedules.some((s) => s.id === createdStruct.id)).toBe(true);

    const cancelRes = await cancelTool.execute({ scheduleId: createdStruct.id }, ctx as never);
    expect(cancelRes.isError).toBeFalsy();
    const cancelled = await store.getSchedule(createdStruct.id);
    expect(cancelled?.status).toBe("cancelled");

    // Enforce allowedHosts guardrail
    const restrictedBot = await store.updateBot("gpu-watcher", { allowedHosts: ["srv_self"] });
    const restrictedTools = createBotTools({
      bot: restrictedBot,
      store,
      notifications: notifications as never,
    });
    const restrictedSchedule = restrictedTools.find((t) => t.name === "fleet_schedule_followup")!;
    const blockedRes = await restrictedSchedule.execute(
      {
        title: "Blocked gpu-node-1",
        prompt: "Should be blocked",
        serverId: "gpu-node-1",
      },
      ctx as never,
    );
    expect(blockedRes.isError).toBe(true);
    expect(blockedRes.text).toContain("allowedHosts guardrail");
  });
});
