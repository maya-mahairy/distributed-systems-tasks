import { useMemo, useState } from "react";
import { useGatewayLoadBalancer } from "../hooks/useLoadBalancer";
import type { NodeMetrics, LBAlgo } from "../types";
import "../App.css";

export default function Task1LoadBalancer() {
  const initialServers: NodeMetrics[] = useMemo(
    () => [
      {
        id: "node-1",
        name: "Node-1 (Primary)",
        status: "online",
        cpu: 20,
        connections: 10,
        weight: 3,
        latencyMs: 35,
      },
      {
        id: "node-2",
        name: "Node-2 (Replica)",
        status: "online",
        cpu: 35,
        connections: 7,
        weight: 2,
        latencyMs: 60,
      },
      {
        id: "node-3",
        name: "Node-3 (Overflow)",
        status: "online",
        cpu: 10,
        connections: 0,
        weight: 1,
        latencyMs: 20,
      },
    ],
    []
  );

  const { servers, activeStrategy, setActiveStrategy, routeRequest } =
    useGatewayLoadBalancer(initialServers);

  const [clientId, setClientId] = useState("client-1");
  const [lastRouted, setLastRouted] = useState<string>("—");
  const [lastError, setLastError] = useState<string>("");
  const [distribution, setDistribution] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);

  const strategies: LBAlgo[] = useMemo(
    () => [
      "least-connections",
      "round-robin",
      "weighted-round-robin",
      "smooth-round-robin",
      "consistent-hashing",
      "latency-based",
      "weighted-least-connections",
      "adaptive-feedback",
      "performance-based",
      "server-mesh",
      "idle-join-queue",
    ],
    []
  );

  const routeOnce = async () => {
    setLastError("");
    try {
      const target = await routeRequest("/test", clientId);
      const label = target.name ?? target.id;
      setLastRouted(label);
      setDistribution((d) => ({ ...d, [label]: (d[label] ?? 0) + 1 }));
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    }
  };

  const burst = async (n: number) => {
    setLastError("");
    setBusy(true);
    const counts: Record<string, number> = {};
    try {
      for (let i = 0; i < n; i++) {
        const target = await routeRequest("/burst", `${clientId}-${i}`);
        const label = target.name ?? target.id;
        counts[label] = (counts[label] ?? 0) + 1;
        setLastRouted(label);
      }
      setDistribution(counts);
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleNode = async (id: string) => {
    setLastError("");
    try {
      await routeRequest(`/__control/toggle/${id}`);
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    }
  };

  const resetCluster = async () => {
    setLastError("");
    setDistribution({});
    setLastRouted("—");
    try {
      await routeRequest("/__control/reset");
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div style={{ padding: 20, fontFamily: "system-ui" }}>
      <h2>DS Task #1 — Adaptive UI Load Balancer</h2>

      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <label>ClientId:</label>
        <input value={clientId} onChange={(e) => setClientId(e.target.value)} />

        <label>Strategy:</label>
        <select value={activeStrategy} onChange={(e) => setActiveStrategy(e.target.value as LBAlgo)}>
          {strategies.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>

        <button onClick={routeOnce} disabled={busy}>Route Request</button>
        <button onClick={() => burst(100)} disabled={busy}>Burst ×100</button>
        <button onClick={resetCluster} disabled={busy}>Reset cluster</button>
      </div>

      <p style={{ marginTop: 12 }}>
        <strong>Last routed node:</strong> {lastRouted}
      </p>

      {lastError && (
        <p style={{ color: "#c0392b" }}>
          <strong>Error:</strong> {lastError}
        </p>
      )}

      <h3>Servers (failover controls)</h3>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        {servers.map((s) => (
          <button key={s.id} onClick={() => toggleNode(s.id)} disabled={busy}>
            {s.status === "online" ? "Take offline" : "Bring online"}: {s.name ?? s.id}
          </button>
        ))}
      </div>

      {Object.keys(distribution).length > 0 && (
        <>
          <h3>Request distribution</h3>
          <pre style={{ background: "#111", color: "#0ff", padding: 12, borderRadius: 8 }}>
            {JSON.stringify(distribution, null, 2)}
          </pre>
        </>
      )}

      <h3>Cluster state</h3>
      <pre style={{ background: "#111", color: "#0f0", padding: 12, borderRadius: 8 }}>
        {JSON.stringify(servers, null, 2)}
      </pre>
    </div>
  );
}