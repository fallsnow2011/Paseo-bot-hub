export interface AgentFilterCandidate {
  archivedAt?: string | null;
  background?: boolean;
  internal?: boolean;
  labels?: Readonly<Record<string, string>> | null;
  parentAgentId?: string | null;
  workspaceId?: string;
}

export interface WorkspaceFilterCandidate {
  background?: boolean;
  parentWorkspaceId?: string;
  metadata?: Readonly<Record<string, unknown>> | null;
}

export function isSubagent(agent: Pick<AgentFilterCandidate, "labels" | "parentAgentId">): boolean {
  if (agent.parentAgentId) return true;
  const labels = agent.labels;
  if (!labels) return false;
  return Boolean(labels["paseo.parent-agent-id"] || labels["paseo.parent-server-id"]);
}

export function isFleetBotSession(agent: Pick<AgentFilterCandidate, "labels">): boolean {
  const labels = agent.labels;
  if (!labels) return false;
  return Boolean(labels["fleet-bot/id"]) || labels["fleet-bot/role"] === "commander";
}

export function isMainProjectConversation(input: {
  agent: AgentFilterCandidate;
  workspace?: WorkspaceFilterCandidate | null;
  hasProject?: boolean;
}): boolean {
  const { agent, workspace, hasProject } = input;
  if (agent.archivedAt) return false;
  if (agent.background || agent.internal) return false;
  if (isSubagent(agent)) return false;
  if (isFleetBotSession(agent)) return false;

  if (workspace) {
    if (workspace.background) return false;
    if (workspace.parentWorkspaceId) return false;
    if (workspace.metadata && workspace.metadata["fleet-bot.id"]) return false;
  }

  if (hasProject === false) return false;
  return true;
}
