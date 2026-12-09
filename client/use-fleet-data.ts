import {
  getPaseoClient,
  type PluginHostSummary,
  useHosts,
  useRpc,
  useSubscription,
} from "@getpaseo/plugin/client";

type ClientPaseoApi = ReturnType<typeof getPaseoClient>;
export type ClientProject = Awaited<ReturnType<ClientPaseoApi["projects"]["list"]>>["projects"][number];
export type ClientWorkspace = Awaited<
  ReturnType<ClientPaseoApi["workspaces"]["list"]>
>["entries"][number];
export type ClientAgent = Awaited<
  ReturnType<ClientPaseoApi["agents"]["list"]>
>["entries"][number]["agent"];
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { isMainProjectConversation } from "../shared/agent-filters";
import {
  botsListRpc,
  daemonHostsListRpc,
  fleetBatchDispatchRpc,
  fleetMetaGetRpc,
  schedulesListRpc,
} from "../shared/rpcs";
import {
  type BatchDispatchResult,
  type BatchDispatchTarget,
  type DaemonHostInfo,
  type FleetProjectMeta,
  projectMetaKey,
} from "../shared/schemas";
import { fleetStateSub } from "../shared/subscriptions";

export interface AttentionItem {
  key: string;
  serverId: string;
  hostLabel: string;
  projectKey?: string;
  projectName?: string;
  isCoreProject: boolean;
  agent: ClientAgent;
  pendingCount: number;
  isError: boolean;
  reasonLabel: "permission" | "error" | "attention";
}

export interface FleetProjectRow {
  key: string;
  serverId: string;
  hostLabel: string;
  hostOnline: boolean;
  project: ClientProject;
  meta?: FleetProjectMeta;
  displayName: string;
  isCore: boolean;
  assignedBotIds: string[];
  tags: string[];
  workspaces: ClientWorkspace[];
  workers: ClientAgent[];
  workspaceCount: number;
  activeWorkerCount: number;
  attentionCount: number;
}

export interface HostOverviewItem {
  serverId: string;
  label: string;
  appStatus: PluginHostSummary["status"] | "none";
  daemonLinked: boolean;
  daemonInfo?: DaemonHostInfo;
}

interface HostSnapshotData {
  serverId: string;
  hostLabel: string;
  projects: ClientProject[];
  workspaces: ClientWorkspace[];
  agents: ClientAgent[];
  error?: string;
}

