import { describe, expect, it } from "vitest";
import { AppHostBridge } from "../server/app-bridge";
import { resolveHostIdentifier } from "../server/host-pool";

describe("AppHostBridge & host resolution", () => {
  it("executes bridge commands and resolves replies cleanly", async () => {
    const bridge = new AppHostBridge();
    const ac = new AbortController();

    bridge.registerHosts("client_1", [
      { serverId: "srv_gpu_1", label: "gpu-node-1", status: "online" },
    ]);

    const pushed: Array<{ requestId: string; serverId: string; action: string }> = [];
    bridge.attachSubscriber(
      "client_1",
      async (event) => {
        pushed.push(event);
        queueMicrotask(() => {
          bridge.handleReply({
            requestId: event.requestId,
            ok: true,
            data: [{ projectId: "p1", name: "demo", rootPath: "/data/demo", kind: "git" }],
          });
        });
      },
      ac.signal,
    );

    const bridged = bridge.listBridgedHosts();
    expect(bridged).toHaveLength(1);
    expect(bridged[0].serverId).toBe("srv_gpu_1");
    expect(bridged[0].channel).toBe("app_bridge");
    expect(bridged[0].reachable).toBe(true);

    const projects = await bridge.execute<Array<{ name: string }>>("srv_gpu_1", "list_projects", {});
    expect(projects).toHaveLength(1);
    expect(projects[0].name).toBe("demo");
    expect(pushed).toHaveLength(1);

    bridge.dispose();
  });

  it("rejects pending commands if subscriber disconnects", async () => {
    const bridge = new AppHostBridge();
    const ac = new AbortController();

    bridge.registerHosts("client_1", [
      { serverId: "srv_gpu_1", label: "gpu-node-1", status: "online" },
    ]);
    bridge.attachSubscriber("client_1", async () => {}, ac.signal);

    const pending = bridge.execute("srv_gpu_1", "list_projects", {}, 5000);
    ac.abort();
    await expect(pending).rejects.toThrow("disconnected");
  });

  it("resolves host by serverId, exact label, or substring like 'gpu-node-1'", () => {
    const hosts = [
      {
        serverId: "srv_local",
        label: "DESKTOP-LOCAL",
        isSelf: true,
        channel: "self" as const,
        status: "online" as const,
        reachable: true,
      },
      {
        serverId: "srv_abc_gpu1",
        label: "gpu-node-1 (GPU)",
        isSelf: false,
        channel: "app_bridge" as const,
        status: "online" as const,
        reachable: true,
      },
    ];

    expect(resolveHostIdentifier(hosts, "srv_abc_gpu1")?.serverId).toBe("srv_abc_gpu1");
    expect(resolveHostIdentifier(hosts, "gpu-node-1")?.serverId).toBe("srv_abc_gpu1");
    expect(resolveHostIdentifier(hosts, "desktop-local")?.serverId).toBe("srv_local");
    expect(resolveHostIdentifier(hosts, "self")?.serverId).toBe("srv_local");
    expect(resolveHostIdentifier(hosts, "unknown")).toBeUndefined();
  });
});
