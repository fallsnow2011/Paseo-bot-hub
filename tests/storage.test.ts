import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BotStore } from "../server/storage";
import { BOT_TEMPLATES } from "../shared/templates";

describe("BotStore", () => {
  let tempDir: string;
  let store: BotStore;

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), "fleet-bot-test-"));
    store = new BotStore({ baseDir: tempDir });
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it("seeds GLOBAL_POLICY.md, USER.md, and empty bots list on first init", async () => {
    const bots = await store.listBots();
    expect(bots).toHaveLength(0);

    const created = await store.createBot({
      id: "fleet-commander",
      name: "Fleet Commander",
      avatar: "dot-pulse",
    });
    expect(created.id).toBe("fleet-commander");

    const docs = await store.getBotDocs("fleet-commander");
    expect(docs.globalPolicy).toContain("Memory Discipline");
    expect(docs.userProfile).toContain("User Profile");
    expect(docs.systemPrompt).toContain("System Instructions");
    expect(docs.soul).toContain("Fleet Commander");
    expect(docs.memory).toContain("Long-Term Memory");
    expect(docs.heartbeat).toContain("Heartbeat Checklist");

    expect(await store.deleteBot("fleet-commander")).toBe(true);
    expect(await store.listBots()).toHaveLength(0);
  });

  it("creates, updates runtime/tools/guardrails, appends daily notes, and deletes bots", async () => {
    const created = await store.createBot({
      id: "release-bot",
      name: "Release Bot",
      description: "Manages releases",
      provider: "claude",
      tags: ["ops"],
    });
    expect(created.id).toBe("release-bot");

    const updated = await store.updateBot("release-bot", {
      agentId: "agent_123",
      workspaceId: "ws_456",
      thinkingOptionId: "high",
      providerOptions: { fast_mode: true },
      enabledToolGroups: {
        fleetRead: true,
        workerDispatch: false,
        memoryWrite: true,
        artifacts: true,
        notifications: false,
      },
      allowedHosts: ["srv_prod"],
    });
    expect(updated.thinkingOptionId).toBe("high");
    expect(updated.providerOptions).toEqual({ fast_mode: true });
    expect(updated.enabledToolGroups.workerDispatch).toBe(false);
    expect(updated.allowedHosts).toEqual(["srv_prod"]);

    await store.updateMemory("release-bot", "append", "- Always run smoke tests.");
    await store.appendDailyNote("release-bot", "Checked prod cluster");
    const docs = await store.getBotDocs("release-bot");
    expect(docs.memory).toContain("Always run smoke tests.");
    expect(docs.dailyMemory).toContain("Checked prod cluster");

    await store.saveDocs("release-bot", {
      systemPrompt: "# Custom Prompt\nBe concise.",
      userProfile: "# User\nPrefer TypeScript.",
    });
    const docs2 = await store.getBotDocs("release-bot");
    expect(docs2.systemPrompt).toContain("Be concise.");
    expect(docs2.userProfile).toContain("Prefer TypeScript.");

    const deleted = await store.deleteBot("release-bot");
    expect(deleted).toBe(true);
    expect(await store.getBot("release-bot")).toBeNull();
  });

  it("rejects invalid bot IDs and path traversal attempts", async () => {
    expect(() => store.assertBotId("../etc")).toThrow();
    expect(() => store.getBotDir("../escape")).toThrow();
    await expect(store.createBot({ id: "UPPER_INVALID", name: "Bad" })).rejects.toThrow();
  });

  it("persists project metadata and artifact references", async () => {
    const metaMap = await store.saveProjectMeta({
      key: "srv1::/repo",
      serverId: "srv1",
      projectId: "proj1",
      rootPath: "/repo",
      alias: "Core API",
      tags: ["prod", "api"],
    });
    expect(metaMap["srv1::/repo"].alias).toBe("Core API");

    const art = await store.addArtifact({
      botId: "fleet-commander",
      serverId: "srv1",
      filePath: "/repo/report.md",
      label: "Audit Report",
    });
    expect(art.id).toMatch(/^art_/);

    const artifacts = await store.listArtifacts("fleet-commander");
    expect(artifacts).toHaveLength(1);
    expect(artifacts[0].filePath).toBe("/repo/report.md");
  });

  it("creates a PhD research bot from template with custom avatar, heartbeat, and quickPrompts", async () => {
    const tpl = BOT_TEMPLATES.find((t) => t.id === "phd-paper-commander")!;
    const created = await store.createBot({
      id: tpl.defaultSlug,
      name: tpl.nameZh,
      description: tpl.descriptionZh,
      avatar: tpl.avatar,
      tags: tpl.tags,
      systemPrompt: tpl.systemPrompt,
      soul: tpl.soul,
      memory: tpl.memory,
      heartbeat: tpl.heartbeat,
      quickPrompts: tpl.quickPrompts,
      enabledToolGroups: tpl.enabledToolGroups,
    });

    expect(created.avatar).toBe("dot-scholar");
    expect(created.quickPrompts).toHaveLength(tpl.quickPrompts.length);

    const docs = await store.getBotDocs(tpl.defaultSlug);
    expect(docs.systemPrompt).toContain("PhD Paper Control Commander");
    expect(docs.heartbeat).toContain("PhD Portfolio Heartbeat");
  });
});
