import { useEffect, useMemo, useRef, useState } from "react";
import "../App.css";
import { HeartbeatEngine, type EngineSnapshot, type HeartbeatNodeInit } from "../lib/heartbeatEngine";

function badgeStyle(status: "online" | "degraded" | "offline") {
  if (status === "online") return { background: "#0b3", color: "#061" };
  if (status === "degraded") return { background: "#f6c343", color: "#3a2b00" };
  return { background: "#e74c3c", color: "#3b0b05" };
}

export default function Task2Heartbeat() {
  const nodes: HeartbeatNodeInit[] = useMemo(
    () => [
      { id: "server-a", name: "Billing API Proxy", ip: "10.0.12.5", baseLatencyMs: 35, dropRate: 0.02 },
      { id: "server-b", name: "Inventory Proxy", ip: "10.0.12.6", baseLatencyMs: 45, dropRate: 0.02 },
      { id: "server-c", name: "Logistics Proxy", ip: "10.0.12.7", baseLatencyMs: 30, dropRate: 0.02 },
    ],
    []
  );

  const engineRef = useRef<HeartbeatEngine | null>(null);
  if (!engineRef.current) engineRef.current = new HeartbeatEngine(nodes, undefined, { seed: 2026 });

  const [snap, setSnap] = useState<EngineSnapshot>(() => engineRef.current!.getSnapshot());
  const [running, setRunning] = useState(false);

  const [intervalMs, setIntervalMs] = useState(1500);
  const [baseTimeoutMs, setBaseTimeoutMs] = useState(1200);
  const [retries, setRetries] = useState(2);
  const [adaptiveTimeout, setAdaptiveTimeout] = useState(true);

  const [serverBDelayOn, setServerBDelayOn] = useState(false);

  useEffect(() => {
    const e = engineRef.current!;
    e.setConfig({ intervalMs, baseTimeoutMs, retries, adaptiveTimeout });
    setSnap(e.getSnapshot());
  }, [intervalMs, baseTimeoutMs, retries, adaptiveTimeout]);

  useEffect(() => {
    const e = engineRef.current!;
    e.setForcedDelay("server-b", serverBDelayOn ? 4000 : 0);
    setSnap(e.getSnapshot());
  }, [serverBDelayOn]);

  useEffect(() => {
    const e = engineRef.current!;
    if (!running) {
      e.stop();
      setSnap(e.getSnapshot());
      return;
    }
    e.start();
    const id = window.setInterval(() => {
      setSnap(e.step(200));
    }, 200);
    return () => window.clearInterval(id);
  }, [running]);

  const heartbeatOn = running;

  const reset = () => {
    const e = engineRef.current!;
    e.reset();
    e.setConfig({ intervalMs, baseTimeoutMs, retries, adaptiveTimeout });
    e.setForcedDelay("server-b", serverBDelayOn ? 4000 : 0);
    setSnap(e.getSnapshot());
  };

  const kill = (id: string) => {
    const e = engineRef.current!;
    e.killNode(id);
    setSnap(e.getSnapshot());
  };

  const revive = (id: string) => {
    const e = engineRef.current!;
    e.reviveNode(id);
    setSnap(e.getSnapshot());
  };

  const heartAnim = heartbeatOn ? "hbBeat 0.9s ease-in-out infinite" : "none";

  return (
    <div style={{ padding: 20, fontFamily: "system-ui" }}>
      <style>
        {`
          @keyframes hbBeat { 
            0% { transform: scale(1); opacity: 0.9; }
            50% { transform: scale(1.25); opacity: 1; }
            100% { transform: scale(1); opacity: 0.9; }
          }
          .hbCard { border: 1px solid #2b2b2b; border-radius: 10px; padding: 14px; background: #0d0f14; }
          .hbRow { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; }
          .hbBtn { padding: 8px 12px; border-radius: 8px; border: 1px solid #333; background: #1a1f2b; color: #eee; cursor: pointer; }
          .hbBtn:disabled { opacity: 0.6; cursor: not-allowed; }
          .hbInput { padding: 7px 10px; border-radius: 8px; border: 1px solid #333; background: #0b0e15; color: #eee; width: 120px; }
          .hbTable { width: 100%; border-collapse: collapse; }
          .hbTable th, .hbTable td { border-bottom: 1px solid #222; padding: 10px; text-align: left; }
          .hbBadge { padding: 4px 10px; border-radius: 999px; font-weight: 700; display: inline-block; }
          .log { background: #0b0e15; border: 1px solid #222; border-radius: 10px; padding: 10px; max-height: 240px; overflow: auto; }
          .muted { opacity: 0.8; }
        `}
      </style>

      <h2>Task 2 — Resilient Microservice Heartbeat & Probing Monitor</h2>

      <div className="hbRow" style={{ marginBottom: 12 }}>
        <button className="hbBtn" onClick={() => setRunning((v) => !v)}>
          {running ? "Stop" : "Start"}
        </button>
        <button className="hbBtn" onClick={reset}>Reset</button>

        <div className="hbCard" style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ fontSize: 28, animation: heartAnim }}>❤️</div>
          <div>
            <div style={{ fontWeight: 800 }}>Active probing</div>
            <div className="muted">Interval: {snap.config.intervalMs}ms</div>
          </div>
        </div>

        <label className="hbCard">
          Interval (ms)
          <div>
            <input className="hbInput" type="number" value={intervalMs} onChange={(e) => setIntervalMs(Number(e.target.value))} />
          </div>
        </label>

        <label className="hbCard">
          Base timeout (ms)
          <div>
            <input className="hbInput" type="number" value={baseTimeoutMs} onChange={(e) => setBaseTimeoutMs(Number(e.target.value))} />
          </div>
        </label>

        <label className="hbCard">
          Retries
          <div>
            <input className="hbInput" type="number" value={retries} min={0} max={5} onChange={(e) => setRetries(Number(e.target.value))} />
          </div>
        </label>

        <label className="hbCard" style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <input type="checkbox" checked={adaptiveTimeout} onChange={(e) => setAdaptiveTimeout(e.target.checked)} />
          Adaptive timeout
        </label>

        <label className="hbCard" style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <input type="checkbox" checked={serverBDelayOn} onChange={(e) => setServerBDelayOn(e.target.checked)} />
          Inject 4000ms delay on Server-B
        </label>
      </div>

      <div className="hbCard" style={{ marginBottom: 14 }}>
        <div style={{ fontWeight: 800, marginBottom: 8 }}>Nodes</div>

        <table className="hbTable">
          <thead>
            <tr>
              <th>Service</th>
              <th>IP</th>
              <th>Status</th>
              <th>Last latency</th>
              <th>Timeout used</th>
              <th>Regions OK</th>
              <th>Attempts</th>
              <th>Last OK age</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {snap.nodes.map((n) => {
              const age = n.lastOkAt == null ? "—" : `${Math.max(0, snap.nowMs - n.lastOkAt)}ms`;
              return (
                <tr key={n.id}>
                  <td style={{ fontWeight: 700 }}>{n.name}</td>
                  <td className="muted">{n.ip}</td>
                  <td>
                    <span className="hbBadge" style={badgeStyle(n.status)}>{n.status.toUpperCase()}</span>
                  </td>
                  <td className="muted">{n.lastProbe.latencyMs == null ? "—" : `${n.lastProbe.latencyMs}ms`}</td>
                  <td className="muted">{n.lastProbe.timeoutMs}ms</td>
                  <td className="muted">{n.lastProbe.okRegions}/{n.lastProbe.totalRegions}</td>
                  <td className="muted">{n.lastProbe.attempts}</td>
                  <td className="muted">{age}</td>
                  <td>
                    <div className="hbRow">
                      <button className="hbBtn" onClick={() => kill(n.id)} disabled={!running && n.status === "offline"}>Kill</button>
                      <button className="hbBtn" onClick={() => revive(n.id)}>Revive</button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="hbRow">
        <div className="hbCard" style={{ flex: 1, minWidth: 320 }}>
          <div style={{ fontWeight: 800, marginBottom: 8 }}>Multi-region probing</div>
          <div className="muted">Quorum: {Math.floor(snap.config.regions.length / 2) + 1}/{snap.config.regions.length}</div>
          <pre style={{ background: "#0b0e15", border: "1px solid #222", borderRadius: 10, padding: 10, marginTop: 10, color: "#9fe" }}>
            {JSON.stringify(snap.config.regions, null, 2)}
          </pre>
        </div>

        <div className="hbCard" style={{ flex: 1, minWidth: 320 }}>
          <div style={{ fontWeight: 800, marginBottom: 8 }}>Event log (latest)</div>
          <div className="log">
            {snap.log.length === 0 ? (
              <div className="muted">No events yet.</div>
            ) : (
              snap.log.map((e, idx) => (
                <div key={idx} style={{ padding: "6px 0", borderBottom: idx === snap.log.length - 1 ? "none" : "1px solid #151a22" }}>
                  <span style={{ color: "#89f" }}>{e.t}ms</span>{" "}
                  <span style={{ color: "#fff", fontWeight: 700 }}>{e.nodeId}</span>{" "}
                  <span style={{ color: "#f9c74f" }}>{e.type}</span>{" "}
                  <span className="muted">{e.message}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}