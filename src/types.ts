
export type NodeStatus = "online" | "offline" | "degraded";

export type LBAlgo =
    | "round-robin"
    | "smooth-round-robin"
    | "consistent-hashing"
    | "latency-based"
    | "least-connections"
    | "weighted-least-connections"
    | "performance-based"
    | "adaptive-feedback"
    | "weighted-round-robin"
    | "server-mesh"
    | "idle-join-queue";

export interface NodeMetrics {
    id: string;
    name?: string;
    status: NodeStatus;
    cpu: number;
    connections: number;
    url?: string;
    rps?: number;
    latencyMs?: number;
    weight?: number;
}

export interface NodeTelemetry {
    ewmaLatencyMs: number;
    errorRate: number;
    totalRequests: number;
    totalErrors: number;
    lastSeen: number;
}

export interface RouteResult {
    node: NodeMetrics;
    latencyMs: number;
    ok: boolean;
    attempts: number;
}