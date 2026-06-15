import { describe, expect, it } from "vitest";
import { RetrySchedulerEngine } from "../lib/retrySchedulerEngine";

describe("RetrySchedulerEngine", () => {
  it("succeeds immediately without scheduling retry", () => {
    const e = new RetrySchedulerEngine({ successRate: 100 });
    const job = e.submit("client-a");

    expect(job.status).toBe("SUCCESS");
    expect(e.getSnapshot().counters.scheduledRetries).toBe(0);
  });

  it("schedules a retry after a failed request", () => {
    const e = new RetrySchedulerEngine({
      baseDelayMs: 500,
      multiplier: 2,
      jitterPercent: 0,
      successRate: 0,
    });

    e.setNetworkUp(false);
    const job = e.submit("client-a");

    expect(job.status).toBe("SCHEDULED");
    expect(job.nextRunAtMs).toBe(500);
  });

  it("uses exponential backoff delays", () => {
    const e = new RetrySchedulerEngine({
      baseDelayMs: 500,
      multiplier: 2,
      jitterPercent: 0,
      successRate: 0,
      maxRetries: 4,
    });

    e.setNetworkUp(false);

    e.submit("client-a");

    expect(e.getSnapshot().jobs[0].nextRunAtMs).toBe(500);

    e.advance(500);
    expect(e.getSnapshot().jobs[0].nextRunAtMs).toBe(1500);

    e.advance(1000);
    expect(e.getSnapshot().jobs[0].nextRunAtMs).toBe(3500);
  });

  it("adds jitter within the configured range", () => {
    const e = new RetrySchedulerEngine({
      baseDelayMs: 1000,
      multiplier: 2,
      jitterPercent: 15,
      successRate: 0,
      seed: 7,
    });

    e.setNetworkUp(false);
    e.burst(20, "meter");

    const nextTimes = e
      .getSnapshot()
      .jobs
      .map((j) => j.nextRunAtMs ?? 0);

    expect(Math.min(...nextTimes)).toBeGreaterThanOrEqual(850);
    expect(Math.max(...nextTimes)).toBeLessThanOrEqual(1150);
    expect(new Set(nextTimes).size).toBeGreaterThan(1);
  });

  it("caps backoff at 30000ms", () => {
    const e = new RetrySchedulerEngine({
      baseDelayMs: 10000,
      multiplier: 10,
      jitterPercent: 0,
      maxDelayMs: 50000,
      successRate: 0,
      maxRetries: 3,
    });

    e.setNetworkUp(false);
    e.submit("client-a");

    expect(e.getSnapshot().jobs[0].nextRunAtMs).toBe(10000);

    e.advance(10000);

    expect(e.getSnapshot().jobs[0].nextRunAtMs).toBe(40000);
  });

  it("stops after max retries", () => {
    const e = new RetrySchedulerEngine({
      baseDelayMs: 500,
      multiplier: 2,
      jitterPercent: 0,
      successRate: 0,
      maxRetries: 2,
    });

    e.setNetworkUp(false);
    e.submit("client-a");

    e.advance(500);
    e.advance(1000);

    const job = e.getSnapshot().jobs[0];

    expect(job.status).toBe("GAVE_UP");
    expect(job.attempt).toBe(3);
  });

  it("recovers scheduled jobs when the network comes back", () => {
    const e = new RetrySchedulerEngine({
      baseDelayMs: 500,
      multiplier: 2,
      jitterPercent: 0,
      successRate: 100,
      maxRetries: 3,
    });

    e.setNetworkUp(false);
    e.submit("client-a");

    expect(e.getSnapshot().jobs[0].status).toBe("SCHEDULED");

    e.setNetworkUp(true);
    e.advance(500);

    expect(e.getSnapshot().jobs[0].status).toBe("SUCCESS");
  });
});