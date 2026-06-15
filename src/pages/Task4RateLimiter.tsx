import { useRef, useState } from "react";
import "../App.css";
import { RateLimiterEngine, type RateLimiterSnapshot } from "../lib/rateLimiterEngine";

export default function Task4RateLimiter() {
  const engineRef = useRef<RateLimiterEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new RateLimiterEngine();
  }

  const [snap, setSnap] = useState<RateLimiterSnapshot>(() => engineRef.current!.getSnapshot());
  const [capacity, setCapacity] = useState(20);
  const [refillRate, setRefillRate] = useState(5);
  const [cost, setCost] = useState(1);
  const [burstSize, setBurstSize] = useState(100);
  const [advanceMs, setAdvanceMs] = useState(1000);

  const applyConfig = () => {
    const e = engineRef.current!;
    e.setConfig({
      capacity,
      refillRatePerSecond: refillRate,
      costPerRequest: cost,
    });
    setSnap(e.getSnapshot());
  };

  const sendOne = () => {
    applyConfig();
    const e = engineRef.current!;
    e.request(cost);
    setSnap(e.getSnapshot());
  };

  const burst = () => {
    applyConfig();
    const e = engineRef.current!;
    e.burst(burstSize, cost);
    setSnap(e.getSnapshot());
  };

  const advance = () => {
    applyConfig();
    const e = engineRef.current!;
    e.advance(advanceMs);
    setSnap(e.getSnapshot());
  };

  const reset = () => {
    const e = engineRef.current!;
    e.setConfig({
      capacity,
      refillRatePerSecond: refillRate,
      costPerRequest: cost,
    });
    e.reset();
    setSnap(e.getSnapshot());
  };

  const fillPercent = Math.round((snap.tokens / snap.config.capacity) * 100);
  const recentText = snap.recentResults
    .slice(0, 30)
    .map((r) => (r.allowed ? "✓" : "R"))
    .join(" ");

  return (
    <div style={{ padding: 20, fontFamily: "system-ui" }}>
      <style>
        {`
          .rlCard { border: 1px solid #2b2b2b; border-radius: 10px; padding: 14px; background: #0d0f14; }
          .rlRow { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; }
          .rlBtn { padding: 8px 12px; border-radius: 8px; border: 1px solid #333; background: #1a1f2b; color: #eee; cursor: pointer; }
          .rlInput { padding: 7px 10px; border-radius: 8px; border: 1px solid #333; background: #0b0e15; color: #eee; width: 130px; }
          .muted { opacity: 0.78; }
          .barWrap { height: 18px; background: #141922; border: 1px solid #2b2b2b; border-radius: 999px; overflow: hidden; }
          .barFill { height: 100%; background: #00e5ff; transition: width 200ms ease; }
          .log { background: #0b0e15; border: 1px solid #222; border-radius: 10px; padding: 10px; max-height: 260px; overflow: auto; }
        `}
      </style>

      <h2>Task 4 — Token Bucket Rate Limiter</h2>

      <div className="rlRow" style={{ marginBottom: 14 }}>
        <div className="rlCard">
          <div className="muted">Current tokens</div>
          <h2>{snap.tokens.toFixed(2)} / {snap.config.capacity}</h2>
          <div className="barWrap" style={{ width: 260 }}>
            <div className="barFill" style={{ width: `${fillPercent}%` }} />
          </div>
        </div>

        <div className="rlCard">
          <div className="muted">Allowed</div>
          <h2>{snap.counters.allowed}</h2>
        </div>

        <div className="rlCard">
          <div className="muted">Rejected</div>
          <h2>{snap.counters.rejected}</h2>
        </div>

        <div className="rlCard">
          <div className="muted">Total</div>
          <h2>{snap.counters.total}</h2>
        </div>
      </div>

      <div className="rlRow" style={{ marginBottom: 14 }}>
        <label className="rlCard">
          Capacity
          <div>
            <input className="rlInput" type="number" min={1} value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} />
          </div>
        </label>

        <label className="rlCard">
          Refill rate / sec
          <div>
            <input className="rlInput" type="number" min={0} value={refillRate} onChange={(e) => setRefillRate(Number(e.target.value))} />
          </div>
        </label>

        <label className="rlCard">
          Cost / request
          <div>
            <input className="rlInput" type="number" min={1} value={cost} onChange={(e) => setCost(Number(e.target.value))} />
          </div>
        </label>

        <label className="rlCard">
          Burst size
          <div>
            <input className="rlInput" type="number" min={1} value={burstSize} onChange={(e) => setBurstSize(Number(e.target.value))} />
          </div>
        </label>

        <label className="rlCard">
          Advance time (ms)
          <div>
            <input className="rlInput" type="number" min={0} value={advanceMs} onChange={(e) => setAdvanceMs(Number(e.target.value))} />
          </div>
        </label>
      </div>

      <div className="rlRow" style={{ marginBottom: 14 }}>
        <button className="rlBtn" onClick={sendOne}>Send 1 request</button>
        <button className="rlBtn" onClick={burst}>Burst ×{burstSize}</button>
        <button className="rlBtn" onClick={advance}>Advance {advanceMs}ms</button>
        <button className="rlBtn" onClick={reset}>Reset</button>
      </div>

      <div className="rlRow">
        <div className="rlCard" style={{ flex: 1, minWidth: 320 }}>
          <h3>Recent outcomes</h3>
          <pre style={{ background: "#0b0e15", color: "#9fe", padding: 12, borderRadius: 8 }}>
            {recentText || "No requests yet"}
          </pre>
          <p className="muted">✓ allowed, R rejected</p>
        </div>

        <div className="rlCard" style={{ flex: 1, minWidth: 320 }}>
          <h3>Event log</h3>
          <div className="log">
            {snap.events.length === 0 ? (
              <p className="muted">No events yet.</p>
            ) : (
              snap.events.map((e, idx) => (
                <div key={idx} style={{ padding: "6px 0", borderBottom: idx === snap.events.length - 1 ? "none" : "1px solid #151a22" }}>
                  <span style={{ color: "#89f" }}>{e.t}ms</span>{" "}
                  <span style={{ color: e.type === "ALLOW" ? "#00e676" : e.type === "REJECT" ? "#ff5252" : "#f9c74f", fontWeight: 800 }}>
                    {e.type}
                  </span>{" "}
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