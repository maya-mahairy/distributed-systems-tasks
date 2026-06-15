export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

export interface CircuitBreakerConfig {
  windowMs: number;
  failureThreshold: number;
  failureRateThreshold: number;
  openDurationMs: number;
  halfOpenMaxTrials: number;
  halfOpenSuccessThreshold: number;
  fallbackEnabled: boolean;
  maxEvents: number;
}

export interface ExecuteInput {
  failureRate?: number;
  latencyMs?: number;
  forceOk?: boolean;
}

export interface CircuitEvent {
  t: number;
  type:
    | "SUCCESS"
    | "FAILURE"
    | "OPENED"
    | "HALF_OPEN"
    | "CLOSED"
    | "REJECTED"
    | "FALLBACK"
    | "RESET"
    | "CONFIG";
  message: string;
}

export interface CircuitResult {
  ok: boolean;
  rejected: boolean;
  fallbackUsed: boolean;
  state: CircuitState;
  reason: string;
  latencyMs: number;
  response: string;
}

export interface CircuitSnapshot {
  nowMs: number;
  state: CircuitState;
  config: CircuitBreakerConfig;
  counters: {
    success: number;
    failure: number;
    rejected: number;
    fallback: number;
    total: number;
  };
  window: {
    requests: number;
    failures: number;
    failureRate: number;
  };
  halfOpen: {
    trials: number;
    successes: number;
  };
  cooldownRemainingMs: number;
  events: CircuitEvent[];
  recentResults: CircuitResult[];
}

export interface CircuitOptions {
  seed?: number;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(n: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, n));
}

interface HistoryItem {
  t: number;
  ok: boolean;
}

export class CircuitBreakerEngine {
  private nowMs = 0;
  private state: CircuitState = "CLOSED";
  private cfg: CircuitBreakerConfig;
  private rng: () => number;
  private history: HistoryItem[] = [];
  private events: CircuitEvent[] = [];
  private recentResults: CircuitResult[] = [];
  private openedAt: number | null = null;
  private halfOpenTrials = 0;
  private halfOpenSuccesses = 0;
  private counters = {
    success: 0,
    failure: 0,
    rejected: 0,
    fallback: 0,
    total: 0,
  };

  constructor(config?: Partial<CircuitBreakerConfig>, options?: CircuitOptions) {
    this.cfg = {
      windowMs: 10000,
      failureThreshold: 5,
      failureRateThreshold: 0.5,
      openDurationMs: 5000,
      halfOpenMaxTrials: 3,
      halfOpenSuccessThreshold: 2,
      fallbackEnabled: true,
      maxEvents: 30,
      ...(config ?? {}),
    };
    this.rng = mulberry32(options?.seed ?? 2026);
  }

  getSnapshot(): CircuitSnapshot {
    const w = this.windowStats();
    return {
      nowMs: this.nowMs,
      state: this.state,
      config: { ...this.cfg },
      counters: { ...this.counters },
      window: w,
      halfOpen: {
        trials: this.halfOpenTrials,
        successes: this.halfOpenSuccesses,
      },
      cooldownRemainingMs:
        this.state === "OPEN" && this.openedAt != null
          ? Math.max(0, this.cfg.openDurationMs - (this.nowMs - this.openedAt))
          : 0,
      events: [...this.events],
      recentResults: [...this.recentResults],
    };
  }

  setConfig(config: Partial<CircuitBreakerConfig>) {
    this.cfg = { ...this.cfg, ...config };
    this.pushEvent("CONFIG", "configuration updated");
    this.refreshState();
  }

  reset() {
    this.nowMs = 0;
    this.state = "CLOSED";
    this.history = [];
    this.events = [];
    this.recentResults = [];
    this.openedAt = null;
    this.halfOpenTrials = 0;
    this.halfOpenSuccesses = 0;
    this.counters = {
      success: 0,
      failure: 0,
      rejected: 0,
      fallback: 0,
      total: 0,
    };
    this.pushEvent("RESET", "circuit reset to CLOSED");
  }

  advance(ms: number) {
    this.nowMs += Math.max(0, ms);
    this.refreshState();
    return this.getSnapshot();
  }

