import { useRef, useState } from "react";
import "../App.css";
import { ApiGatewayEngine, type GatewayRoute, type GatewaySnapshot } from "../lib/apiGatewayEngine";

const routes: GatewayRoute[] = ["/search-flights", "/booking", "/prices"];

function color(decision: string) {
  if (decision === "ROUTED") return "#00e676";
  if (decision === "UPSTREAM_FAILED") return "#ffca28";
  if (decision === "RATE_LIMITED") return "#ff8a65";
  if (decision === "CIRCUIT_REJECTED") return "#ff5252";
  return "#40c4ff";
}

export default function Task5ApiGateway() {
  const engineRef = useRef<ApiGatewayEngine | null>(null);

  if (!engineRef.current) {
    engineRef.current = new ApiGatewayEngine();
  }

  const [snap, setSnap] = useState<GatewaySnapshot>(() => engineRef.current!.getSnapshot());
  const [route, setRoute] = useState<GatewayRoute>("/search-flights");
  const [clientId, setClientId] = useState("shopper-1");
  const [capacity, setCapacity] = useState(20);
  const [refillRate, setRefillRate] = useState(5);
  const [maxConcurrent, setMaxConcurrent] = useState(8);
  const [failureThreshold, setFailureThreshold] = useState(3);
  const [openMs, setOpenMs] = useState(5000);
  const [burstSize, setBurstSize] = useState(100);

  const applyConfig = () => {
    const e = engineRef.current!;
    e.setConfig({
      bucketCapacity: capacity,
      refillRatePerSecond: refillRate,
      maxConcurrent,
      circuitFailureThreshold: failureThreshold,
      circuitOpenMs: openMs,
    });
    setSnap(e.getSnapshot());
  };

  const refresh = () => setSnap(engineRef.current!.getSnapshot());

  const send = () => {
    applyConfig();
    const e = engineRef.current!;
    e.request(route, { clientId });
    refresh();
  };

  const fail = () => {
    applyConfig();
    const e = engineRef.current!;
    e.request(route, { clientId, forceFail: true });
    refresh();
  };

  const burst = () => {
    applyConfig();
    const e = engineRef.current!;
    e.burst(route, burstSize, { clientId });
    refresh();
  };

  const burstFail = () => {
    applyConfig();
    const e = engineRef.current!;
    e.burst(route, burstSize, { clientId, forceFail: true });
    refresh();
  };

  const advance = () => {
    const e = engineRef.current!;
    e.advance(1000);
    refresh();
  };

  const reset = () => {
    const e = engineRef.current!;
    e.setConfig({
      bucketCapacity: capacity,
      refillRatePerSecond: refillRate,
      maxConcurrent,
      circuitFailureThreshold: failureThreshold,
      circuitOpenMs: openMs,
    });
    e.reset();
    refresh();
  };

  const overload = () => {
    const e = engineRef.current!;
    e.occupy(maxConcurrent);
    refresh();
  };

  const clearOverload = () => {
    const e = engineRef.current!;
    e.releaseAll();
    refresh();
  };

  const toggleBackend = (id: string, current: string) => {
    const e = engineRef.current!;
    e.setBackendStatus(id, current === "online" ? "offline" : "online");
    refresh();
  };

  const selectedClientTokens = snap.clientBuckets[clientId] ?? snap.config.bucketCapacity;
  const tokenPercent = Math.round((selectedClientTokens / snap.config.bucketCapacity) * 100);

  return (
    <div style={{ padding: 20, fontFamily: "system-ui" }}>
      <style>
        {`
          .gwCard { border: 1px solid #2b2b2b; border-radius: 10px; padding: 14px; background: #0d0f14; }
          .gwRow { display: flex; gap: 12px; flex-wrap: wrap; align-items: center; }
          .gwBtn { padding: 8px 12px; border-radius: 8px; border: 1px solid #333; background: #1a1f2b; color: #eee; cursor: pointer; }
          .gwInput { padding: 7px 10px; border-radius: 8px; border: 1px solid #333; background: #0b0e15; color: #eee; width: 130px; }
          .gwSelect { padding: 8px 10px; border-radius: 8px; background: #0b0e15; color: #eee; border: 1px solid #333; }
          .muted { opacity: 0.78; }
          .gwTable { width: 100%; border-collapse: collapse; }
          .gwTable th, .gwTable td { border-bottom: 1px solid #222; padding: 8px; text-align: left; }
          .barWrap { height: 18px; background: #141922; border: 1px solid #2b2b2b; border-radius: 999px; overflow: hidden; }
          .barFill { height: 100%; background: #00e5ff; transition: width 200ms ease; }
          .log { background: #0b0e15; border: 1px solid #222; border-radius: 10px; padding: 10px; max-height: 260px; overflow: auto; }
        `}
      </style>

      <h2>Task 5 — API Gateway Ingress Rate Controller</h2>

      <div className="gwRow" style={{ marginBottom: 14 }}>
        <div className="gwCard">
          <div className="muted">Route</div>
          <select className="gwSelect" value={route} onChange={(e) => setRoute(e.target.value as GatewayRoute)}>
            {routes.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>

        <div className="gwCard">
          <div className="muted">Client / IP</div>
          <input
            className="gwInput"
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            placeholder="shopper-1"
          />
        </div>

        <div className="gwCard">
          <div className="muted">Client tokens</div>
          <h2>
            {selectedClientTokens.toFixed(2)} / {snap.config.bucketCapacity}
          </h2>
          <div className="barWrap" style={{ width: 250 }}>
            <div className="barFill" style={{ width: `${tokenPercent}%` }} />
          </div>
        </div>

        <div className="gwCard">
          <div className="muted">In flight</div>
          <h2>{snap.inFlight}</h2>
        </div>

        <div className="gwCard">
          <div className="muted">Routed</div>
          <h2>{snap.counters.ROUTED}</h2>
        </div>

        <div className="gwCard">
          <div className="muted">Rate limited</div>
          <h2>{snap.counters.RATE_LIMITED}</h2>
        </div>

        <div className="gwCard">
          <div className="muted">Circuit rejected</div>
          <h2>{snap.counters.CIRCUIT_REJECTED}</h2>
        </div>

        <div className="gwCard">
          <div className="muted">Load shedded</div>
          <h2>{snap.counters.LOAD_SHEDDED}</h2>
        </div>
      </div>

      <div className="gwRow" style={{ marginBottom: 14 }}>
        <label className="gwCard">
          Bucket capacity
          <div>
            <input className="gwInput" type="number" value={capacity} onChange={(e) => setCapacity(Number(e.target.value))} />
          </div>
        </label>

        <label className="gwCard">
          Refill / sec
          <div>
            <input className="gwInput" type="number" value={refillRate} onChange={(e) => setRefillRate(Number(e.target.value))} />
          </div>
        </label>

        <label className="gwCard">
          Max concurrent
          <div>
            <input className="gwInput" type="number" value={maxConcurrent} onChange={(e) => setMaxConcurrent(Number(e.target.value))} />
          </div>
        </label>

        <label className="gwCard">
          Circuit failures
          <div>
            <input className="gwInput" type="number" value={failureThreshold} onChange={(e) => setFailureThreshold(Number(e.target.value))} />
          </div>
        </label>

        <label className="gwCard">
          Open ms
          <div>
            <input className="gwInput" type="number" value={openMs} onChange={(e) => setOpenMs(Number(e.target.value))} />
          </div>
        </label>

        <label className="gwCard">
          Burst size
          <div>
            <input className="gwInput" type="number" value={burstSize} onChange={(e) => setBurstSize(Number(e.target.value))} />
          </div>
        </label>
      </div>

      <div className="gwRow" style={{ marginBottom: 14 }}>
        <button className="gwBtn" onClick={send}>Send request</button>
        <button className="gwBtn" onClick={fail}>Force upstream failure</button>
        <button className="gwBtn" onClick={burst}>Burst ×{burstSize}</button>
        <button className="gwBtn" onClick={burstFail}>Fail burst ×{burstSize}</button>
        <button className="gwBtn" onClick={overload}>Simulate overload</button>
        <button className="gwBtn" onClick={clearOverload}>Clear overload</button>
        <button className="gwBtn" onClick={advance}>Advance 1000ms</button>
        <button className="gwBtn" onClick={reset}>Reset</button>
      </div>

      <div className="gwRow" style={{ marginBottom: 14 }}>
        <div className="gwCard" style={{ flex: 1, minWidth: 340 }}>
          <h3>Route circuits</h3>
          <table className="gwTable">
            <thead>
              <tr>
                <th>Route</th>
                <th>State</th>
                <th>Failures</th>
                <th>Cooldown</th>
              </tr>
            </thead>
            <tbody>
              {routes.map((r) => (
                <tr key={r}>
                  <td>{r}</td>
                  <td style={{ color: snap.circuits[r].open ? "#ff5252" : "#00e676", fontWeight: 800 }}>
                    {snap.circuits[r].open ? "OPEN" : "CLOSED"}
                  </td>
                  <td>{snap.circuits[r].failures}</td>
                  <td>{snap.circuits[r].cooldownRemainingMs}ms</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="gwCard" style={{ flex: 1, minWidth: 360 }}>
          <h3>Backends</h3>
          <table className="gwTable">
            <thead>
              <tr>
                <th>Name</th>
                <th>Route</th>
                <th>Region</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {snap.backends.map((b) => (
                <tr key={b.id}>
                  <td>{b.name}</td>
                  <td>{b.route}</td>
                  <td>{b.region}</td>
                  <td style={{ color: b.status === "online" ? "#00e676" : "#ff5252", fontWeight: 800 }}>
                    {b.status}
                  </td>
                  <td>
                    <button className="gwBtn" onClick={() => toggleBackend(b.id, b.status)}>
                      {b.status === "online" ? "Offline" : "Online"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="gwRow">
        <div className="gwCard" style={{ flex: 1, minWidth: 520 }}>
          <h3>Recent gateway decisions</h3>
          <table className="gwTable">
            <thead>
              <tr>
                <th>#</th>
                <th>Client</th>
                <th>HTTP</th>
                <th>Decision</th>
                <th>Route</th>
                <th>Backend</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {snap.recentResults.slice(0, 12).map((r) => (
                <tr key={r.id}>
                  <td>{r.id}</td>
                  <td>{r.clientId}</td>
                  <td style={{ fontWeight: 900 }}>{r.httpStatus}</td>
                  <td style={{ color: color(r.decision), fontWeight: 900 }}>{r.decision}</td>
                  <td>{r.route}</td>
                  <td>{r.backendName ?? "—"}</td>
                  <td>{r.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="gwCard" style={{ flex: 1, minWidth: 340 }}>
          <h3>Client buckets</h3>
          <table className="gwTable">
            <thead>
              <tr>
                <th>Client</th>
                <th>Tokens</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(snap.clientBuckets).map(([client, tokens]) => (
                <tr key={client}>
                  <td>{client}</td>
                  <td>{tokens.toFixed(2)} / {snap.config.bucketCapacity}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="gwCard" style={{ flex: 1, minWidth: 340 }}>
          <h3>Event log</h3>
          <div className="log">
            {snap.events.map((e, idx) => (
              <div key={idx} style={{ padding: "6px 0", borderBottom: idx === snap.events.length - 1 ? "none" : "1px solid #151a22" }}>
                <span style={{ color: "#89f" }}>{e.t}ms</span>{" "}
                <span style={{ color: color(e.type), fontWeight: 900 }}>{e.type}</span>{" "}
                <span className="muted">{e.message}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}