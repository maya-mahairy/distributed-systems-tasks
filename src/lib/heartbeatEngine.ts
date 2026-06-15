export type HBStatus = "online" | "degraded" | "offline";

export type RegionId = "us-east" | "eu-west" | "ap-south";

export interface RegionConfig {
  id: RegionId;
  baseRttMs: number;
  lossRate: number;
  jitterMs: number;
}

export interface HeartbeatConfig {
  intervalMs: number;
  baseTimeoutMs: number;
  retries: number;
  backoffBaseMs: number;
  adaptiveTimeout: boolean;
  deadAfterConsecutiveFails: number;
  maxLog: number;
  regions: RegionConfig[];
}

export interface HeartbeatEvent {
  t: number;
  nodeId: string;
  type:
    | "OK"
    | "TIMEOUT"
    | "DEGRADED"
    | "OFFLINE"
    | "RECOVERED"
    | "KILL"
    | "REVIVE"
    | "CONFIG";
  message: string;
}

export interface NodeSnapshot {
  id: string;
  name: string;
  ip: string;
  status: HBStatus;
  baseLatencyMs: number;
  dropRate: number;
  forcedDelayMs: number;
  lastOkAt: number | null;
  lastLatencyMs: number | null;
  ewmaLatencyMs: number;
  ewmaJitterMs: number;
  consecutiveFails: number;
  lastProbe: {
    timeoutMs: number;
    attempts: number;
    okRegions: number;
    totalRegions: number;
    latencyMs: number | null;
  };
}

export interface EngineSnapshot {
  nowMs: number;
  running: boolean;
  config: HeartbeatConfig;
  nodes: NodeSnapshot[];
  log: HeartbeatEvent[];
}

export interface EngineOptions {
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

export interface HeartbeatNodeInit {
  id: string;
  name: string;
  ip: string;
  baseLatencyMs: number;
  dropRate?: number;
}

interface NodeState extends NodeSnapshot {
  manualDown: boolean;
}

const ALPHA = 0.3;

export class HeartbeatEngine {
  private nowMs = 0;
  private accMs = 0;
  private running = false;
  private rng: () => number;

  private cfg: HeartbeatConfig;
  private nodes: NodeState[];
  private log: HeartbeatEvent[] = [];

  constructor(nodes: HeartbeatNodeInit[], cfg?: Partial<HeartbeatConfig>, opts?: EngineOptions) {
    this.rng = mulberry32(opts?.seed ?? 1337);

    const defaultCfg: HeartbeatConfig = {
      intervalMs: 1500,
      baseTimeoutMs: 1200,
      retries: 2,
      backoffBaseMs: 120,
      adaptiveTimeout: true,
      deadAfterConsecutiveFails: 2,
      maxLog: 20,
      regions: [
        { id: "us-east", baseRttMs: 18, lossRate: 0.02, jitterMs: 12 },
        { id: "eu-west", baseRttMs: 28, lossRate: 0.02, jitterMs: 16 },
        { id: "ap-south", baseRttMs: 40, lossRate: 0.03, jitterMs: 22 },
      ],
    };

    this.cfg = { ...defaultCfg, ...(cfg ?? {}) };
    this.nodes = nodes.map((n) => ({
      id: n.id,
      name: n.name,
      ip: n.ip,
      status: "online",
      baseLatencyMs: n.baseLatencyMs,
      dropRate: n.dropRate ?? 0.02,
      forcedDelayMs: 0,
      lastOkAt: null,
      lastLatencyMs: null,
      ewmaLatencyMs: Math.max(10, n.baseLatencyMs),
      ewmaJitterMs: 5,
      consecutiveFails: 0,
      lastProbe: {
        timeoutMs: this.cfg.baseTimeoutMs,
        attempts: 0,
        okRegions: 0,
        totalRegions: this.cfg.regions.length,
        latencyMs: null,
      },
      manualDown: false,
    }));
  }

