import { describe, it, expect } from "vitest";
import { HeartbeatEngine } from "../lib/heartbeatEngine";

function makeEngine(seed = 1337) {
  return new HeartbeatEngine(
    [
      { id: "server-a", name: "A", ip: "10.0.0.1", baseLatencyMs: 20, dropRate: 0.0 },
      { id: "server-b", name: "B", ip: "10.0.0.2", baseLatencyMs: 25, dropRate: 0.0 },
      { id: "server-c", name: "C", ip: "10.0.0.3", baseLatencyMs: 15, dropRate: 0.0 },
    ],
    {
      intervalMs: 1500,
      baseTimeoutMs: 1200,
      retries: 2,
      adaptiveTimeout: true,
      deadAfterConsecutiveFails: 2,
      regions: [
        { id: "us-east", baseRttMs: 10, lossRate: 0.0, jitterMs: 0 },
        { id: "eu-west", baseRttMs: 20, lossRate: 0.0, jitterMs: 0 },
        { id: "ap-south", baseRttMs: 30, lossRate: 0.0, jitterMs: 0 },
      ],
    },
    { seed }
  );
}

describe("HeartbeatEngine", () => {
  it("keeps nodes online when latency < timeout", () => {
    const e = makeEngine(1);
    e.start();
    e.tick();
    e.tick();
    const snap = e.getSnapshot();
    expect(snap.nodes.every((n) => n.status === "online")).toBe(true);
  });

  it("4000ms forced delay on server-b triggers degraded then offline under default timeout", () => {
    const e = makeEngine(2);
    e.setConfig({ adaptiveTimeout: false, baseTimeoutMs: 1200, retries: 1, deadAfterConsecutiveFails: 2 });
    e.setForcedDelay("server-b", 4000);
    e.start();

    e.tick();
    let snap = e.getSnapshot();
    const b1 = snap.nodes.find((n) => n.id === "server-b")!;
    expect(b1.status).toBe("degraded");

    e.tick();
    snap = e.getSnapshot();
    const b2 = snap.nodes.find((n) => n.id === "server-b")!;
    expect(b2.status).toBe("offline");
  });

  it("multi-region quorum avoids false positives when one region is failing", () => {
    const e = new HeartbeatEngine(
      [
        { id: "x", name: "X", ip: "10.0.0.9", baseLatencyMs: 30, dropRate: 0.0 },
      ],
      {
        intervalMs: 1500,
        baseTimeoutMs: 1200,
        retries: 0,
        adaptiveTimeout: false,
        deadAfterConsecutiveFails: 2,
        regions: [
          { id: "us-east", baseRttMs: 10, lossRate: 1.0, jitterMs: 0 },
          { id: "eu-west", baseRttMs: 20, lossRate: 0.0, jitterMs: 0 },
          { id: "ap-south", baseRttMs: 30, lossRate: 0.0, jitterMs: 0 },
        ],
      },
      { seed: 3 }
    );
    e.start();
    e.tick();
    const snap = e.getSnapshot();
    expect(snap.nodes[0].status).toBe("online");
    expect(snap.nodes[0].lastProbe.okRegions).toBe(2);
  });

  it("adaptive timeout reduces false alarms when jitter increases but service still responds", () => {
    const e = new HeartbeatEngine(
      [{ id: "x", name: "X", ip: "10.0.0.9", baseLatencyMs: 80, dropRate: 0.0 }],
      {
        intervalMs: 1500,
        baseTimeoutMs: 90,
        retries: 0,
        adaptiveTimeout: true,
        deadAfterConsecutiveFails: 2,
        regions: [
          { id: "us-east", baseRttMs: 10, lossRate: 0.0, jitterMs: 80 },
          { id: "eu-west", baseRttMs: 20, lossRate: 0.0, jitterMs: 80 },
          { id: "ap-south", baseRttMs: 30, lossRate: 0.0, jitterMs: 80 },
        ],
      },
      { seed: 4 }
    );
    e.start();
    e.tick();
    e.tick();
    const snap = e.getSnapshot();
    expect(snap.nodes[0].status).toBe("online");
    expect(snap.nodes[0].lastProbe.timeoutMs).toBeGreaterThanOrEqual(90);
  });

  it("kill makes node offline and revive brings it back online", () => {
    const e = makeEngine(5);
    e.start();
    e.tick();
    e.killNode("server-a");
    let snap = e.getSnapshot();
    expect(snap.nodes.find((n) => n.id === "server-a")!.status).toBe("offline");

    e.reviveNode("server-a");
    snap = e.getSnapshot();
    expect(snap.nodes.find((n) => n.id === "server-a")!.status).toBe("online");
  });

  it("log keeps last maxLog events", () => {
    const e = makeEngine(6);
    e.setConfig({ maxLog: 5 });
    e.start();
    e.tick();
    e.tick();
    e.tick();
    const snap = e.getSnapshot();
    expect(snap.log.length).toBeLessThanOrEqual(5);
  });
});