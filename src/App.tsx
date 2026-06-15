import { useState } from "react";
import "./App.css";

import Task1LoadBalancer from "./pages/Task1LoadBalancer";
import Task2Heartbeat from "./pages/Task2Heartbeat";
import Task3CircuitBreaker from "./pages/Task3CircuitBreaker";
import Task4RateLimiter from "./pages/Task4RateLimiter";
import Task5ApiGateway from "./pages/Task5ApiGateway";
import Task6RetryScheduler from "./pages/Task6RetryScheduler";
type Page = "home" | "task1" | "task2" | "task3" | "task4" | "task5" | "task6";
export default function App() {
  const [page, setPage] = useState<Page>("home");

  if (page === "task1") {
    return (
      <div style={{ padding: 16 }}>
        <button onClick={() => setPage("home")}>← Back</button>
        <Task1LoadBalancer />
      </div>
    );
  }

  if (page === "task2") {
    return (
      <div style={{ padding: 16 }}>
        <button onClick={() => setPage("home")}>← Back</button>
        <Task2Heartbeat />
      </div>
    );
  }

  if (page === "task3") {
    return (
      <div style={{ padding: 16 }}>
        <button onClick={() => setPage("home")}>← Back</button>
        <Task3CircuitBreaker />
      </div>
    );
  }
  if (page === "task4") {
    return (
      <div style={{ padding: 16 }}>
        <button onClick={() => setPage("home")}>← Back</button>
        <Task4RateLimiter />
      </div>
    );
  }

  if (page === "task5") {
    return (
      <div style={{ padding: 16 }}>
        <button onClick={() => setPage("home")}>← Back</button>
        <Task5ApiGateway />
      </div>
    );
  }

  if (page === "task6") {
    return (
      <div style={{ padding: 16 }}>
        <button onClick={() => setPage("home")}>← Back</button>
        <Task6RetryScheduler />
      </div>
    );
  }

  // HOME
  return (
    <div style={{ padding: 20, fontFamily: "system-ui" }}>
      <h1>Distributed Systems — Tasks Demo</h1>
      <p>اختر تاسك للتجربة. (زر Back يرجعك للصفحة الرئيسية)</p>

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 16 }}>
        <button onClick={() => setPage("task1")}>Task 1 — Adaptive Load Balancer</button>
        <button onClick={() => setPage("task2")}>Task 2 — Heartbeat & Probing</button>
        <button onClick={() => setPage("task3")}>Task 3 — Circuit Breaker</button>
        <button onClick={() => setPage("task4")}>Task 4 — Token Bucket Rate Limiter</button>
        <button onClick={() => setPage("task5")}>Task 5 — API Gateway Load Shedding</button>
        <button onClick={() => setPage("task6")}>Task 6 — Retry Backoff & Jitter</button>
      </div>

      <hr style={{ margin: "20px 0" }} />

      <ul>
        <li><b>Task 1:</b>  Burst ×100 + Take offline + Reset</li>
        <li><b>Task 2:</b>  Start/Stop heartbeats + تغيير nodes online/offline</li>
        <li><b>Task 3:</b>  Failure rate + Circuit states (Closed/Open/Half-open)</li>
        <li><b>Task 4:</b> Token Bucket rate limiting + Burst rejection + refill over time</li>
        <li><b>Task 5:</b> API Gateway pipeline + rate limiting + circuit rejection + load shedding</li>
        <li><b>Task 6:</b> Exponential backoff + 15% jitter + thundering herd protection + 30s cap</li>
      </ul>
    </div>
  );
}