import type {
  BridgeCommandAction,
  BridgeCommandEvent,
  BridgeHostSummary,
  DaemonHostInfo,
} from "../shared/schemas";

type PushFn = (event: BridgeCommandEvent) => Promise<void>;

interface ClientEntry {
  clientId: string;
  hosts: BridgeHostSummary[];
  push: PushFn | null;
  signal: AbortSignal | null;
  updatedAt: number;
}

interface PendingCommand {
  requestId: string;
  clientId: string;
  resolve: (data: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class AppHostBridge {
  private clients = new Map<string, ClientEntry>();
  private pending = new Map<string, PendingCommand>();
  private changeListeners = new Set<() => void>();

  onHostsChange(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  private notifyHostsChanged(): void {
    for (const listener of this.changeListeners) {
      try {
        listener();
      } catch {
        // Ignore listener errors
      }
    }
  }

  attachSubscriber(clientId: string, push: PushFn, signal: AbortSignal): () => void {
    const existing = this.clients.get(clientId);
    const entry: ClientEntry = {
      clientId,
      hosts: existing?.hosts ?? [],
      push,
      signal,
      updatedAt: Date.now(),
    };
    this.clients.set(clientId, entry);

    const onAbort = () => {
      const cur = this.clients.get(clientId);
      if (cur && cur.signal === signal) {
        this.clients.delete(clientId);
      }
      for (const [reqId, p] of this.pending.entries()) {
        if (p.clientId === clientId) {
          clearTimeout(p.timer);
          this.pending.delete(reqId);
          p.reject(new Error("Paseo app client disconnected before completing bridge request"));
        }
      }
      this.notifyHostsChanged();
    };

    if (signal.aborted) {
      onAbort();
      return () => {};
    }
    signal.addEventListener("abort", onAbort, { once: true });
    this.notifyHostsChanged();
    return () => {
      signal.removeEventListener("abort", onAbort);
      onAbort();
    };
  }

  registerHosts(clientId: string, hosts: BridgeHostSummary[]): number {
    const existing = this.clients.get(clientId);
    const entry: ClientEntry = {
      clientId,
      hosts,
      push: existing?.push ?? null,
      signal: existing?.signal ?? null,
      updatedAt: Date.now(),
    };
    this.clients.set(clientId, entry);
    this.notifyHostsChanged();
    return hosts.filter((h) => h.status === "online").length;
  }

  listBridgedHosts(): DaemonHostInfo[] {
    const byId = new Map<string, DaemonHostInfo>();
    for (const entry of this.clients.values()) {
      if (!entry.push || !entry.signal || entry.signal.aborted) continue;
      for (const h of entry.hosts) {
        const mappedStatus: DaemonHostInfo["status"] =
          h.status === "idle" ? "connecting" : h.status;
        const candidate: DaemonHostInfo = {
          serverId: h.serverId,
          label: h.label,
          isSelf: false,
          channel: "app_bridge",
          status: mappedStatus,
          reachable: h.status === "online",
        };
        const prev = byId.get(h.serverId);
        if (!prev || (!prev.reachable && candidate.reachable)) {
          byId.set(h.serverId, candidate);
        }
      }
    }
    return Array.from(byId.values());
  }

  hasOnlineClientForHost(serverId: string): boolean {
    return this.findClientForHost(serverId) !== null;
  }

  private findClientForHost(serverId: string): ClientEntry | null {
    let fallback: ClientEntry | null = null;
    for (const entry of this.clients.values()) {
      if (!entry.push || !entry.signal || entry.signal.aborted) continue;
      const match = entry.hosts.find((h) => h.serverId === serverId);
      if (!match) continue;
      if (match.status === "online") {
        return entry;
      }
      fallback ??= entry;
    }
    return fallback;
  }

  async execute<T = unknown>(
    serverId: string,
    action: BridgeCommandAction,
    payload: Record<string, unknown> = {},
    timeoutMs = 25_000,
  ): Promise<T> {
    const client = this.findClientForHost(serverId);
    if (!client || !client.push || !client.signal || client.signal.aborted) {
      throw new Error(
        `Host "${serverId}" is not reachable via daemon link or connected Paseo App.`,
      );
    }

    const pushFn = client.push;
    const requestId = `br_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error(`Bridge command "${action}" to host "${serverId}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(requestId, {
        requestId,
        clientId: client.clientId,
        resolve: resolve as (data: unknown) => void,
        reject,
        timer,
      });

      void pushFn({
          requestId,
          serverId,
          action,
          payload,
        })
        .catch((err) => {
          const item = this.pending.get(requestId);
          if (!item) return;
          clearTimeout(item.timer);
          this.pending.delete(requestId);
          reject(err instanceof Error ? err : new Error(String(err)));
        });
    });
  }

  handleReply(input: {
    requestId: string;
    ok: boolean;
    data?: unknown;
    error?: string;
  }): boolean {
    const item = this.pending.get(input.requestId);
    if (!item) return false;
    clearTimeout(item.timer);
    this.pending.delete(input.requestId);
    if (input.ok) {
      item.resolve(input.data);
    } else {
      item.reject(new Error(input.error || "Remote app-bridge command failed"));
    }
    return true;
  }

  dispose(): void {
    for (const [reqId, p] of this.pending.entries()) {
      clearTimeout(p.timer);
      this.pending.delete(reqId);
      p.reject(new Error("Fleet Bot plugin disposed"));
    }
    this.clients.clear();
  }
}
