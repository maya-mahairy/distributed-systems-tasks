# Distributed Systems Tasks Demo

This project is a React + TypeScript + Vite simulation project for multiple Distributed Systems / System Design concepts.  
It contains six interactive tasks that demonstrate routing, load balancing, heartbeat probing, circuit breaking, rate limiting, API gateway behavior, and retry scheduling with jitter.

## Project Goal

The goal of this project is to provide practical visual simulations for important distributed systems patterns.  
Each task includes a dedicated UI, isolated logic engine, and automated tests using Vitest.

## Implemented Tasks

### Task 1 — Adaptive Frontend Load Balancer Logic

This task simulates an adaptive frontend load balancer that routes client requests across multiple server nodes.

Implemented concepts:

- Load Balancing
- Routing Algorithms
- Telemetry-based Feedback
- Failover
- Consistent Hashing
- Adaptive Score Routing

Main features:

- Multiple routing strategies
- Server telemetry tracking
- Offline/online node control
- Burst traffic simulation
- Distribution counters
- Automated tests

---

### Task 2 — Resilient Microservice Heartbeat & Probing Monitor

This task simulates a heartbeat monitor for microservices across multiple regions.

Implemented concepts:

- Heartbeat Keep-Alive
- Ping-Pong Probing
- Adaptive Timeout
- Multi-Region Probing
- Failure Detection

Main features:

- Periodic heartbeat checks
- Online / Degraded / Offline states
- Artificial delay simulation
- Kill and revive nodes
- Regional probe status
- Automated tests

---

### Task 3 — Fault-Tolerant Client Interceptor Service

This task simulates a client-side resiliency layer using a Circuit Breaker pattern.

Implemented concepts:

- Circuit Breaker
- Client-Side Resiliency
- Fallback Policies
- Failover Behavior

Main states:

- CLOSED
- OPEN
- HALF_OPEN

Main features:

- Failure threshold detection
- Open circuit rejection
- Fallback response support
- Cooldown and half-open probes
- Recent decisions table
- Automated tests

---

### Task 4 — Token Bucket Rate Limiter

This task simulates a token bucket rate limiter.

Implemented concepts:

- Token Bucket Rate Limiting
- Request Budgeting
- Burst Rejection
- Refill Over Time

Main features:

- Configurable bucket capacity
- Configurable refill rate
- Request cost
- Burst request simulation
- Allowed and rejected counters
- Automated tests

---

### Task 5 — API Gateway / Ingress Rate Controller

This task simulates an API Gateway / Nginx-style ingress controller.

Implemented concepts:

- API Gateway Patterns
- Ingress Routing
- Per-Client Token Bucket
- Load Shedding
- Circuit Rejection
- HTTP Status Simulation

Main features:

- Client / IP based rate limiting
- HTTP 200, 429, 503, and 502 decisions
- Backend routing
- Backend online/offline control
- Gateway overload simulation
- Client buckets table
- Recent gateway decisions
- Automated tests

Example behavior:

- shopper-1 request 1 → HTTP 200 ROUTED
- shopper-1 request 2 → HTTP 200 ROUTED
- shopper-1 request 3 → HTTP 429 RATE_LIMITED
- shopper-2 request 1 → HTTP 200 ROUTED

---

### Task 6 — Client Jittered Backoff & Jitter Lock Shield

This task simulates retry scheduling using exponential backoff and jitter.

Implemented concepts:

- Exponential Backoff
- Jitter
- Thundering Herd Protection
- Retry Queue
- Network Blackout / Recovery
- Max Retry Limit

Main features:

- Network UP / DOWN simulation
- Backoff delay growth
- 15% jitter distribution
- Maximum delay cap at 30000ms
- Scheduled retry queue
- Completed and abandoned jobs
- Automated tests

## Tech Stack

- React
- TypeScript
- Vite
- Vitest
- CSS

## How to Run

Install dependencies:

```bash
npm install