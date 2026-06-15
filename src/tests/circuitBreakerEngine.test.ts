import { describe, it, expect } from "vitest";
import { CircuitBreakerEngine } from "../lib/circuitBreakerEngine";

function makeEngine() {
  return new CircuitBreakerEngine(
    {
      windowMs: 10000,
      failureThreshold: 3,
      failureRateThreshold: 0.5,
      openDurationMs: 5000,
      halfOpenMaxTrials: 3,
      halfOpenSuccessThreshold: 2,
      fallbackEnabled: true,
    },
    { seed: 123 }
  );
}

describe("CircuitBreakerEngine", () => {
  it("starts closed", () => {
    const e = makeEngine();
    expect(e.getSnapshot().state).toBe("CLOSED");
  });

  it("opens after threshold failures inside the rolling window", () => {
    const e = makeEngine();
    e.execute({ forceOk: false, latencyMs: 10 });
    e.execute({ forceOk: false, latencyMs: 10 });
    e.execute({ forceOk: false, latencyMs: 10 });
    expect(e.getSnapshot().state).toBe("OPEN");
  });

  it("rejects immediately while open and serves fallback", () => {
    const e = makeEngine();
    e.execute({ forceOk: false, latencyMs: 10 });
    e.execute({ forceOk: false, latencyMs: 10 });
    e.execute({ forceOk: false, latencyMs: 10 });

    const before = e.getSnapshot().nowMs;
    const result = e.execute({ forceOk: true, latencyMs: 999 });

    expect(result.rejected).toBe(true);
    expect(result.fallbackUsed).toBe(true);
    expect(e.getSnapshot().nowMs).toBe(before);
  });

  it("transitions to half-open after open duration", () => {
    const e = makeEngine();
    e.execute({ forceOk: false, latencyMs: 10 });
    e.execute({ forceOk: false, latencyMs: 10 });
    e.execute({ forceOk: false, latencyMs: 10 });

    e.advance(5001);
    expect(e.getSnapshot().state).toBe("HALF_OPEN");
  });

  it("half-open successes close the circuit", () => {
    const e = makeEngine();
    e.execute({ forceOk: false, latencyMs: 10 });
    e.execute({ forceOk: false, latencyMs: 10 });
    e.execute({ forceOk: false, latencyMs: 10 });

    e.advance(5001);
    expect(e.getSnapshot().state).toBe("HALF_OPEN");

    e.execute({ forceOk: true, latencyMs: 10 });
    expect(e.getSnapshot().state).toBe("HALF_OPEN");

    e.execute({ forceOk: true, latencyMs: 10 });
    expect(e.getSnapshot().state).toBe("CLOSED");
  });

  it("half-open failure reopens the circuit", () => {
    const e = makeEngine();
    e.execute({ forceOk: false, latencyMs: 10 });
    e.execute({ forceOk: false, latencyMs: 10 });
    e.execute({ forceOk: false, latencyMs: 10 });

    e.advance(5001);
    e.execute({ forceOk: false, latencyMs: 10 });

    expect(e.getSnapshot().state).toBe("OPEN");
  });

  it("old failures expire from the rolling window", () => {
    const e = makeEngine();
    e.execute({ forceOk: false, latencyMs: 10 });
    e.execute({ forceOk: false, latencyMs: 10 });

    e.advance(10001);

    e.execute({ forceOk: false, latencyMs: 10 });

    const snap = e.getSnapshot();
    expect(snap.state).toBe("CLOSED");
    expect(snap.window.failures).toBe(1);
  });

  it("can disable fallback while open", () => {
    const e = new CircuitBreakerEngine(
      {
        windowMs: 10000,
        failureThreshold: 2,
        failureRateThreshold: 0.5,
        openDurationMs: 5000,
        halfOpenMaxTrials: 2,
        halfOpenSuccessThreshold: 1,
        fallbackEnabled: false,
      },
      { seed: 2 }
    );

    e.execute({ forceOk: false, latencyMs: 10 });
    e.execute({ forceOk: false, latencyMs: 10 });

    const r = e.execute({ forceOk: true, latencyMs: 10 });

    expect(r.rejected).toBe(true);
    expect(r.fallbackUsed).toBe(false);
  });
});