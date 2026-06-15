export type GatewayDecision =
  | "ROUTED"
  | "RATE_LIMITED"
  | "CIRCUIT_REJECTED"
  | "LOAD_SHEDDED"
  | "UPSTREAM_FAILED";

export type BackendStatus = "online" | "offline";

export type GatewayRoute = "/search-flights" | "/booking" | "/prices";

export interface GatewayBackend {
  id: string;
  name: string;
  route: GatewayRoute;
  region: string;
  status: BackendStatus;
  latencyMs: number;
  weight: number;
}

export interface GatewayConfig {
  bucketCapacity: number;
  refillRatePerSecond: number;
  maxConcurrent: number;
  circuitFailureThreshold: number;
  circuitOpenMs: number;
  requestCost: number;
  maxEvents: number;
}

export interface GatewayResult {
  id: number;
  clientId: string;
  route: GatewayRoute;
  decision: GatewayDecision;
  httpStatus: number;
  backendId: string | null;
  backendName: string | null;
  reason: string;
  latencyMs: number;
  t: number;
}

export interface GatewayEvent {
  t: number;
  type: GatewayDecision | "REFILL" | "RESET" | "CONFIG" | "BACKEND";
  message: string;
}

export interface GatewaySnapshot {
  nowMs: number;
  tokens: number;
  clientBuckets: Record<string, number>;
  inFlight: number;
  config: GatewayConfig;
  backends: GatewayBackend[];
  circuits: Record<
    GatewayRoute,
    {
      open: boolean;
      failures: number;
      openedAt: number | null;
      cooldownRemainingMs: number;
    }
  >;
  counters: Record<GatewayDecision, number> & { total: number };
  recentResults: GatewayResult[];
  events: GatewayEvent[];
}

export interface GatewayRequestOptions {
  clientId?: string;
  forceFail?: boolean;
  holdOpen?: boolean;
  latencyMs?: number;
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

export class ApiGatewayEngine {
  private nowMs = 0;
 
  private clientBuckets = new Map<string, number>();
  private inFlight = 0;
  private requestSeq = 0;
  private cfg: GatewayConfig;
  private backends: GatewayBackend[];
  private recentResults: GatewayResult[] = [];
  private events: GatewayEvent[] = [];

  private counters: Record<GatewayDecision, number> & { total: number } = {
    ROUTED: 0,
    RATE_LIMITED: 0,
    CIRCUIT_REJECTED: 0,
    LOAD_SHEDDED: 0,
    UPSTREAM_FAILED: 0,
    total: 0,
  };

  private circuits: Record<GatewayRoute, { failures: number; openedAt: number | null }> = {
    "/search-flights": { failures: 0, openedAt: null },
    "/booking": { failures: 0, openedAt: null },
    "/prices": { failures: 0, openedAt: null },
  };

  constructor(config?: Partial<GatewayConfig>, backends?: GatewayBackend[]) {
    this.cfg = {
      bucketCapacity: 20,
      refillRatePerSecond: 5,
      maxConcurrent: 8,
      circuitFailureThreshold: 3,
      circuitOpenMs: 5000,
      requestCost: 1,
      maxEvents: 40,
      ...(config ?? {}),
    };

    this.cfg.bucketCapacity = Math.max(1, this.cfg.bucketCapacity);
    this.cfg.refillRatePerSecond = Math.max(0, this.cfg.refillRatePerSecond);
    this.cfg.maxConcurrent = Math.max(1, this.cfg.maxConcurrent);
    this.cfg.circuitFailureThreshold = Math.max(1, this.cfg.circuitFailureThreshold);
    this.cfg.circuitOpenMs = Math.max(100, this.cfg.circuitOpenMs);
    this.cfg.requestCost = Math.max(1, this.cfg.requestCost);
    this.cfg.maxEvents = Math.max(1, this.cfg.maxEvents);

    this.backends =
      backends ??
      [
        {
          id: "flight-a",
          name: "Flight Search A",
          route: "/search-flights",
          region: "eu-west",
          status: "online",
          latencyMs: 45,
          weight: 2,
        },
        {
          id: "flight-b",
          name: "Flight Search B",
          route: "/search-flights",
          region: "us-east",
          status: "online",
          latencyMs: 70,
          weight: 1,
        },
        {
          id: "booking-a",
          name: "Booking Core A",
          route: "/booking",
          region: "eu-west",
          status: "online",
          latencyMs: 80,
          weight: 1,
        },
        {
          id: "booking-b",
          name: "Booking Core B",
          route: "/booking",
          region: "ap-south",
          status: "online",
          latencyMs: 120,
          weight: 1,
        },
        {
          id: "prices-a",
          name: "Prices Cache A",
          route: "/prices",
          region: "eu-west",
          status: "online",
          latencyMs: 25,
          weight: 3,
        },
        {
          id: "prices-b",
          name: "Prices Cache B",
          route: "/prices",
          region: "us-east",
          status: "online",
          latencyMs: 35,
          weight: 2,
        },
      ];

    this.clientBuckets.set("anonymous", this.cfg.bucketCapacity);
  }

