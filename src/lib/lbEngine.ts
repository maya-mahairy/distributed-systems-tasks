import type { LBAlgo, NodeMetrics, NodeTelemetry, RouteResult } from '../types';

export interface EngineOptions {
    seed?: number;
    virtualNodes?: number;
    now?: () => number;
}

const EWMA_ALPHA = 0.3;
const DEFAULT_LATENCY_MS = 50;
const MESH_MAX_ATTEMPTS = 3;
const MESH_BASE_BACKOFF_MS = 10;

export function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a |= 0;
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function fnv1a(str: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
}

interface RingEntry {
    degree: number;
    tie: number;
    nodeId: string;
}

export class LoadBalancerEngine {
    private servers: NodeMetrics[];
    private telemetry = new Map<string, NodeTelemetry>();
    private rng: () => number;
    private clock: () => number;
    private readonly vnodes: number;

    private rrCounter = 0;
    private wrrCounter = 0;
    private swrrCurrent = new Map<string, number>();
    private ring: RingEntry[] = [];
    private ringKey = '';

    constructor(initialServers: NodeMetrics[], opts: EngineOptions = {}) {
        this.servers = initialServers.map(s => ({ ...s }));
        this.rng = mulberry32(opts.seed ?? Date.now());
        this.clock = opts.now ?? (() => Date.now());
        this.vnodes = Math.max(1, opts.virtualNodes ?? 40);
    }


    getServers(): NodeMetrics[] {
        return this.servers.map(s => ({ ...s }));
    }

    getTelemetry(nodeId: string): NodeTelemetry | undefined {
        const t = this.telemetry.get(nodeId);
        return t ? { ...t } : undefined;
    }

    getAllTelemetry(): Record<string, NodeTelemetry> {
        const out: Record<string, NodeTelemetry> = {};
        for (const [id, t] of this.telemetry) out[id] = { ...t };
        return out;
    }

    setNodeStatus(nodeId: string, status: NodeMetrics['status']): NodeMetrics | null {
        const node = this.servers.find(s => s.id === nodeId);
        if (!node) return null;
        node.status = status;
        return { ...node };
    }

    toggleNode(nodeId: string): NodeMetrics | null {
        const node = this.servers.find(s => s.id === nodeId);
        if (!node) return null;
        node.status = node.status === 'online' ? 'offline' : 'online';
        return { ...node };
    }

    reset(): void {
        for (const s of this.servers) s.connections = 0;
        this.telemetry.clear();
        this.rrCounter = 0;
        this.wrrCounter = 0;
        this.swrrCurrent.clear();
        this.ring = [];
        this.ringKey = '';
    }


    route(strategy: LBAlgo, payloadKey = 'default_user'): RouteResult {
        const healthy = this.servers.filter(s => s.status === 'online');
        if (healthy.length === 0) {
            throw new Error('503 Service Unavailable: All downstream replicas are offline.');
        }

        if (strategy === 'server-mesh') return this.routeMesh(healthy);

        const target = this.pick(strategy, healthy, payloadKey);
        const { latencyMs, ok } = this.simulateRequest(target);
        this.recordTelemetry(target.id, latencyMs, ok);
        target.connections += 1;
        return { node: { ...target }, latencyMs, ok, attempts: 1 };
    }


    private pick(strategy: LBAlgo, healthy: NodeMetrics[], payloadKey: string): NodeMetrics {
        switch (strategy) {
            case 'round-robin': {
                const target = healthy[this.rrCounter % healthy.length];
                this.rrCounter += 1;
                return target;
            }

            case 'weighted-round-robin': {
                const weights = healthy.map(s => this.weightOf(s));
                const total = weights.reduce((a, b) => a + b, 0);
                const pos = this.wrrCounter % total;
                this.wrrCounter += 1;
                let acc = 0;
                for (let i = 0; i < healthy.length; i++) {
                    acc += weights[i];
                    if (pos < acc) return healthy[i];
                }
                return healthy[healthy.length - 1];
            }

            case 'smooth-round-robin': {

                let total = 0;
                for (const s of healthy) {
                    const w = this.weightOf(s);
                    total += w;
                    this.swrrCurrent.set(s.id, (this.swrrCurrent.get(s.id) ?? 0) + w);
                }
                let best = healthy[0];
                for (const s of healthy) {
                    if ((this.swrrCurrent.get(s.id) ?? 0) > (this.swrrCurrent.get(best.id) ?? 0)) best = s;
                }
                this.swrrCurrent.set(best.id, (this.swrrCurrent.get(best.id) ?? 0) - total);
                return best;
            }

            case 'least-connections':
                return healthy.reduce((a, b) => (b.connections < a.connections ? b : a));

            case 'weighted-least-connections':

                return healthy.reduce((a, b) =>
                    b.connections / this.weightOf(b) < a.connections / this.weightOf(a) ? b : a
                );

            case 'latency-based':
                return healthy.reduce((a, b) =>
                    this.effectiveLatency(b) < this.effectiveLatency(a) ? b : a
                );

            case 'consistent-hashing': {
                this.buildRing(healthy);
                const degree = fnv1a(payloadKey) % 360;

                const entry = this.ring.find(e => e.degree >= degree) ?? this.ring[0];
                return healthy.find(s => s.id === entry.nodeId) ?? healthy[0];
            }

            case 'performance-based':
                return healthy.reduce((a, b) =>
                    this.performanceScore(b) < this.performanceScore(a) ? b : a
                );

            case 'adaptive-feedback': {

                const avgLat =
                    healthy.reduce((sum, s) => sum + this.effectiveLatency(s), 0) / healthy.length;
                const avgConn =
                    healthy.reduce((sum, s) => sum + s.connections, 0) / healthy.length;
                const score = (s: NodeMetrics) => {
                    const t = this.telemetry.get(s.id);
                    const lat = this.effectiveLatency(s);
                    let sc = lat * (1 + (t?.errorRate ?? 0) * 2);
                    sc *= 1 + Math.max(0, s.connections - avgConn) * 0.1;
                    if (lat > avgLat * 1.25) sc *= 1.5;
                    return sc;
                };
                return healthy.reduce((a, b) => (score(b) < score(a) ? b : a));
            }

            case 'idle-join-queue': {

                const idle = healthy.filter(s => s.connections === 0);
                if (idle.length > 0) return idle[0];
                return healthy.reduce((a, b) =>
                    this.performanceScore(b) < this.performanceScore(a) ? b : a
                );
            }

            case 'server-mesh':

                return healthy[0];

            default: {

                const _exhaustive: never = strategy;
                return _exhaustive;
            }
        }
    }


