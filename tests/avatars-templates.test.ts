import { findSvgIconProblem } from "@getpaseo/plugin";
import { describe, expect, it } from "vitest";
import {
  BOT_AVATAR_PRESETS,
  DEFAULT_BOT_AVATAR,
  getBotAvatarSvg,
  resolveBotAvatar,
} from "../shared/avatars";
import { BOT_ID_REGEX } from "../shared/schemas";
import { BOT_TEMPLATES } from "../shared/templates";

describe("Dot avatars & PhD templates", () => {
  it("validates every preset SVG passes Paseo findSvgIconProblem with unique gradient IDs", () => {
    const gradientIds = new Set<string>();
    for (const preset of BOT_AVATAR_PRESETS) {
      expect(findSvgIconProblem(preset.svg)).toBeNull();
      const ids = Array.from(preset.svg.matchAll(/\bid="([^"]+)"/g)).map((m) => m[1]);
      for (const gid of ids) {
        expect(gradientIds.has(gid)).toBe(false);
        gradientIds.add(gid);
      }
    }
  });

  it("resolves default Dot avatars cleanly for fleet-commander and new bots", () => {
    expect(resolveBotAvatar(undefined, "fleet-commander").id).toBe("dot-pulse");
    expect(resolveBotAvatar(undefined, "custom-bot").id).toBe(DEFAULT_BOT_AVATAR);
    expect(resolveBotAvatar("unknown-id", "custom-bot").id).toBe(DEFAULT_BOT_AVATAR);
    expect(getBotAvatarSvg("dot-scholar")).toContain("<svg");
  });

  it("provides valid PhD research and engineering templates with complete docs", () => {
    const researchTemplates = BOT_TEMPLATES.filter((t) => t.category === "research");
    expect(researchTemplates.length).toBeGreaterThanOrEqual(5);

    for (const tpl of BOT_TEMPLATES) {
      expect(tpl.defaultSlug).toMatch(BOT_ID_REGEX);
      expect(BOT_AVATAR_PRESETS.some((p) => p.id === tpl.avatar)).toBe(true);
      expect(tpl.systemPrompt.trim().length).toBeGreaterThan(20);
      expect(tpl.soul.trim().length).toBeGreaterThan(20);
      expect(tpl.memory.trim().length).toBeGreaterThan(10);
      expect(tpl.heartbeat.trim().length).toBeGreaterThan(10);
      expect(tpl.quickPrompts.length).toBeGreaterThan(0);
    }
  });
});
