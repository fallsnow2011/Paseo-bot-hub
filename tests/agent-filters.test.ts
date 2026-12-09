import { describe, expect, it } from "vitest";
import {
  isFleetBotSession,
  isMainProjectConversation,
  isSubagent,
} from "../shared/agent-filters";

describe("agent-filters", () => {
  it("detects subagents via parentAgentId or Paseo parent labels", () => {
    expect(isSubagent({ parentAgentId: "ag_1" })).toBe(true);
    expect(isSubagent({ labels: { "paseo.parent-agent-id": "ag_1" } })).toBe(true);
    expect(isSubagent({ labels: { "paseo.parent-server-id": "srv_1" } })).toBe(true);
    expect(isSubagent({ labels: {} })).toBe(false);
  });

  it("detects Fleet Bot commander sessions", () => {
    expect(isFleetBotSession({ labels: { "fleet-bot/id": "fleet-commander" } })).toBe(true);
    expect(isFleetBotSession({ labels: { "fleet-bot/role": "commander" } })).toBe(true);
    expect(isFleetBotSession({ labels: {} })).toBe(false);
  });

  it("includes only non-archived, non-subagent main conversations belonging to a project", () => {
    expect(
      isMainProjectConversation({
        agent: { labels: {}, background: false, internal: false },
        workspace: { background: false },
        hasProject: true,
      }),
    ).toBe(true);

    expect(
      isMainProjectConversation({
        agent: { labels: { "paseo.parent-agent-id": "ag_root" } },
        workspace: { background: false },
        hasProject: true,
      }),
    ).toBe(false);

    expect(
      isMainProjectConversation({
        agent: { labels: { "fleet-bot/id": "fleet-commander" } },
        workspace: { background: false },
        hasProject: true,
      }),
    ).toBe(false);

    expect(
      isMainProjectConversation({
        agent: { labels: {} },
        workspace: { parentWorkspaceId: "wks_parent" },
        hasProject: true,
      }),
    ).toBe(false);

    expect(
      isMainProjectConversation({
        agent: { labels: {} },
        workspace: { background: false },
        hasProject: false,
      }),
    ).toBe(false);
  });
});
