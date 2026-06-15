import { describe, it, expect } from "vitest";
import { RateLimiterEngine } from "../lib/rateLimiterEngine";

describe("RateLimiterEngine", () => {
  it("starts with a full bucket", () => {
    const e = new RateLimiterEngine({ capacity: 10, refillRatePerSecond: 2 });
    const snap = e.getSnapshot();
    expect(snap.tokens).toBe(10);
  });

  it("allows requests while tokens exist", () => {
    const e = new RateLimiterEngine({ capacity: 3, refillRatePerSecond: 0, costPerRequest: 1 });
    expect(e.request().allowed).toBe(true);
    expect(e.request().allowed).toBe(true);
    expect(e.getSnapshot().tokens).toBe(1);
  });

  it("rejects when bucket is empty", () => {
    const e = new RateLimiterEngine({ capacity: 2, refillRatePerSecond: 0, costPerRequest: 1 });
    e.request();
    e.request();
    const r = e.request();
    expect(r.allowed).toBe(false);
    expect(e.getSnapshot().counters.rejected).toBe(1);
  });

  it("refills tokens over time", () => {
    const e = new RateLimiterEngine({ capacity: 10, refillRatePerSecond: 2, costPerRequest: 1 });
    e.burst(10);
    expect(e.getSnapshot().tokens).toBe(0);
    e.advance(2000);
    expect(e.getSnapshot().tokens).toBe(4);
  });

  it("does not exceed capacity during refill", () => {
    const e = new RateLimiterEngine({ capacity: 5, refillRatePerSecond: 100, costPerRequest: 1 });
    e.request();
    e.advance(10000);
    expect(e.getSnapshot().tokens).toBe(5);
  });

  it("burst returns expected allowed and rejected counts", () => {
    const e = new RateLimiterEngine({ capacity: 5, refillRatePerSecond: 0, costPerRequest: 1 });
    const results = e.burst(10);
    expect(results.filter((r) => r.allowed).length).toBe(5);
    expect(results.filter((r) => !r.allowed).length).toBe(5);
    const snap = e.getSnapshot();
    expect(snap.counters.allowed).toBe(5);
    expect(snap.counters.rejected).toBe(5);
  });

  it("supports request cost greater than one", () => {
    const e = new RateLimiterEngine({ capacity: 5, refillRatePerSecond: 0, costPerRequest: 2 });
    expect(e.request().allowed).toBe(true);
    expect(e.request().allowed).toBe(true);
    expect(e.request().allowed).toBe(false);
    expect(e.getSnapshot().tokens).toBe(1);
  });
});