  getSnapshot(): GatewaySnapshot {
    const circuitSnapshot = {} as GatewaySnapshot["circuits"];

    for (const route of Object.keys(this.circuits) as GatewayRoute[]) {
      const c = this.circuits[route];
      const open = c.openedAt !== null && this.nowMs - c.openedAt < this.cfg.circuitOpenMs;

      circuitSnapshot[route] = {
        open,
        failures: c.failures,
        openedAt: c.openedAt,
        cooldownRemainingMs:
          open && c.openedAt !== null
            ? Math.max(0, this.cfg.circuitOpenMs - (this.nowMs - c.openedAt))
            : 0,
      };
    }

    return {
      nowMs: this.nowMs,
      tokens: this.getClientTokens("anonymous"),
      clientBuckets: Object.fromEntries(this.clientBuckets),
      inFlight: this.inFlight,
      config: { ...this.cfg },
      backends: this.backends.map((b) => ({ ...b })),
      circuits: circuitSnapshot,
      counters: { ...this.counters },
      recentResults: [...this.recentResults],
      events: [...this.events],
    };
  }

  setConfig(config: Partial<GatewayConfig>) {
    this.cfg = {
      ...this.cfg,
      ...config,
      bucketCapacity: Math.max(1, config.bucketCapacity ?? this.cfg.bucketCapacity),
      refillRatePerSecond: Math.max(0, config.refillRatePerSecond ?? this.cfg.refillRatePerSecond),
      maxConcurrent: Math.max(1, config.maxConcurrent ?? this.cfg.maxConcurrent),
      circuitFailureThreshold: Math.max(
        1,
        config.circuitFailureThreshold ?? this.cfg.circuitFailureThreshold
      ),
      circuitOpenMs: Math.max(100, config.circuitOpenMs ?? this.cfg.circuitOpenMs),
      requestCost: Math.max(1, config.requestCost ?? this.cfg.requestCost),
      maxEvents: Math.max(1, config.maxEvents ?? this.cfg.maxEvents),
    };

    for (const [clientId, tokens] of this.clientBuckets) {
      this.clientBuckets.set(clientId, clamp(tokens, 0, this.cfg.bucketCapacity));
    }

    this.pushEvent("CONFIG", "configuration updated");
  }

  reset() {
    this.nowMs = 0;
    this.clientBuckets.clear();
    this.clientBuckets.set("anonymous", this.cfg.bucketCapacity);
    this.inFlight = 0;
    this.requestSeq = 0;
    this.recentResults = [];
    this.events = [];

    this.counters = {
      ROUTED: 0,
      RATE_LIMITED: 0,
      CIRCUIT_REJECTED: 0,
      LOAD_SHEDDED: 0,
      UPSTREAM_FAILED: 0,
      total: 0,
    };

    for (const route of Object.keys(this.circuits) as GatewayRoute[]) {
      this.circuits[route] = { failures: 0, openedAt: null };
    }

    this.backends = this.backends.map((b) => ({ ...b, status: "online" }));
    this.pushEvent("RESET", "gateway reset");
  }

  advance(ms: number) {
    const delta = Math.max(0, ms);
    this.nowMs += delta;

    const refill = (this.cfg.refillRatePerSecond * delta) / 1000;

    if (refill > 0) {
      let totalGained = 0;

      for (const [clientId, tokens] of this.clientBuckets) {
        const next = clamp(tokens + refill, 0, this.cfg.bucketCapacity);
        totalGained += next - tokens;
        this.clientBuckets.set(clientId, next);
      }


      if (totalGained > 0) {
        this.pushEvent("REFILL", `refilled ${totalGained.toFixed(2)} total client tokens`);
      }
    }

    for (const route of Object.keys(this.circuits) as GatewayRoute[]) {
      const c = this.circuits[route];

      if (c.openedAt !== null && this.nowMs - c.openedAt >= this.cfg.circuitOpenMs) {
        c.openedAt = null;
        c.failures = 0;
      }
    }

    return this.getSnapshot();
  }

  setBackendStatus(id: string, status: BackendStatus) {
    const backend = this.backends.find((b) => b.id === id);
    if (!backend) return;

    backend.status = status;
    this.pushEvent("BACKEND", `${backend.name} set ${status}`);
  }

  occupy(count: number) {
    this.inFlight = Math.max(0, count);
  }

  releaseAll() {
    this.inFlight = 0;
  }