    private routeMesh(healthy: NodeMetrics[]): RouteResult {
        const ordered = [...healthy].sort(
            (a, b) => this.effectiveLatency(a) - this.effectiveLatency(b)
        );
        const maxAttempts = Math.min(MESH_MAX_ATTEMPTS, ordered.length);
        let backoff = MESH_BASE_BACKOFF_MS;
        let last: RouteResult | null = null;

        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
            const candidate = ordered[attempt - 1];
            const { latencyMs, ok } = this.simulateRequest(candidate);

            const observed = latencyMs + (attempt - 1) * backoff;
            this.recordTelemetry(candidate.id, observed, ok);
            last = { node: { ...candidate }, latencyMs: observed, ok, attempts: attempt };
            if (ok) {
                candidate.connections += 1;
                return last;
            }
            backoff *= 2;
        }


        const fallback = ordered[maxAttempts - 1];
        fallback.connections += 1;
        return last as RouteResult;
    }


    private weightOf(s: NodeMetrics): number {
        if (typeof s.weight === 'number' && s.weight > 0) return s.weight;
        return Math.max(1, Math.round(s.cpu / 10) || 1);
    }

    private effectiveLatency(s: NodeMetrics): number {
        const t = this.telemetry.get(s.id);
        if (t && t.totalRequests > 0) return t.ewmaLatencyMs;
        return s.latencyMs ?? DEFAULT_LATENCY_MS;
    }

    private performanceScore(s: NodeMetrics): number {
        const t = this.telemetry.get(s.id);
        return (
            0.45 * (this.effectiveLatency(s) / 100) +
            0.25 * (t?.errorRate ?? 0) +
            0.2 * (s.connections / 10) +
            0.1 * (s.cpu / 100)
        );
    }

    private simulateRequest(s: NodeMetrics): { latencyMs: number; ok: boolean } {
        const base = (s.latencyMs ?? 40) + s.cpu * 0.4 + s.connections * 1.5;
        const jitter = this.rng() * 20;
        const latencyMs = Math.round(base + jitter);
        const t = this.telemetry.get(s.id);
        const pError = Math.min(
            0.5,
            0.02 + (s.cpu / 100) * 0.1 + (t?.errorRate ?? 0) * 0.3
        );
        const ok = this.rng() >= pError;
        return { latencyMs, ok };
    }

    private recordTelemetry(nodeId: string, latencyMs: number, ok: boolean): void {
        const prev = this.telemetry.get(nodeId);
        const errSample = ok ? 0 : 1;
        if (!prev || prev.totalRequests === 0) {
            this.telemetry.set(nodeId, {
                ewmaLatencyMs: latencyMs,
                errorRate: errSample,
                totalRequests: 1,
                totalErrors: errSample,
                lastSeen: this.clock(),
            });
            return;
        }
        this.telemetry.set(nodeId, {
            ewmaLatencyMs: EWMA_ALPHA * latencyMs + (1 - EWMA_ALPHA) * prev.ewmaLatencyMs,
            errorRate: EWMA_ALPHA * errSample + (1 - EWMA_ALPHA) * prev.errorRate,
            totalRequests: prev.totalRequests + 1,
            totalErrors: prev.totalErrors + errSample,
            lastSeen: this.clock(),
        });
    }

    private buildRing(healthy: NodeMetrics[]): void {
        const key = healthy.map(s => s.id).sort().join('|');
        if (key === this.ringKey && this.ring.length > 0) return;
        const ring: RingEntry[] = [];
        for (const s of healthy) {
            for (let v = 0; v < this.vnodes; v++) {
                const h = fnv1a(`${s.id}#vn${v}`);
                ring.push({ degree: h % 360, tie: h, nodeId: s.id });
            }
        }
        ring.sort((a, b) => a.degree - b.degree || a.tie - b.tie);
        this.ring = ring;
        this.ringKey = key;
    }
}