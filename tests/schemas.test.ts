import { describe, expect, it } from "vitest";
import * as rpcs from "../shared/rpcs";
import { BotIdSchema, BotProfileSchema, fleetBotSettings, projectMetaKey } from "../shared/schemas";
import * as subs from "../shared/subscriptions";

describe("shared schemas", () => {
  it("validates bot IDs strictly", () => {
    expect(BotIdSchema.safeParse("fleet-commander").success).toBe(true);
    expect(BotIdSchema.safeParse("bot_1").success).toBe(true);
    expect(BotIdSchema.safeParse("-bad").success).toBe(false);
    expect(BotIdSchema.safeParse("BadCase").success).toBe(false);
  });

  it("hydrates legacy bot profiles with new runtime and guardrail defaults", () => {
    const parsed = BotProfileSchema.parse({
      id: "legacy-bot",
      name: "Legacy Bot",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
    expect(parsed.providerOptions).toEqual({});
    expect(parsed.allowedHosts).toEqual([]);
    expect(parsed.quickPrompts).toEqual([]);
    expect(parsed.enabledToolGroups.fleetRead).toBe(true);
    expect(parsed.enabledToolGroups.workerDispatch).toBe(true);
  });

  it("provides complete defaults for fleetBotSettings", () => {
    const defaults = fleetBotSettings.schema.parse({});
    expect(defaults.notificationsEnabled).toBe(true);
    expect(defaults.pollIntervalSec).toBe(15);
    expect(defaults.filePluginId).toBe("server-files");
  });

  it("formats deterministic projectMetaKey", () => {
    expect(projectMetaKey("srv1", "/work/app")).toBe("srv1::/work/app");
  });

  it("uses lowercase-only Paseo RPC and subscription names", () => {
    const pattern = /^[a-z][a-z0-9._-]*$/;
    for (const contract of Object.values(rpcs)) {
      expect(contract.name).toMatch(pattern);
    }
    for (const sub of Object.values(subs)) {
      expect(sub.name).toMatch(pattern);
    }
  });
});