  getSnapshot(): EngineSnapshot {
    return {
      nowMs: this.nowMs,
      running: this.running,
      config: JSON.parse(JSON.stringify(this.cfg)),
      nodes: this.nodes.map((n) => ({
        id: n.id,
        name: n.name,
        ip: n.ip,
        status: n.status,
        baseLatencyMs: n.baseLatencyMs,
        dropRate: n.dropRate,
        forcedDelayMs: n.forcedDelayMs,
        lastOkAt: n.lastOkAt,
        lastLatencyMs: n.lastLatencyMs,
        ewmaLatencyMs: n.ewmaLatencyMs,
        ewmaJitterMs: n.ewmaJitterMs,
        consecutiveFails: n.consecutiveFails,
        lastProbe: { ...n.lastProbe },
      })),
      log: [...this.log],
    };
  }

  start() {
    this.running = true;
  }

  stop() {
    this.running = false;
  }

  reset() {
    this.nowMs = 0;
    this.accMs = 0;
    this.log = [];
    this.nodes = this.nodes.map((n) => ({
      ...n,
      status: "online",
      manualDown: false,
      forcedDelayMs: 0,
      lastOkAt: null,
      lastLatencyMs: null,
      ewmaLatencyMs: Math.max(10, n.baseLatencyMs),
      ewmaJitterMs: 5,
      consecutiveFails: 0,
      lastProbe: {
        timeoutMs: this.cfg.baseTimeoutMs,
        attempts: 0,
        okRegions: 0,
        totalRegions: this.cfg.regions.length,
        latencyMs: null,
      },
    }));
  }

  setConfig(patch: Partial<HeartbeatConfig>) {
    this.cfg = { ...this.cfg, ...patch };
    this.nodes.forEach((n) => {
      n.lastProbe.totalRegions = this.cfg.regions.length;
    });
    this.pushLog({
      t: this.nowMs,
      nodeId: "cluster",
      type: "CONFIG",
      message: "config updated",
    });
  }

  killNode(id: string) {
    const n = this.findNode(id);
    if (!n) return;
    n.manualDown = true;
    n.status = "offline";
    this.pushLog({ t: this.nowMs, nodeId: id, type: "KILL", message: "manual kill" });
  }

  reviveNode(id: string) {
    const n = this.findNode(id);
    if (!n) return;
    n.manualDown = false;
    n.status = "online";
    n.consecutiveFails = 0;
    n.lastOkAt = this.nowMs;
    this.pushLog({ t: this.nowMs, nodeId: id, type: "REVIVE", message: "manual revive" });
  }

  setForcedDelay(id: string, delayMs: number) {
    const n = this.findNode(id);
    if (!n) return;
    n.forcedDelayMs = Math.max(0, delayMs);
  }

  step(deltaMs: number): EngineSnapshot {
    this.nowMs += Math.max(0, deltaMs);
    if (!this.running) return this.getSnapshot();

    this.accMs += Math.max(0, deltaMs);
    while (this.accMs >= this.cfg.intervalMs) {
      this.accMs -= this.cfg.intervalMs;
      this.runHeartbeatCycle();
    }
    return this.getSnapshot();
  }

  tick(): EngineSnapshot {
    return this.step(this.cfg.intervalMs);
  }

  private runHeartbeatCycle() {
    for (const node of this.nodes) {
      if (node.manualDown) {
        node.lastProbe = {
          timeoutMs: this.computeTimeoutMs(node),
          attempts: 0,
          okRegions: 0,
          totalRegions: this.cfg.regions.length,
          latencyMs: null,
        };
        continue;
      }

      const result = this.multiRegionProbe(node);
      node.lastProbe = {
        timeoutMs: result.timeoutMs,
        attempts: result.attempts,
        okRegions: result.okRegions,
        totalRegions: this.cfg.regions.length,
        latencyMs: result.latencyMs,
      };

      if (result.ok) {
        const prevStatus = node.status;
        node.status = "online";
        node.consecutiveFails = 0;
        node.lastOkAt = this.nowMs;
        node.lastLatencyMs = result.latencyMs;
       this.updateTelemetry(node, result.latencyMs ?? result.timeoutMs, true);
        this.pushLog({
          t: this.nowMs,
          nodeId: node.id,
          type: prevStatus === "offline" || prevStatus === "degraded" ? "RECOVERED" : "OK",
          message: `ok latency=${result.latencyMs}ms regions=${result.okRegions}/${this.cfg.regions.length} attempts=${result.attempts}`,
        });
      } else {
        node.consecutiveFails += 1;

        if (node.consecutiveFails === 1) {
          node.status = "degraded";
          this.pushLog({
            t: this.nowMs,
            nodeId: node.id,
            type: "DEGRADED",
            message: `missed timeout=${result.timeoutMs}ms regions=${result.okRegions}/${this.cfg.regions.length}`,
          });
        } else if (node.consecutiveFails >= this.cfg.deadAfterConsecutiveFails) {
          node.status = "offline";
          this.pushLog({
            t: this.nowMs,
            nodeId: node.id,
            type: "OFFLINE",
            message: `declared offline after ${node.consecutiveFails} consecutive misses`,
          });
        } else {
          this.pushLog({
            t: this.nowMs,
            nodeId: node.id,
            type: "TIMEOUT",
            message: `timeout miss regions=${result.okRegions}/${this.cfg.regions.length}`,
          });
        }

        this.updateTelemetry(node, result.latencyMs ?? this.cfg.baseTimeoutMs, false);
      }
    }
  }