  execute(input: ExecuteInput = {}): CircuitResult {
    this.refreshState();

    if (this.state === "OPEN") {
      const result: CircuitResult = {
        ok: false,
        rejected: true,
        fallbackUsed: this.cfg.fallbackEnabled,
        state: this.state,
        reason: "circuit-open-fast-fail",
        latencyMs: 0,
        response: this.cfg.fallbackEnabled
          ? "fallback: cached regional search result"
          : "rejected: circuit is open",
      };
      this.counters.rejected += 1;
      this.counters.total += 1;
      if (result.fallbackUsed) this.counters.fallback += 1;
      this.pushEvent("REJECTED", "request rejected while circuit is OPEN");
      if (result.fallbackUsed) this.pushEvent("FALLBACK", "served fallback response");
      this.pushResult(result);
      return result;
    }

    const latencyMs = Math.max(0, input.latencyMs ?? 120);
    const ok = typeof input.forceOk === "boolean" ? input.forceOk : this.rng() >= (input.failureRate ?? 0.25);

    this.nowMs += latencyMs;
    this.counters.total += 1;

    if (ok) {
      this.counters.success += 1;
      this.pushEvent("SUCCESS", `upstream ok latency=${latencyMs}ms`);
    } else {
      this.counters.failure += 1;
      this.pushEvent("FAILURE", `upstream failed latency=${latencyMs}ms`);
    }

    if (this.state === "CLOSED") {
      this.history.push({ t: this.nowMs, ok });
      this.pruneHistory();
      this.evaluateClosedWindow();
    } else if (this.state === "HALF_OPEN") {
      this.evaluateHalfOpen(ok);
    }

    const result: CircuitResult = {
      ok,
      rejected: false,
      fallbackUsed: false,
      state: this.state,
      reason: ok ? "upstream-success" : "upstream-failure",
      latencyMs,
      response: ok ? "live: flight search data" : "error: upstream failure",
    };

    this.pushResult(result);
    return result;
  }

  private evaluateClosedWindow() {
    const w = this.windowStats();
    if (w.failures >= this.cfg.failureThreshold && w.failureRate >= this.cfg.failureRateThreshold) {
      this.open("failure threshold exceeded");
    }
  }

  private evaluateHalfOpen(ok: boolean) {
    this.halfOpenTrials += 1;

    if (ok) {
      this.halfOpenSuccesses += 1;
      if (this.halfOpenSuccesses >= this.cfg.halfOpenSuccessThreshold) {
        this.close("half-open probes succeeded");
      } else if (this.halfOpenTrials >= this.cfg.halfOpenMaxTrials) {
        this.open("not enough half-open successes");
      }
      return;
    }

    this.open("half-open probe failed");
  }

  private open(reason: string) {
    this.state = "OPEN";
    this.openedAt = this.nowMs;
    this.halfOpenTrials = 0;
    this.halfOpenSuccesses = 0;
    this.pushEvent("OPENED", reason);
  }

  private close(reason: string) {
    this.state = "CLOSED";
    this.openedAt = null;
    this.halfOpenTrials = 0;
    this.halfOpenSuccesses = 0;
    this.history = [];
    this.pushEvent("CLOSED", reason);
  }

  private halfOpen() {
    this.state = "HALF_OPEN";
    this.halfOpenTrials = 0;
    this.halfOpenSuccesses = 0;
    this.pushEvent("HALF_OPEN", "cooldown elapsed; probing upstream");
  }

  private refreshState() {
    if (this.state === "OPEN" && this.openedAt != null) {
      if (this.nowMs - this.openedAt >= this.cfg.openDurationMs) {
        this.halfOpen();
      }
    }
    this.pruneHistory();
  }

  private pruneHistory() {
    const cutoff = this.nowMs - this.cfg.windowMs;
    this.history = this.history.filter((h) => h.t >= cutoff);
  }

  private windowStats() {
    this.pruneHistory();
    const requests = this.history.length;
    const failures = this.history.filter((h) => !h.ok).length;
    return {
      requests,
      failures,
      failureRate: requests === 0 ? 0 : failures / requests,
    };
  }

  private pushEvent(type: CircuitEvent["type"], message: string) {
    this.events.unshift({ t: this.nowMs, type, message });
    if (this.events.length > this.cfg.maxEvents) this.events.length = this.cfg.maxEvents;
  }

  private pushResult(result: CircuitResult) {
    this.recentResults.unshift(result);
    if (this.recentResults.length > 30) this.recentResults.length = 30;
  }

  static percent(n: number) {
    return `${Math.round(clamp(n, 0, 1) * 100)}%`;
  }
}