  request(route: GatewayRoute, options: GatewayRequestOptions = {}): GatewayResult {
    this.advance(0);

    const clientId = this.normalizeClientId(options.clientId);

    if (this.isCircuitOpen(route)) {
      return this.finalize({
        clientId,
        route,
        decision: "CIRCUIT_REJECTED",
        backend: null,
        reason: "circuit-open",
        latencyMs: 0,
      });
    }

    if (this.inFlight >= this.cfg.maxConcurrent) {
      return this.finalize({
        clientId,
        route,
        decision: "LOAD_SHEDDED",
        backend: null,
        reason: "gateway-overloaded",
        latencyMs: 0,
      });
    }

    const clientTokens = this.getClientTokens(clientId);

    if (clientTokens < this.cfg.requestCost) {
      return this.finalize({
        clientId,
        route,
        decision: "RATE_LIMITED",
        backend: null,
        reason: "token-bucket-empty",
        latencyMs: 0,
      });
    }

    this.setClientTokens(clientId, clientTokens - this.cfg.requestCost);

    const backend = this.pickBackend(route);

    if (!backend) {
      return this.finalize({
        clientId,
        route,
        decision: "LOAD_SHEDDED",
        backend: null,
        reason: "no-healthy-backend",
        latencyMs: 0,
      });
    }

    this.inFlight += 1;

    const latencyMs = options.latencyMs ?? backend.latencyMs;
    const failed = options.forceFail === true;

    if (failed) {
      this.recordFailure(route);

      if (!options.holdOpen) {
        this.inFlight = Math.max(0, this.inFlight - 1);
      }

      return this.finalize({
        clientId,
        route,
        decision: "UPSTREAM_FAILED",
        backend,
        reason: "backend-error",
        latencyMs,
      });
    }

    this.circuits[route].failures = 0;

    if (!options.holdOpen) {
      this.inFlight = Math.max(0, this.inFlight - 1);
    }

    return this.finalize({
      clientId,
      route,
      decision: "ROUTED",
      backend,
      reason: "request-routed",
      latencyMs,
    });
  }

  burst(route: GatewayRoute, count: number, options: GatewayRequestOptions = {}) {
    const results: GatewayResult[] = [];

    for (let i = 0; i < count; i++) {
      results.push(this.request(route, options));
    }

    return results;
  }

  private recordFailure(route: GatewayRoute) {
    const c = this.circuits[route];
    c.failures += 1;

    if (c.failures >= this.cfg.circuitFailureThreshold) {
      c.openedAt = this.nowMs;
    }
  }

  private isCircuitOpen(route: GatewayRoute) {
    const c = this.circuits[route];
    return c.openedAt !== null && this.nowMs - c.openedAt < this.cfg.circuitOpenMs;
  }

  private pickBackend(route: GatewayRoute) {
    const pool = this.backends
      .filter((b) => b.route === route && b.status === "online")
      .sort((a, b) => a.latencyMs / a.weight - b.latencyMs / b.weight);

    return pool[0] ?? null;
  }

  private finalize(input: {
    clientId: string;
    route: GatewayRoute;
    decision: GatewayDecision;
    backend: GatewayBackend | null;
    reason: string;
    latencyMs: number;
  }): GatewayResult {
    this.requestSeq += 1;
    this.counters[input.decision] += 1;
    this.counters.total += 1;

    const result: GatewayResult = {
      id: this.requestSeq,
      clientId: input.clientId,
      route: input.route,
      decision: input.decision,
      httpStatus: this.httpStatusFor(input.decision),
      backendId: input.backend?.id ?? null,
      backendName: input.backend?.name ?? null,
      reason: input.reason,
      latencyMs: input.latencyMs,
      t: this.nowMs,
    };

    this.recentResults.unshift(result);

    if (this.recentResults.length > 50) {
      this.recentResults.length = 50;
    }

    this.pushEvent(
      input.decision,
      `${result.httpStatus} ${input.decision} client=${input.clientId} route=${input.route} reason=${input.reason}`
    );

    return result;
  }

  private normalizeClientId(clientId?: string) {
    const normalized = clientId?.trim();
    return normalized && normalized.length > 0 ? normalized : "anonymous";
  }

  private getClientTokens(clientId: string) {
    if (!this.clientBuckets.has(clientId)) {
      this.clientBuckets.set(clientId, this.cfg.bucketCapacity);
    }

    return this.clientBuckets.get(clientId) ?? this.cfg.bucketCapacity;
  }

  private setClientTokens(clientId: string, tokens: number) {
    const next = clamp(tokens, 0, this.cfg.bucketCapacity);
    this.clientBuckets.set(clientId, next);

    if (clientId === "anonymous") {
    }
  }

  private httpStatusFor(decision: GatewayDecision) {
    if (decision === "ROUTED") return 200;
    if (decision === "RATE_LIMITED") return 429;
    if (decision === "CIRCUIT_REJECTED") return 503;
    if (decision === "LOAD_SHEDDED") return 503;
    return 502;
  }

  private pushEvent(type: GatewayEvent["type"], message: string) {
    this.events.unshift({ t: this.nowMs, type, message });

    if (this.events.length > this.cfg.maxEvents) {
      this.events.length = this.cfg.maxEvents;
    }
  }
}