  private computeTimeoutMs(node: NodeState): number {
    const base = this.cfg.baseTimeoutMs;
    if (!this.cfg.adaptiveTimeout) return base;

    const dyn = node.ewmaLatencyMs + 3 * node.ewmaJitterMs + 30;
    return Math.round(clamp(Math.max(base, dyn), base, base * 6));
  }

  private multiRegionProbe(node: NodeState): {
    ok: boolean;
    latencyMs: number | null;
    attempts: number;
    okRegions: number;
    timeoutMs: number;
  } {
    const timeoutMs = this.computeTimeoutMs(node);
    const maxAttempts = 1 + this.cfg.retries;

    let lastLatency: number | null = null;
    let lastOkRegions = 0;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const perRegion = this.cfg.regions.map((r) => this.simulateRegionPing(node, r, timeoutMs));
      const okRegions = perRegion.filter((x) => x.ok).length;
      const quorum = Math.floor(this.cfg.regions.length / 2) + 1;

      const ok = okRegions >= quorum;
      lastOkRegions = okRegions;

      const okLatencies = perRegion.filter((x) => x.ok).map((x) => x.latencyMs);
      const latencyMs = okLatencies.length ? Math.round(okLatencies.reduce((a, b) => a + b, 0) / okLatencies.length) : null;
      lastLatency = latencyMs;

      if (ok) {
        return { ok: true, latencyMs: latencyMs ?? timeoutMs, attempts: attempt, okRegions, timeoutMs };
      }

      if (attempt < maxAttempts) {
        const backoff = this.cfg.backoffBaseMs * Math.pow(2, attempt - 1);
        const jitter = Math.round(this.rng() * backoff * 0.35);
        this.nowMs += backoff + jitter;
      }
    }

    return { ok: false, latencyMs: lastLatency, attempts: maxAttempts, okRegions: lastOkRegions, timeoutMs };
  }

  private simulateRegionPing(
    node: NodeState,
    region: RegionConfig,
    timeoutMs: number
  ): { ok: boolean; latencyMs: number } {
    const jitter = this.rng() * region.jitterMs;
    const base = node.baseLatencyMs + region.baseRttMs + node.forcedDelayMs + jitter;

    const lossP = clamp(node.dropRate + region.lossRate, 0, 0.95);
    const okNetwork = this.rng() >= lossP;

    const latencyMs = Math.round(base);
    const ok = okNetwork && latencyMs <= timeoutMs;

    return { ok, latencyMs };
  }

  private updateTelemetry(node: NodeState, sampleLatencyMs: number, ok: boolean) {
    const prevLat = node.ewmaLatencyMs;
    const nextLat = ALPHA * sampleLatencyMs + (1 - ALPHA) * prevLat;
    const jitterSample = Math.abs(sampleLatencyMs - nextLat);
    const nextJitter = ALPHA * jitterSample + (1 - ALPHA) * node.ewmaJitterMs;

    node.ewmaLatencyMs = nextLat;
    node.ewmaJitterMs = nextJitter;

    if (!ok) {
      node.ewmaJitterMs = Math.min(node.ewmaJitterMs * 1.15 + 2, this.cfg.baseTimeoutMs);
    }
  }

  private pushLog(e: HeartbeatEvent) {
    this.log.unshift(e);
    if (this.log.length > this.cfg.maxLog) this.log.length = this.cfg.maxLog;
  }

  private findNode(id: string) {
    return this.nodes.find((n) => n.id === id) ?? null;
  }
}