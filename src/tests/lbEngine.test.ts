import { describe, expect, it } from 'vitest';
import { LoadBalancerEngine } from '../lib/lbEngine';
import type { NodeMetrics } from '../types';

const SEED = 1337;

function nodes(partial: Array<Partial<NodeMetrics> & { id: string }>): NodeMetrics[] {
    return partial.map(p => ({
        status: 'online',
        cpu: 10,
        connections: 0,
        ...p,
    })) as NodeMetrics[];
}

function engineWith(servers: NodeMetrics[]) {
    return new LoadBalancerEngine(servers, { seed: SEED });
}

describe('round-robin', () => {
    it('cycles sequentially and stably across calls', () => {
        const lb = engineWith(nodes([{ id: 'a' }, { id: 'b' }, { id: 'c' }]));
        const order = Array.from({ length: 6 }, () => lb.route('round-robin').node.id);
        expect(order).toEqual(['a', 'b', 'c', 'a', 'b', 'c']);
    });
});

describe('weighted-round-robin', () => {
    it('distributes proportionally to explicit weights', () => {
        const lb = engineWith(
            nodes([
                { id: 'a', weight: 3 },
                { id: 'b', weight: 1 },
                { id: 'c', weight: 1 },
            ])
        );
        const counts: Record<string, number> = { a: 0, b: 0, c: 0 };
        for (let i = 0; i < 50; i++) counts[lb.route('weighted-round-robin').node.id]++;
        expect(counts).toEqual({ a: 30, b: 10, c: 10 });
    });
});

describe('smooth-round-robin (SWRR)', () => {
    it('follows the canonical nginx SWRR sequence for weights 5/1/1', () => {
        const lb = engineWith(
            nodes([
                { id: 'a', weight: 5 },
                { id: 'b', weight: 1 },
                { id: 'c', weight: 1 },
            ])
        );
        const order = Array.from({ length: 7 }, () => lb.route('smooth-round-robin').node.id);
        expect(order).toEqual(['a', 'a', 'b', 'a', 'c', 'a', 'a']);
    });
});

describe('least-connections', () => {
    it('chooses the node with the fewest connections', () => {
        const lb = engineWith(
            nodes([
                { id: 'a', connections: 10 },
                { id: 'b', connections: 7 },
                { id: 'c', connections: 1 },
            ])
        );
        expect(lb.route('least-connections').node.id).toBe('c');
        expect(lb.route('least-connections').node.id).toBe('c');
    });
});

describe('weighted-least-connections', () => {
    it('chooses smallest connections-per-weight, not raw connections', () => {
        const lb = engineWith(
            nodes([
                { id: 'a', connections: 8, weight: 8 }, // 8/8 = 1.0
                { id: 'b', connections: 3, weight: 1 }, // 3/1 = 3.0
            ])
        );
        expect(lb.route('weighted-least-connections').node.id).toBe('a');
    });
});

describe('consistent-hashing', () => {
    it('maps the same payloadKey to the same node every time', () => {
        const lb = engineWith(nodes([{ id: 'a' }, { id: 'b' }, { id: 'c' }]));
        const first = lb.route('consistent-hashing', 'user-42').node.id;
        for (let i = 0; i < 10; i++) {
            expect(lb.route('consistent-hashing', 'user-42').node.id).toBe(first);
        }

        lb.route('consistent-hashing', 'user-7');
        lb.route('consistent-hashing', 'user-99');
        expect(lb.route('consistent-hashing', 'user-42').node.id).toBe(first);
    });

    it('keeps unaffected keys stable when a node leaves the ring', () => {
        const lb = engineWith(nodes([{ id: 'a' }, { id: 'b' }, { id: 'c' }]));
        const before: Record<string, string> = {};
        for (let i = 0; i < 30; i++) {
            before[`k${i}`] = lb.route('consistent-hashing', `k${i}`).node.id;
        }
        lb.setNodeStatus('c', 'offline');
        let moved = 0;
        for (let i = 0; i < 30; i++) {
            const now = lb.route('consistent-hashing', `k${i}`).node.id;
            if (before[`k${i}`] === 'c') {
                expect(now).not.toBe('c');
            } else if (now !== before[`k${i}`]) {
                moved++;
            }
        }
        expect(moved).toBe(0);
    });
});

describe('health + failover', () => {
    it('never routes to offline nodes and throws 503 when all are down', () => {
        const lb = engineWith(nodes([{ id: 'a' }, { id: 'b' }, { id: 'c' }]));
        lb.setNodeStatus('b', 'offline');
        for (let i = 0; i < 20; i++) {
            expect(lb.route('round-robin').node.id).not.toBe('b');
        }
        lb.setNodeStatus('a', 'offline');
        lb.setNodeStatus('c', 'offline');
        expect(() => lb.route('round-robin')).toThrowError(/^503 Service Unavailable/);
    });
});

describe('performance-based / adaptive-feedback', () => {
    it('performance-based picks the best composite score', () => {
        const lb = engineWith(
            nodes([
                { id: 'slow', latencyMs: 200, cpu: 80, connections: 5 },
                { id: 'fast', latencyMs: 15, cpu: 10, connections: 1 },
            ])
        );
        expect(lb.route('performance-based').node.id).toBe('fast');
    });

    it('adaptive-feedback steers traffic away from overloaded nodes under a burst', () => {
        const lb = engineWith(
            nodes([
                { id: 'slow', latencyMs: 200, cpu: 80 },
                { id: 'fast', latencyMs: 20, cpu: 10 },
            ])
        );
        const counts: Record<string, number> = { slow: 0, fast: 0 };
        for (let i = 0; i < 40; i++) counts[lb.route('adaptive-feedback').node.id]++;
        expect(counts.fast).toBeGreaterThan(counts.slow);
        const t = lb.getTelemetry('fast');
        expect(t).toBeDefined();
        expect(t!.totalRequests).toBeGreaterThan(0);
        expect(t!.ewmaLatencyMs).toBeGreaterThan(0);
    });
});

describe('idle-join-queue', () => {
    it('prefers idle (0-connection) nodes, then falls back to best score', () => {
        const lb = engineWith(
            nodes([
                { id: 'busy', connections: 5, latencyMs: 10 },
                { id: 'idle', connections: 0, latencyMs: 90 },
            ])
        );
        expect(lb.route('idle-join-queue').node.id).toBe('idle');
        expect(lb.route('idle-join-queue').node.id).toBe('busy');
    });
});