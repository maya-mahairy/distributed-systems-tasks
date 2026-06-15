import { useMemo, useRef, useState } from "react";
import "../App.css";
import { CircuitBreakerEngine, type CircuitSnapshot, type CircuitState } from "../lib/circuitBreakerEngine";

function stateStyle(state: CircuitState) {
  if (state === "CLOSED") return { background: "#00c853", color: "#04250f" };
  if (state === "OPEN") return { background: "#ff5252", color: "#310606" };
  return { background: "#ffca28", color: "#352600" };
}

function pct(n: number) {
  return `${Math.round(n * 100)}%`;
}

export default function Task3CircuitBreaker() {
  const engineRef = useRef<CircuitBreakerEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new CircuitBreakerEngine(undefined, { seed: 9090 });
  }

  const [snap, setSnap] = useState<CircuitSnapshot>(() => engineRef.current!.getSnapshot());
  const [failureRate, setFailureRate] = useState(65);
  const [latencyMs, setLatencyMs] = useState(140);
  const [threshold, setThreshold] = useState(5);
  const [failureRateThreshold, setFailureRateThreshold] = useState(50);
  const [windowMs, setWindowMs] = useState(10000);
  const [openDurationMs, setOpenDurationMs] = useState(5000);
  const [fallbackEnabled, setFallbackEnabled] = useState(true);

  const applyConfig = () => {
    const e = engineRef.current!;
    e.setConfig({
      failureThreshold: threshold,
      failureRateThreshold: failureRateThreshold / 100,
      windowMs,
      openDurationMs,
      fallbackEnabled,
    });
    setSnap(e.getSnapshot());
  };

  const runOne = (forceOk?: boolean) => {
    applyConfig();
    const e = engineRef.current!;
    e.execute({
      failureRate: failureRate / 100,
      latencyMs,
      forceOk,
    });
    setSnap(e.getSnapshot());
  };

  const burst = (n: number) => {
    applyConfig();
    const e = engineRef.current!;
    for (let i = 0; i < n; i++) {
      e.execute({
        failureRate: failureRate / 100,
        latencyMs,
      });
    }
    setSnap(e.getSnapshot());
  };

  const reset = () => {
    const e = engineRef.current!;
    e.reset();
    e.setConfig({
      failureThreshold: threshold,
      failureRateThreshold: failureRateThreshold / 100,
      windowMs,
      openDurationMs,
      fallbackEnabled,
    });
    setSnap(e.getSnapshot());
  };

  const advanceCooldown = () => {
    const e = engineRef.current!;
    e.advance(openDurationMs + 1);
    setSnap(e.getSnapshot());
  };

  const outcomeText = useMemo(() => {
    return snap.recentResults
      .slice(0, 20)
      .map((r) => {
        if (r.rejected) return "R";
        if (r.fallbackUsed) return "F";
        return r.ok ? "✓" : "✕";
      })
      .join(" ");
  }, [snap.recentResults]);

  return (
    <div style={{ padding: 20, fontFamily: "system-ui" }}>
      <style>
        {`
          .cbCard { border: 1px solid #2b2b2b; border-radius: 10px; padding: 14px; background: #0d0f14; }
          .cbRow { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; }
          .cbBtn { padding: 8px 12px; border-radius: 8px; border: 1px solid #333; background: #1a1f2b; color: #eee; cursor: pointer; }
          .cbInput { padding: 7px 10px; border-radius: 8px; border: 1px solid #333; background: #0b0e15; color: #eee; width: 130px; }
          .cbBadge { padding: 8px 18px; border-radius: 999px; font-weight: 900; display: inline-block; letter-spacing: 1px; }
          .cbMetric { min-width: 140px; text-align: center; }
          .muted { opacity: 0.78; }
          .cbLog { background: #0b0e15; border: 1px solid #222; border-radius: 10px; padding: 10px; max-height: 260px; overflow: auto; }
        `}
      </style>

      <h2>Task 3 — Circuit Breaker & Failover Policies</h2>

      <div className="cbRow" style={{ marginBottom: 14 }}>
        <div className="cbCard">
          <div className="muted">Circuit state</div>
          <div style={{ marginTop: 8 }}>
            <span className="cbBadge" style={stateStyle(snap.state)}>{snap.state}</span>
          </div>
          <div className="muted" style={{ marginTop: 8 }}>
            Cooldown remaining: {snap.cooldownRemainingMs}ms
          </div>
        </div>

        <div className="cbCard cbMetric">
          <div className="muted">Success</div>
          <h3>{snap.counters.success}</h3>
        </div>

        <div className="cbCard cbMetric">
          <div className="muted">Failure</div>
          <h3>{snap.counters.failure}</h3>
        </div>

        <div className="cbCard cbMetric">
          <div className="muted">Rejected</div>
          <h3>{snap.counters.rejected}</h3>
        </div>

        <div className="cbCard cbMetric">
          <div className="muted">Fallback</div>
          <h3>{snap.counters.fallback}</h3>
        </div>
      </div>

      <div className="cbRow" style={{ marginBottom: 14 }}>
        <label className="cbCard">
          Failure rate %
          <div>
            <input className="cbInput" type="number" min={0} max={100} value={failureRate} onChange={(e) => setFailureRate(Number(e.target.value))} />
          </div>
        </label>

        <label className="cbCard">
          Latency ms
          <div>
            <input className="cbInput" type="number" min={0} value={latencyMs} onChange={(e) => setLatencyMs(Number(e.target.value))} />
          </div>
        </label>

        <label className="cbCard">
          Failure threshold
          <div>
            <input className="cbInput" type="number" min={1} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />
          </div>
        </label>

        <label className="cbCard">
          Failure rate threshold %
          <div>
            <input className="cbInput" type="number" min={1} max={100} value={failureRateThreshold} onChange={(e) => setFailureRateThreshold(Number(e.target.value))} />
          </div>
        </label>

        <label className="cbCard">
          Window ms
          <div>
            <input className="cbInput" type="number" min={1000} value={windowMs} onChange={(e) => setWindowMs(Number(e.target.value))} />
          </div>
        </label>

        <label className="cbCard">
          Open duration ms
          <div>
            <input className="cbInput" type="number" min={1000} value={openDurationMs} onChange={(e) => setOpenDurationMs(Number(e.target.value))} />
          </div>
        </label>

        <label className="cbCard" style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <input type="checkbox" checked={fallbackEnabled} onChange={(e) => setFallbackEnabled(e.target.checked)} />
          Fallback enabled
        </label>
      </div>

      <div className="cbRow" style={{ marginBottom: 14 }}>
        <button className="cbBtn" onClick={() => runOne()}>Send 1 request</button>
        <button className="cbBtn" onClick={() => runOne(true)}>Force success probe</button>
        <button className="cbBtn" onClick={() => runOne(false)}>Force failure</button>
        <button className="cbBtn" onClick={() => burst(10)}>Burst ×10</button>
        <button className="cbBtn" onClick={() => burst(50)}>Burst ×50</button>
        <button className="cbBtn" onClick={advanceCooldown}>Advance cooldown</button>
        <button className="cbBtn" onClick={reset}>Reset</button>
      </div>

      <div className="cbRow" style={{ marginBottom: 14 }}>
        <div className="cbCard" style={{ flex: 1, minWidth: 320 }}>
          <h3>Rolling window</h3>
          <p>Requests: <b>{snap.window.requests}</b></p>
          <p>Failures: <b>{snap.window.failures}</b></p>
          <p>Failure rate: <b>{pct(snap.window.failureRate)}</b></p>
          <p className="muted">Open if failures ≥ {snap.config.failureThreshold} and failure rate ≥ {pct(snap.config.failureRateThreshold)}</p>
        </div>

        <div className="cbCard" style={{ flex: 1, minWidth: 320 }}>
          <h3>Half-open probes</h3>
          <p>Trials: <b>{snap.halfOpen.trials}</b> / {snap.config.halfOpenMaxTrials}</p>
          <p>Successes: <b>{snap.halfOpen.successes}</b> / {snap.config.halfOpenSuccessThreshold}</p>
          <p className="muted">After cooldown, the breaker allows limited probes before closing or reopening.</p>
        </div>

        <div className="cbCard" style={{ flex: 1, minWidth: 320 }}>
          <h3>Recent outcomes</h3>
          <pre style={{ background: "#0b0e15", color: "#9fe", padding: 12, borderRadius: 8 }}>
            {outcomeText || "No requests yet"}
          </pre>
          <p className="muted">✓ success, ✕ failure, R rejected</p>
        </div>
      </div>

      <div className="cbCard">
        <h3>Event log</h3>
        <div className="cbLog">
          {snap.events.length === 0 ? (
            <p className="muted">No events yet.</p>
          ) : (
            snap.events.map((e, idx) => (
              <div key={idx} style={{ padding: "6px 0", borderBottom: idx === snap.events.length - 1 ? "none" : "1px solid #151a22" }}>
                <span style={{ color: "#89f" }}>{e.t}ms</span>{" "}
                <span style={{ color: "#f9c74f", fontWeight: 800 }}>{e.type}</span>{" "}
                <span className="muted">{e.message}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}