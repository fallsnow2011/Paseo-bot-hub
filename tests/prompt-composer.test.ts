import { describe, expect, it } from "vitest";
import { composeBotSystemPrompt, truncateSection } from "../server/prompt-composer";
import { BotProfileSchema } from "../shared/schemas";

const sampleBot = BotProfileSchema.parse({
  id: "ops-bot",
  name: "Ops Bot",
  description: "Infrastructure coordinator",
  icon: "Bot",
  provider: "claude",
  allowedHosts: ["srv_gpu"],
  tags: ["ops"],
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
});

describe("prompt-composer", () => {
  it("composes custom system prompt, policy, user profile, soul, memory, daily notes, and host guardrails", () => {
    const result = composeBotSystemPrompt({
      bot: sampleBot,
      docs: {
        globalPolicy: "Never log transient stack traces.",
        userProfile: "User prefers Chinese summaries.",
        systemPrompt: "Always check tests before reporting.",
        soul: "You coordinate GPU servers.",
        memory: "gpu-1 runs CUDA 12.4.",
        heartbeat: "Check workers",
        dailyMemory: "- [12:00 UTC] Restarted runner",
        dailyDate: "2026-12-09",
      },
      daemonHosts: [
        {
          serverId: "srv_local",
          label: "Local",
          isSelf: true,
          status: "online",
          reachable: true,
        },
        {
          serverId: "srv_gpu",
          label: "GPU Box",
          isSelf: false,
          status: "online",
          reachable: true,
        },
      ],
    });

    expect(result.prompt).toContain("Ops Bot");
    expect(result.prompt).toContain("Always check tests before reporting.");
    expect(result.prompt).toContain("User prefers Chinese summaries.");
    expect(result.prompt).toContain("srv_gpu");
    expect(result.prompt).toContain("Host Guardrail");
    expect(result.prompt).toContain("RESTRICTED");
    expect(result.prompt).toContain("Restarted runner");
    expect(result.memoryTruncated).toBe(false);
  });

  it("truncates oversized memory safely", () => {
    const longText = "a".repeat(200);
    const res = truncateSection(longText, 50);
    expect(res.truncated).toBe(true);
    expect(res.value).toContain("bot_read_context");
  });
});
