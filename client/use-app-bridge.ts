import {
  getPaseoClient,
  useHosts,
  useRpc,
  useSubscription,
} from "@getpaseo/plugin/client";
import { useEffect, useRef } from "react";
import { isFleetBotSession, isSubagent } from "../shared/agent-filters";
import { bridgeRegisterHostsRpc, bridgeReplyRpc } from "../shared/rpcs";
import type { BridgeCommandAction } from "../shared/schemas";
import { bridgeCommandsSub } from "../shared/subscriptions";

async function executeBridgeCommand(
  serverId: string,
  action: BridgeCommandAction,
  payload: Record<string, unknown>,
): Promise<unknown> {
  const client = getPaseoClient(serverId);

  switch (action) {
    case "list_projects": {
      const [projRes, wsRes] = await Promise.all([
        client.projects.list().catch(() => ({ projects: [] })),
        client.workspaces.list({ includeBackground: false }).catch(() => ({ entries: [] })),
      ]);

      const byPath = new Map<
        string,
        { projectId: string; name: string; rootPath: string; kind: string }
      >();

      for (const p of projRes.projects) {
        byPath.set(p.projectRootPath, {
          projectId: p.projectId,
          name: p.projectCustomName || p.projectDisplayName,
          rootPath: p.projectRootPath,
          kind: p.projectKind,
        });
      }

      for (const ws of wsRes.entries) {
        if (!ws.projectRootPath || byPath.has(ws.projectRootPath)) continue;
        byPath.set(ws.projectRootPath, {
          projectId: ws.projectId,
          name: ws.projectDisplayName || ws.name,
          rootPath: ws.projectRootPath,
          kind: ws.projectKind,
        });
      }

      return Array.from(byPath.values());
    }

    case "list_workspaces": {
      const includeBackground = Boolean(payload.includeBackground);
      const list = await client.workspaces.list({ includeBackground });
      return list.entries.map((w) => ({
        id: w.id,
        title: w.title ?? null,
        name: w.name,
        projectId: w.projectId,
        rootPath: w.projectRootPath,
        directory: w.workspaceDirectory,
        status: w.status,
        kind: w.workspaceKind,
      }));
    }

    case "list_workers": {
      const includeBackground = Boolean(payload.includeBackground);
      const hostLabel = typeof payload.hostLabel === "string" ? payload.hostLabel : serverId;
      const res = await client.agents.list({ includeBackground });
      return res.entries.map((entry) => {
        const a = entry.agent;
        return {
          serverId,
          hostLabel,
          agentId: a.id,
          workspaceId: a.workspaceId,
          title: a.title,
          provider: a.provider,
          status: a.status,
          requiresAttention: Boolean(a.requiresAttention),
          attentionReason: a.attentionReason ?? null,
          pendingPermissionsCount: a.pendingPermissions.length,
          cwd: a.cwd,
          updatedAt: a.updatedAt,
          isSubagent: isSubagent(a),
          isFleetBot: isFleetBotSession(a),
        };
      });
    }

    case "inspect_worker": {
      const agentId = String(payload.agentId ?? "");
      const timelineLimit = typeof payload.timelineLimit === "number" ? payload.timelineLimit : 10;
      const handle = client.agents.ref(agentId);
      const [refreshed, timeline] = await Promise.all([
        handle.refresh(),
        handle.timeline.refetch({ direction: "tail", limit: timelineLimit }),
      ]);
      const a = refreshed?.agent ?? null;
      return {
        serverId,
        agentId,
        status: a?.status ?? "unknown",
        title: a?.title ?? null,
        provider: a?.provider ?? null,
        cwd: a?.cwd ?? null,
        requiresAttention: a?.requiresAttention ?? false,
        attentionReason: a?.attentionReason ?? null,
        lastError: a?.lastError ?? null,
        pendingPermissions: a?.pendingPermissions ?? [],
        recentTimeline: timeline.entries.map((e) => ({
          timestamp: e.timestamp,
          summary: JSON.stringify(e.item).slice(0, 500),
        })),
      };
    }

    case "send_worker": {
      const agentId = String(payload.agentId ?? "");
      const prompt = String(payload.prompt ?? "");
      const behavior =
        payload.behavior === "steer" || payload.behavior === "interrupt"
          ? payload.behavior
          : "queue";
      const handle = client.agents.ref(agentId);
      try {
        await handle.send(prompt, { activeTurnBehavior: behavior });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        if (msg.toLowerCase().includes("activeturnbehavior") || msg.toLowerCase().includes("queue")) {
          await handle.send(prompt);
        } else {
          throw error;
        }
      }
      return { ok: true, serverId, agentId, behavior };
    }

    case "dispatch_worker": {
      const rootPath = String(payload.rootPath ?? "");
      const projectId = typeof payload.projectId === "string" ? payload.projectId : undefined;
      const workspaceId = typeof payload.workspaceId === "string" ? payload.workspaceId : undefined;
      const title = typeof payload.title === "string" ? payload.title : undefined;
      const isolation = payload.isolation === "directory" ? "directory" : "worktree";
      const branchName = typeof payload.branchName === "string" ? payload.branchName : undefined;
      const baseBranch = typeof payload.baseBranch === "string" ? payload.baseBranch : undefined;
      const prompt = String(payload.prompt ?? "");
      const botId = typeof payload.botId === "string" ? payload.botId : undefined;

      let providerSpec = typeof payload.provider === "string" ? payload.provider.trim() : "";
      if (!providerSpec) {
        const avail = await client.providers.listAvailable();
        const first = avail.providers.find((p) => p.available);
        if (!first) {
          throw new Error(`No available provider on ${serverId}`);
        }
        providerSpec = first.provider;
      }

      let workspace;
      if (workspaceId) {
        workspace = client.workspaces.ref(workspaceId);
      } else if (isolation === "worktree") {
        try {
          workspace = await client.workspaces.create({
            title: title || undefined,
            source: {
              kind: "worktree",
              cwd: rootPath,
              ...(projectId ? { projectId } : {}),
              action: "branch-off",
              ...(branchName ? { branchName } : {}),
              ...(baseBranch ? { baseBranch } : {}),
            },
          });
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.toLowerCase().includes("git") || msg.toLowerCase().includes("worktree")) {
            workspace = await client.workspaces.create({
              title: title || undefined,
              source: {
                kind: "directory",
                path: rootPath,
                ...(projectId ? { projectId } : {}),
              },
            });
          } else {
            throw err;
          }
        }
      } else {
        workspace = await client.workspaces.create({
          title: title || undefined,
          source: {
            kind: "directory",
            path: rootPath,
            ...(projectId ? { projectId } : {}),
          },
        });
      }

      const agent = await workspace.agents.create({
        config: { provider: providerSpec },
        prompt,
        title: title || undefined,
        labels: botId ? { "fleet-bot/dispatched-by": botId } : undefined,
      });

      return {
        serverId,
        rootPath,
        ok: true,
        workspaceId: workspace.id,
        agentId: agent.id,
      };
    }
  }
}

