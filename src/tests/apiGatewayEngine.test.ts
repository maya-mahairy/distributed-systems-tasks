import { describe, it, expect } from "vitest";
import { ApiGatewayEngine } from "../lib/apiGatewayEngine";

describe("ApiGatewayEngine", () => {
    it("routes a normal request to a healthy backend", () => {
        const e = new ApiGatewayEngine({ bucketCapacity: 10, refillRatePerSecond: 0 });
        const r = e.request("/search-flights");
        expect(r.decision).toBe("ROUTED");
        expect(r.backendId).not.toBeNull();
    });

    it("rate limits when token bucket is empty", () => {
        const e = new ApiGatewayEngine({ bucketCapacity: 2, refillRatePerSecond: 0 });
        e.request("/search-flights");
        e.request("/search-flights");
        const r = e.request("/search-flights");
        expect(r.decision).toBe("RATE_LIMITED");
    });

    it("refills tokens over time", () => {
        const e = new ApiGatewayEngine({ bucketCapacity: 5, refillRatePerSecond: 2 });
        e.burst("/prices", 5);
        expect(e.getSnapshot().tokens).toBe(0);
        e.advance(2000);
        expect(e.getSnapshot().tokens).toBe(4);
    });

    it("opens a route circuit after repeated upstream failures", () => {
        const e = new ApiGatewayEngine({
            bucketCapacity: 20,
            refillRatePerSecond: 0,
            circuitFailureThreshold: 3,
            circuitOpenMs: 5000,
        });

        e.request("/booking", { forceFail: true });
        e.request("/booking", { forceFail: true });
        e.request("/booking", { forceFail: true });

        const r = e.request("/booking");
        expect(r.decision).toBe("CIRCUIT_REJECTED");
    });

    it("closes circuit after cooldown advance", () => {
        const e = new ApiGatewayEngine({
            bucketCapacity: 20,
            refillRatePerSecond: 0,
            circuitFailureThreshold: 2,
            circuitOpenMs: 5000,
        });

        e.request("/booking", { forceFail: true });
        e.request("/booking", { forceFail: true });

        expect(e.request("/booking").decision).toBe("CIRCUIT_REJECTED");

        e.advance(5001);

        expect(e.request("/booking").decision).toBe("ROUTED");
    });

    it("load sheds when gateway concurrency is full", () => {
        const e = new ApiGatewayEngine({ maxConcurrent: 2, bucketCapacity: 10 });
        e.occupy(2);
        const r = e.request("/prices");
        expect(r.decision).toBe("LOAD_SHEDDED");
    });

    it("does not route to offline backends", () => {
        const e = new ApiGatewayEngine({ bucketCapacity: 10 });
        const snap = e.getSnapshot();
        const prices = snap.backends.filter((b) => b.route === "/prices");

        for (const b of prices) {
            e.setBackendStatus(b.id, "offline");
        }

        const r = e.request("/prices");
        expect(r.decision).toBe("LOAD_SHEDDED");
        expect(r.reason).toBe("no-healthy-backend");
    });

    it("burst updates counters correctly", () => {
        const e = new ApiGatewayEngine({ bucketCapacity: 5, refillRatePerSecond: 0 });
        e.burst("/search-flights", 10);
        const snap = e.getSnapshot();
        expect(snap.counters.ROUTED).toBe(5);
        expect(snap.counters.RATE_LIMITED).toBe(5);
        expect(snap.counters.total).toBe(10);
    });



    it("rate limits per client independently", () => {
        const e = new ApiGatewayEngine({ bucketCapacity: 2, refillRatePerSecond: 0 });

        e.request("/search-flights", { clientId: "client-a" });
        e.request("/search-flights", { clientId: "client-a" });
        const blocked = e.request("/search-flights", { clientId: "client-a" });

        const other = e.request("/search-flights", { clientId: "client-b" });

        expect(blocked.decision).toBe("RATE_LIMITED");
        expect(blocked.httpStatus).toBe(429);
        expect(other.decision).toBe("ROUTED");
    });
});