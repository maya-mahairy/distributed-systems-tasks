import { useRef, useState } from "react";
import "../App.css";
import { RetrySchedulerEngine, type RetrySnapshot } from "../lib/retrySchedulerEngine";

function statusColor(status: string) {
  if (status === "SUCCESS") return "#00e676";
  if (status === "GAVE_UP") return "#ff5252";
  return "#40c4ff";
}

function eventColor(type: string) {
  if (type === "SUCCESS") return "#00e676";
  if (type === "GAVE_UP") return "#ff5252";
  if (type === "SCHEDULE") return "#40c4ff";
  if (type === "NETWORK") return "#ffca28";
  return "#b9c7ff";
}

export default function Task6RetryScheduler() {
  const engineRef = useRef<RetrySchedulerEngine | null>(null);

  if (!engineRef.current) {
    engineRef.current = new RetrySchedulerEngine();
  }

  const [snap, setSnap] = useState<RetrySnapshot>(() => engineRef.current!.getSnapshot());
  const [networkUp, setNetworkUpState] = useState(true);
  const [clientId, setClientId] = useState("meter-1");
  const [clientPrefix, setClientPrefix] = useState("meter");
  const [baseDelayMs, setBaseDelayMs] = useState(500);
  const [multiplier, setMultiplier] = useState(2);
  const [jitterPercent, setJitterPercent] = useState(15);
  const [maxDelayMs, setMaxDelayMs] = useState(30000);
  const [maxRetries, setMaxRetries] = useState(5);
  const [successRate, setSuccessRate] = useState(40);
  const [burstSize, setBurstSize] = useState(20);

  const refresh = () => setSnap(engineRef.current!.getSnapshot());

  const applyConfig = (up = networkUp) => {
    const e = engineRef.current!;
    e.setConfig({
      baseDelayMs,
      multiplier,
      jitterPercent,
      maxDelayMs,
      maxRetries,
      successRate,
    });
    e.setNetworkUp(up);
    setSnap(e.getSnapshot());
  };

  const send = () => {
    applyConfig();
    const e = engineRef.current!;
    e.submit(clientId);
    refresh();
  };

  const burst = () => {
    applyConfig();
    const e = engineRef.current!;
    e.burst(burstSize, clientPrefix);
    refresh();
  };

  const blackoutBurst = () => {
    const next = false;
    setNetworkUpState(next);
    applyConfig(next);
    const e = engineRef.current!;
    e.burst(burstSize, clientPrefix);
    refresh();
  };

  const toggleNetwork = () => {
    const next = !networkUp;
    setNetworkUpState(next);
    applyConfig(next);
    refresh();
  };

  const advance = (ms: number) => {
    applyConfig();
    const e = engineRef.current!;
    e.advance(ms);
    refresh();
  };

  const reset = () => {
    const e = engineRef.current!;
    e.setConfig({
      baseDelayMs,
      multiplier,
      jitterPercent,
      maxDelayMs,
      maxRetries,
      successRate,
    });
    e.reset();
    setNetworkUpState(true);
    refresh();
  };

  const scheduledJobs = snap.jobs.filter((j) => j.status === "SCHEDULED");
  const doneJobs = snap.jobs.filter((j) => j.status !== "SCHEDULED");

  return (
    <div style={{ padding: 20, fontFamily: "system-ui" }}>
      <style>
        {`
          .retryCard { border: 1px solid #2b2b2b; border-radius: 10px; padding: 14px; background: #0d0f14; }
          .retryRow { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; }
          .retryBtn { padding: 8px 12px; border-radius: 8px; border: 1px solid #333; background: #1a1f2b; color: #eee; cursor: pointer; }
          .retryInput { padding: 7px 10px; border-radius: 8px; border: 1px solid #333; background: #0b0e15; color: #eee; width: 130px; }
          .retryTable { width: 100%; border-collapse: collapse; }
          .retryTable th, .retryTable td { border-bottom: 1px solid #222; padding: 8px; text-align: left; }
          .muted { opacity: 0.78; }
          .log { background: #0b0e15; border: 1px solid #222; border-radius: 10px; padding: 10px; max-height: 280px; overflow: auto; }
        `}
      </style>

      <h2>Task 6 — Exponential Backoff + Jitter Retry Scheduler</h2>

      <div className="retryRow" style={{ marginBottom: 14 }}>
        <div className="retryCard">
          <div className="muted">Clock</div>
          <h2>{snap.nowMs.toFixed(0)}ms</h2>
        </div>

        <div className="retryCard">
          <div className="muted">Network</div>
          <h2 style={{ color: snap.networkUp ? "#00e676" : "#ff5252" }}>
            {snap.networkUp ? "UP" : "BLACKOUT"}
          </h2>
        </div>

        <div className="retryCard">
          <div className="muted">Scheduled queue</div>
          <h2>{scheduledJobs.length}</h2>
        </div>

        <div className="retryCard">
          <div className="muted">Submitted</div>
          <h2>{snap.counters.submitted}</h2>
        </div>

        <div className="retryCard">
          <div className="muted">Attempts</div>
          <h2>{snap.counters.totalAttempts}</h2>
        </div>

        <div className="retryCard">
          <div className="muted">Scheduled retries</div>
          <h2>{snap.counters.scheduledRetries}</h2>
        </div>

        <div className="retryCard">
          <div className="muted">Succeeded</div>
          <h2>{snap.counters.succeeded}</h2>
        </div>

        <div className="retryCard">
          <div className="muted">Gave up</div>
          <h2>{snap.counters.gaveUp}</h2>
        </div>
      </div>

      <div className="retryRow" style={{ marginBottom: 14 }}>
        <label className="retryCard">
          Client ID
          <div>
            <input className="retryInput" value={clientId} onChange={(e) => setClientId(e.target.value)} />
          </div>
        </label>

        <label className="retryCard">
          Burst prefix
          <div>
            <input className="retryInput" value={clientPrefix} onChange={(e) => setClientPrefix(e.target.value)} />
          </div>
        </label>

        <label className="retryCard">
          Base delay ms
          <div>
            <input className="retryInput" type="number" value={baseDelayMs} onChange={(e) => setBaseDelayMs(Number(e.target.value))} />
          </div>
        </label>

        <label className="retryCard">
          Multiplier
          <div>
            <input className="retryInput" type="number" value={multiplier} onChange={(e) => setMultiplier(Number(e.target.value))} />
          </div>
        </label>

        <label className="retryCard">
          Jitter %
          <div>
            <input className="retryInput" type="number" value={jitterPercent} onChange={(e) => setJitterPercent(Number(e.target.value))} />
          </div>
        </label>

        <label className="retryCard">
          Max delay ms
          <div>
            <input className="retryInput" type="number" value={maxDelayMs} onChange={(e) => setMaxDelayMs(Number(e.target.value))} />
          </div>
        </label>

        <label className="retryCard">
          Max retries
          <div>
            <input className="retryInput" type="number" value={maxRetries} onChange={(e) => setMaxRetries(Number(e.target.value))} />
          </div>
        </label>

        <label className="retryCard">
          Success rate %
          <div>
            <input className="retryInput" type="number" value={successRate} onChange={(e) => setSuccessRate(Number(e.target.value))} />
          </div>
        </label>

        <label className="retryCard">
          Burst size
          <div>
            <input className="retryInput" type="number" value={burstSize} onChange={(e) => setBurstSize(Number(e.target.value))} />
          </div>
        </label>
      </div>

      <div className="retryRow" style={{ marginBottom: 14 }}>
        <button className="retryBtn" onClick={send}>Send request</button>
        <button className="retryBtn" onClick={burst}>Burst ×{burstSize}</button>
        <button className="retryBtn" onClick={blackoutBurst}>Blackout burst ×{burstSize}</button>
        <button className="retryBtn" onClick={toggleNetwork}>{networkUp ? "Set network down" : "Recover network"}</button>
        <button className="retryBtn" onClick={() => advance(1000)}>Advance 1000ms</button>
        <button className="retryBtn" onClick={() => advance(5000)}>Advance 5000ms</button>
        <button className="retryBtn" onClick={() => advance(30000)}>Advance 30000ms</button>
        <button className="retryBtn" onClick={reset}>Reset</button>
      </div>

      <div className="retryRow" style={{ marginBottom: 14 }}>
        <div className="retryCard" style={{ flex: 1, minWidth: 520 }}>
          <h3>Scheduled retry queue</h3>
          <table className="retryTable">
            <thead>
              <tr>
                <th>Request</th>
                <th>Client</th>
                <th>Status</th>
                <th>Attempt</th>
                <th>Next retry</th>
                <th>Wait</th>
              </tr>
            </thead>
            <tbody>
              {scheduledJobs.slice(0, 15).map((j) => (
                <tr key={j.id}>
                  <td>{j.id}</td>
                  <td>{j.clientId}</td>
                  <td style={{ color: statusColor(j.status), fontWeight: 900 }}>{j.status}</td>
                  <td>{j.attempt}</td>
                  <td>{j.nextRunAtMs?.toFixed(0) ?? "—"}ms</td>
                  <td>{j.nextRunAtMs !== null ? Math.max(0, j.nextRunAtMs - snap.nowMs).toFixed(0) : "—"}ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="retryCard" style={{ flex: 1, minWidth: 520 }}>
          <h3>Completed requests</h3>
          <table className="retryTable">
            <thead>
              <tr>
                <th>Request</th>
                <th>Client</th>
                <th>Status</th>
                <th>Attempts</th>
                <th>Last reason</th>
              </tr>
            </thead>
            <tbody>
              {doneJobs.slice(0, 15).map((j) => {
                const last = j.history[j.history.length - 1];
                return (
                  <tr key={j.id}>
                    <td>{j.id}</td>
                    <td>{j.clientId}</td>
                    <td style={{ color: statusColor(j.status), fontWeight: 900 }}>{j.status}</td>
                    <td>{j.attempt}</td>
                    <td>{last?.reason ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="retryRow">
        <div className="retryCard" style={{ flex: 1, minWidth: 520 }}>
          <h3>Latest attempt history</h3>
          <table className="retryTable">
            <thead>
              <tr>
                <th>Request</th>
                <th>Attempt</th>
                <th>Outcome</th>
                <th>Delay</th>
                <th>Jitter</th>
                <th>Next run</th>
              </tr>
            </thead>
            <tbody>
              {snap.jobs.slice(0, 10).flatMap((j) =>
                j.history.slice(-3).map((h, idx) => (
                  <tr key={`${j.id}-${h.attempt}-${idx}`}>
                    <td>{j.id}</td>
                    <td>{h.attempt}</td>
                    <td style={{ color: h.outcome === "SUCCESS" ? "#00e676" : "#ff5252", fontWeight: 900 }}>{h.outcome}</td>
                    <td>{h.delayMs === null ? "—" : `${h.delayMs.toFixed(0)}ms`}</td>
                    <td>{h.jitterMs === null ? "—" : `${h.jitterMs.toFixed(0)}ms`}</td>
                    <td>{h.nextRunAtMs === null ? "—" : `${h.nextRunAtMs.toFixed(0)}ms`}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="retryCard" style={{ flex: 1, minWidth: 340 }}>
          <h3>Event log</h3>
          <div className="log">
            {snap.events.map((e, idx) => (
              <div key={idx} style={{ padding: "6px 0", borderBottom: idx === snap.events.length - 1 ? "none" : "1px solid #151a22" }}>
                <span style={{ color: "#89f" }}>{e.t.toFixed(0)}ms</span>{" "}
                <span style={{ color: eventColor(e.type), fontWeight: 900 }}>{e.type}</span>{" "}
                <span className="muted">{e.message}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}