export function useAppHostBridge(): void {
  const hosts = useHosts();
  const registerHosts = useRpc(bridgeRegisterHostsRpc);
  const replyBridge = useRpc(bridgeReplyRpc);
  const clientIdRef = useRef<string>(
    `app_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
  );

  const hostsRef = useRef(hosts);
  hostsRef.current = hosts;

  const subState = useSubscription(
    bridgeCommandsSub,
    { clientId: clientIdRef.current },
    (event) => {
      void executeBridgeCommand(event.serverId, event.action, event.payload ?? {})
        .then((data) =>
          replyBridge({
            requestId: event.requestId,
            ok: true,
            data,
          }),
        )
        .catch((err) =>
          replyBridge({
            requestId: event.requestId,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          }),
        );
    },
  );

  const hostsSig = hosts.map((h) => `${h.serverId}:${h.label}:${h.status}`).join("|");

  useEffect(() => {
    const sync = () => {
      void registerHosts({
        clientId: clientIdRef.current,
        hosts: hostsRef.current.map((h) => ({
          serverId: h.serverId,
          label: h.label,
          status: h.status,
        })),
      }).catch(() => {});
    };

    sync();
    const timer = setInterval(sync, 25_000);
    return () => clearInterval(timer);
  }, [hostsSig, subState.status, registerHosts]);
}