async function fetchHostSnapshot(host: PluginHostSummary): Promise<HostSnapshotData> {
  if (host.status !== "online") {
    return {
      serverId: host.serverId,
      hostLabel: host.label,
      projects: [],
      workspaces: [],
      agents: [],
      error: host.status,
    };
  }
  try {
    const client = getPaseoClient(host.serverId);
    const errors: string[] = [];
    const [projRes, wsRes, agentRes] = await Promise.all([
      client.projects.list().catch((err) => {
        errors.push(err instanceof Error ? err.message : String(err));
        return { projects: [] as ClientProject[] };
      }),
      client.workspaces.list({ includeBackground: false }).catch((err) => {
        errors.push(err instanceof Error ? err.message : String(err));
        return { entries: [] as ClientWorkspace[] };
      }),
      client.agents.list({ includeBackground: false }).catch((err) => {
        errors.push(err instanceof Error ? err.message : String(err));
        return { entries: [] };
      }),
    ]);

    const seenPaths = new Set(projRes.projects.map((p) => p.projectRootPath));
    const mergedProjects: ClientProject[] = [...projRes.projects];
    for (const ws of wsRes.entries) {
      if (!ws.projectRootPath || seenPaths.has(ws.projectRootPath)) continue;
      seenPaths.add(ws.projectRootPath);
      mergedProjects.push({
        projectId: ws.projectId,
        projectDisplayName: ws.projectDisplayName || ws.name,
        projectRootPath: ws.projectRootPath,
        projectKind: ws.projectKind,
      });
    }

    return {
      serverId: host.serverId,
      hostLabel: host.label,
      projects: mergedProjects,
      workspaces: wsRes.entries,
      agents: agentRes.entries.map((e) => e.agent),
      ...(errors.length > 0 ? { error: errors.join("; ") } : {}),
    };
  } catch (error) {
    return {
      serverId: host.serverId,
      hostLabel: host.label,
      projects: [],
      workspaces: [],
      agents: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function useFleetSubscriptionSync() {
  const queryClient = useQueryClient();
  useSubscription(fleetStateSub, {}, (event) => {
    const kind = event.kind;
    if (kind === "bots_changed" || kind === "docs_changed" || kind === "artifacts_changed") {
      void queryClient.invalidateQueries({ queryKey: ["fleetBot", "bots"] });
      if (event.botId) {
        void queryClient.invalidateQueries({ queryKey: ["fleetBot", "bot", event.botId] });
      }
    }
    if (kind === "meta_changed" || kind === "artifacts_changed") {
      void queryClient.invalidateQueries({ queryKey: ["fleetBot", "meta"] });
    }
    if (kind === "hosts_changed") {
      void queryClient.invalidateQueries({ queryKey: ["fleetBot", "daemonHosts"] });
    }
    if (kind === "schedules_changed") {
      void queryClient.invalidateQueries({ queryKey: ["fleetBot", "schedules"] });
      if (event.botId) {
        void queryClient.invalidateQueries({ queryKey: ["fleetBot", "schedules", event.botId] });
      }
    }
  });
}

export function useFleetData() {
  useFleetSubscriptionSync();

  const hosts = useHosts();
  const listBots = useRpc(botsListRpc);
  const listDaemonHosts = useRpc(daemonHostsListRpc);
  const getFleetMeta = useRpc(fleetMetaGetRpc);
  const listSchedules = useRpc(schedulesListRpc);
  const batchDispatchRpc = useRpc(fleetBatchDispatchRpc);

  const onlineSignature = hosts.map((h) => `${h.serverId}:${h.status}`).join("|");

  const botsQuery = useQuery({
    queryKey: ["fleetBot", "bots"],
    queryFn: () => listBots({}),
  });

  const daemonHostsQuery = useQuery({
    queryKey: ["fleetBot", "daemonHosts"],
    queryFn: () => listDaemonHosts({}),
    refetchInterval: 20_000,
  });

  const metaQuery = useQuery({
    queryKey: ["fleetBot", "meta"],
    queryFn: () => getFleetMeta({}),
  });

  const schedulesQuery = useQuery({
    queryKey: ["fleetBot", "schedules"],
    queryFn: () => listSchedules({}),
    refetchInterval: 15_000,
  });

  const snapshotsQuery = useQuery({
    queryKey: ["fleetBot", "appSnapshots", onlineSignature],
    queryFn: async () => Promise.all(hosts.map(fetchHostSnapshot)),
    refetchInterval: 10_000,
  });

  const attentionItems = useMemo<AttentionItem[]>(() => {
    const metaMap = metaQuery.data?.projectMeta ?? {};
    const list: AttentionItem[] = [];
    for (const snap of snapshotsQuery.data ?? []) {
      const workspaceById = new Map<string, ClientWorkspace>();
      for (const ws of snap.workspaces) {
        workspaceById.set(ws.id, ws);
      }
      const projectById = new Map<string, ClientProject>();
      for (const p of snap.projects) {
        projectById.set(p.projectId, p);
      }

      for (const agent of snap.agents) {
        const ws = agent.workspaceId ? workspaceById.get(agent.workspaceId) : undefined;
        const proj = ws ? projectById.get(ws.projectId) : undefined;
        if (
          !isMainProjectConversation({
            agent,
            workspace: ws,
            hasProject: Boolean(proj),
          })
        ) {
          continue;
        }

        const pendingCount = agent.pendingPermissions.length;
        const isError = agent.status === "error" || agent.attentionReason === "error";
        const needs = pendingCount > 0 || isError || Boolean(agent.requiresAttention);
        if (!needs) continue;

        const pKey = proj ? projectMetaKey(snap.serverId, proj.projectRootPath) : undefined;
        const meta = pKey ? metaMap[pKey] : undefined;
        const projectName = proj
          ? meta?.alias || proj.projectCustomName || proj.projectDisplayName
          : undefined;

        list.push({
          key: `${snap.serverId}:${agent.id}`,
          serverId: snap.serverId,
          hostLabel: snap.hostLabel,
          projectKey: pKey,
          projectName,
          isCoreProject: Boolean(meta?.isCore),
          agent,
          pendingCount,
          isError,
          reasonLabel: pendingCount > 0 ? "permission" : isError ? "error" : "attention",
        });
      }
    }
    list.sort((a, b) => (b.agent.updatedAt > a.agent.updatedAt ? 1 : -1));
    return list;
  }, [snapshotsQuery.data, metaQuery.data]);

  const fleetProjects = useMemo<FleetProjectRow[]>(() => {
    const metaMap = metaQuery.data?.projectMeta ?? {};
    const hostMap = new Map(hosts.map((h) => [h.serverId, h]));
    const rows: FleetProjectRow[] = [];

    for (const snap of snapshotsQuery.data ?? []) {
      const hostInfo = hostMap.get(snap.serverId);
      const workspaceById = new Map<string, ClientWorkspace>();
      const workspaceByProject = new Map<string, ClientWorkspace[]>();
      for (const ws of snap.workspaces) {
        workspaceById.set(ws.id, ws);
        const arr = workspaceByProject.get(ws.projectId) ?? [];
        arr.push(ws);
        workspaceByProject.set(ws.projectId, arr);
      }

      const workersByProject = new Map<string, ClientAgent[]>();
      for (const agent of snap.agents) {
        const ws = agent.workspaceId ? workspaceById.get(agent.workspaceId) : undefined;
        if (!ws) continue;
        if (!isMainProjectConversation({ agent, workspace: ws, hasProject: true })) continue;
        const arr = workersByProject.get(ws.projectId) ?? [];
        arr.push(agent);
        workersByProject.set(ws.projectId, arr);
      }

      for (const project of snap.projects) {
        const key = projectMetaKey(snap.serverId, project.projectRootPath);
        const meta = metaMap[key];
        const wss = workspaceByProject.get(project.projectId) ?? [];
        const agents = [...(workersByProject.get(project.projectId) ?? [])].sort((a, b) => {
          const aNeeds =
            a.pendingPermissions.length > 0 || a.status === "error" || Boolean(a.requiresAttention);
          const bNeeds =
            b.pendingPermissions.length > 0 || b.status === "error" || Boolean(b.requiresAttention);
          if (aNeeds !== bNeeds) return aNeeds ? -1 : 1;
          if ((a.status === "running") !== (b.status === "running")) {
            return a.status === "running" ? -1 : 1;
          }
          return b.updatedAt.localeCompare(a.updatedAt);
        });
        const attentionCount = agents.filter(
          (a) =>
            a.pendingPermissions.length > 0 || a.status === "error" || Boolean(a.requiresAttention),
        ).length;

        rows.push({
          key,
          serverId: snap.serverId,
          hostLabel: snap.hostLabel,
          hostOnline: hostInfo?.status === "online",
          project,
          meta,
          displayName: meta?.alias || project.projectCustomName || project.projectDisplayName,
          isCore: Boolean(meta?.isCore),
          assignedBotIds: meta?.assignedBotIds ?? [],
          tags: meta?.tags ?? [],
          workspaces: wss,
          workers: agents,
          workspaceCount: wss.length,
          activeWorkerCount: agents.filter((a) => a.status === "running").length,
          attentionCount,
        });
      }
    }

    rows.sort((a, b) => {
      if (a.isCore !== b.isCore) return a.isCore ? -1 : 1;
      return a.displayName.localeCompare(b.displayName);
    });
    return rows;
  }, [hosts, snapshotsQuery.data, metaQuery.data]);

  const hasCoreProjects = useMemo(() => fleetProjects.some((p) => p.isCore), [fleetProjects]);
  const coreAttentionItems = useMemo(
    () => (hasCoreProjects ? attentionItems.filter((item) => item.isCoreProject) : attentionItems),
    [hasCoreProjects, attentionItems],
  );

  const hostOverview = useMemo<HostOverviewItem[]>(() => {
    const daemonHosts = daemonHostsQuery.data?.hosts ?? [];
    const daemonById = new Map(daemonHosts.map((d) => [d.serverId, d]));
    const seen = new Set<string>();
    const items: HostOverviewItem[] = [];

    for (const h of hosts) {
      seen.add(h.serverId);
      const daemonInfo = daemonById.get(h.serverId);
      items.push({
        serverId: h.serverId,
        label: h.label,
        appStatus: h.status,
        daemonLinked: Boolean(daemonInfo),
        daemonInfo,
      });
    }

    for (const d of daemonHosts) {
      if (seen.has(d.serverId)) continue;
      items.push({
        serverId: d.serverId,
        label: d.label,
        appStatus: "none",
        daemonLinked: true,
        daemonInfo: d,
      });
    }

    return items;
  }, [hosts, daemonHostsQuery.data]);

  async function dispatchToTargets(input: {
    targets: BatchDispatchTarget[];
    prompt: string;
    isolation: "worktree" | "directory";
    branchName?: string;
    baseBranch?: string;
    provider?: string;
  }): Promise<BatchDispatchResult[]> {
    const onlineAppHostIds = new Set(
      hosts.filter((h) => h.status === "online").map((h) => h.serverId),
    );
    const clientTargets = input.targets.filter((t) => onlineAppHostIds.has(t.serverId));
    const daemonOnlyTargets = input.targets.filter((t) => !onlineAppHostIds.has(t.serverId));

    const clientResults = await Promise.all(
      clientTargets.map((t) => dispatchSingleViaAppClient(getPaseoClient(t.serverId), t, input)),
    );

    let daemonResults: BatchDispatchResult[] = [];
    if (daemonOnlyTargets.length > 0) {
      const res = await batchDispatchRpc({
        targets: daemonOnlyTargets,
        prompt: input.prompt,
        isolation: input.isolation,
        branchName: input.branchName,
        baseBranch: input.baseBranch,
        provider: input.provider,
      });
      daemonResults = res.results;
    }

    await snapshotsQuery.refetch();
    return [...clientResults, ...daemonResults];
  }

  const hostErrors = useMemo(
    () =>
      (snapshotsQuery.data ?? [])
        .filter((s) => Boolean(s.error) && s.error !== "offline")
        .map((s) => ({ serverId: s.serverId, hostLabel: s.hostLabel, error: s.error! })),
    [snapshotsQuery.data],
  );

  return {
    hosts,
    botsQuery,
    daemonHostsQuery,
    metaQuery,
    schedulesQuery,
    snapshotsQuery,
    attentionItems,
    coreAttentionItems,
    hasCoreProjects,
    fleetProjects,
    schedules: schedulesQuery.data?.schedules ?? [],
    hostOverview,
    hostErrors,
    dispatchToTargets,
    refetchAll: async () => {
      await Promise.all([
        botsQuery.refetch(),
        daemonHostsQuery.refetch(),
        metaQuery.refetch(),
        schedulesQuery.refetch(),
        snapshotsQuery.refetch(),
      ]);
    },
  };
}

async function dispatchSingleViaAppClient(
  client: ClientPaseoApi,
  target: BatchDispatchTarget,
  options: {
    prompt: string;
    isolation: "worktree" | "directory";
    branchName?: string;
    baseBranch?: string;
    provider?: string;
  },
): Promise<BatchDispatchResult> {
  try {
    let providerSpec = options.provider?.trim() || target.provider?.trim() || "";
    if (!providerSpec) {
      const avail = await client.providers.listAvailable();
      const first = avail.providers.find((p) => p.available);
      if (!first) {
        throw new Error(`No available provider on ${target.serverId}`);
      }
      providerSpec = first.provider;
    }

    let workspace;
    if (target.workspaceId) {
      workspace = client.workspaces.ref(target.workspaceId);
    } else if (options.isolation === "worktree") {
      try {
        workspace = await client.workspaces.create({
          title: target.title || undefined,
          source: {
            kind: "worktree",
            cwd: target.rootPath,
            ...(target.projectId ? { projectId: target.projectId } : {}),
            action: "branch-off",
            ...(options.branchName ? { branchName: options.branchName } : {}),
            ...(options.baseBranch ? { baseBranch: options.baseBranch } : {}),
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes("git") || msg.toLowerCase().includes("worktree")) {
          workspace = await client.workspaces.create({
            title: target.title || undefined,
            source: {
              kind: "directory",
              path: target.rootPath,
              ...(target.projectId ? { projectId: target.projectId } : {}),
            },
          });
        } else {
          throw err;
        }
      }
    } else {
      workspace = await client.workspaces.create({
        title: target.title || undefined,
        source: {
          kind: "directory",
          path: target.rootPath,
          ...(target.projectId ? { projectId: target.projectId } : {}),
        },
      });
    }

    const agent = await workspace.agents.create({
      config: { provider: providerSpec },
      prompt: options.prompt,
      title: target.title || undefined,
    });

    return {
      serverId: target.serverId,
      rootPath: target.rootPath,
      ok: true,
      workspaceId: workspace.id,
      agentId: agent.id,
    };
  } catch (error) {
    return {
      serverId: target.serverId,
      rootPath: target.rootPath,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
