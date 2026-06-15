export interface RateLimiterConfig {
  capacity: number;
  refillRatePerSecond: number;
  costPerRequest: number;
  maxEvents: number;
}

export interface RateLimiterEvent {
  t: number;
  type: "ALLOW" | "REJECT" | "REFILL" | "RESET" | "CONFIG";
  message: string;
}

export interface RateLimiterResult {
  allowed: boolean;
  tokensBefore: number;
  tokensAfter: number;
  reason: string;
}

export interface RateLimiterSnapshot {
  nowMs: number;
  config: RateLimiterConfig;
  tokens: number;
  counters: {
    allowed: number;
    rejected: number;
    total: number;
  };
  recentResults: RateLimiterResult[];
  events: RateLimiterEvent[];
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

export class RateLimiterEngine {
  private nowMs = 0;
  private tokens: number;
  private cfg: RateLimiterConfig;
  private counters = {
    allowed: 0,
    rejected: 0,
    total: 0,
  };
  private recentResults: RateLimiterResult[] = [];
  private events: RateLimiterEvent[] = [];

  constructor(config?: Partial<RateLimiterConfig>) {
    this.cfg = {
      capacity: 20,
      refillRatePerSecond: 5,
      costPerRequest: 1,
      maxEvents: 30,
      ...(config ?? {}),
    };
    this.tokens = this.cfg.capacity;
  }

  getSnapshot(): RateLimiterSnapshot {
    return {
      nowMs: this.nowMs,
      config: { ...this.cfg },
      tokens: this.tokens,
      counters: { ...this.counters },
      recentResults: [...this.recentResults],
      events: [...this.events],
    };
  }

  setConfig(config: Partial<RateLimiterConfig>) {
    const oldCapacity = this.cfg.capacity;
    this.cfg = {
      ...this.cfg,
      ...config,
      capacity: Math.max(1, config.capacity ?? this.cfg.capacity),
      refillRatePerSecond: Math.max(0, config.refillRatePerSecond ?? this.cfg.refillRatePerSecond),
      costPerRequest: Math.max(1, config.costPerRequest ?? this.cfg.costPerRequest),
      maxEvents: Math.max(1, config.maxEvents ?? this.cfg.maxEvents),
    };

    if (this.cfg.capacity !== oldCapacity) {
      this.tokens = clamp(this.tokens, 0, this.cfg.capacity);
    }

    this.pushEvent("CONFIG", "configuration updated");
  }

  reset() {
    this.nowMs = 0;
    this.tokens = this.cfg.capacity;
    this.counters = {
      allowed: 0,
      rejected: 0,
      total: 0,
    };
    this.recentResults = [];
    this.events = [];
    this.pushEvent("RESET", "bucket reset to full capacity");
  }

  advance(ms: number) {
    const delta = Math.max(0, ms);
    this.nowMs += delta;

    const refill = (this.cfg.refillRatePerSecond * delta) / 1000;
    if (refill > 0) {
      const before = this.tokens;
      this.tokens = clamp(this.tokens + refill, 0, this.cfg.capacity);
      const gained = this.tokens - before;

      if (gained > 0) {
        this.pushEvent("REFILL", `refilled ${gained.toFixed(2)} tokens`);
      }
    }

    return this.getSnapshot();
  }

  request(cost = this.cfg.costPerRequest): RateLimiterResult {
    const normalizedCost = Math.max(1, cost);
    const before = this.tokens;

    let result: RateLimiterResult;

    if (this.tokens >= normalizedCost) {
      this.tokens -= normalizedCost;
      this.counters.allowed += 1;
      result = {
        allowed: true,
        tokensBefore: before,
        tokensAfter: this.tokens,
        reason: "token-available",
      };
      this.pushEvent("ALLOW", `allowed request cost=${normalizedCost}`);
    } else {
      this.counters.rejected += 1;
      result = {
        allowed: false,
        tokensBefore: before,
        tokensAfter: this.tokens,
        reason: "bucket-empty",
      };
      this.pushEvent("REJECT", `rejected request cost=${normalizedCost}`);
    }

    this.counters.total += 1;
    this.pushResult(result);
    return result;
  }

  burst(count: number, cost = this.cfg.costPerRequest) {
    const results: RateLimiterResult[] = [];
    for (let i = 0; i < count; i++) {
      results.push(this.request(cost));
    }
    return results;
  }

  private pushResult(result: RateLimiterResult) {
    this.recentResults.unshift(result);
    if (this.recentResults.length > 40) this.recentResults.length = 40;
  }

  private pushEvent(type: RateLimiterEvent["type"], message: string) {
    this.events.unshift({
      t: this.nowMs,
      type,
      message,
    });
    if (this.events.length > this.cfg.maxEvents) this.events.length = this.cfg.maxEvents;
  }
}