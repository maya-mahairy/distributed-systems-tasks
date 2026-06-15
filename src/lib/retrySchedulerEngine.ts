export type RetryJobStatus = "SCHEDULED" | "SUCCESS" | "GAVE_UP";

export type AttemptOutcome = "SUCCESS" | "FAILURE";

export interface RetryConfig {
  baseDelayMs: number;
  multiplier: number;
  jitterPercent: number;
  maxDelayMs: number;
  maxRetries: number;
  successRate: number;
  maxEvents: number;
  seed: number;
}

export interface AttemptRecord {
  attempt: number;
  scheduledAtMs: number;
  executedAtMs: number;
  outcome: AttemptOutcome;
  delayMs: number | null;
  jitterMs: number | null;
  nextRunAtMs: number | null;
  reason: string;
}

export interface RetryJob {
  id: string;
  clientId: string;
  status: RetryJobStatus;
  attempt: number;
  createdAtMs: number;
  updatedAtMs: number;
  nextRunAtMs: number | null;
  history: AttemptRecord[];
}

interface InternalRetryJob extends RetryJob {
  forceFail: boolean;
  forceSuccess: boolean;
}

export interface RetryEvent {
  t: number;
  type: "SUBMIT" | "ATTEMPT" | "SCHEDULE" | "SUCCESS" | "GAVE_UP" | "NETWORK" | "RESET" | "CONFIG";
  message: string;
}

export interface RetryCounters {
  submitted: number;
  totalAttempts: number;
  failedAttempts: number;
  scheduledRetries: number;
  succeeded: number;
  gaveUp: number;
}

export interface RetrySnapshot {
  nowMs: number;
  networkUp: boolean;
  config: RetryConfig;
  counters: RetryCounters;
  jobs: RetryJob[];
  events: RetryEvent[];
}

export interface RetrySubmitOptions {
  forceFail?: boolean;
  forceSuccess?: boolean;
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

export class RetrySchedulerEngine {
  private nowMs = 0;
  private networkUp = true;
  private seq = 0;
  private seed: number;
  private cfg: RetryConfig;
  private jobs: InternalRetryJob[] = [];
  private events: RetryEvent[] = [];

  private counters: RetryCounters = {
    submitted: 0,
    totalAttempts: 0,
    failedAttempts: 0,
    scheduledRetries: 0,
    succeeded: 0,
    gaveUp: 0,
  };

  constructor(config?: Partial<RetryConfig>) {
    this.cfg = this.sanitizeConfig({
      baseDelayMs: 500,
      multiplier: 2,
      jitterPercent: 15,
      maxDelayMs: 30000,
      maxRetries: 5,
      successRate: 40,
      maxEvents: 60,
      seed: 12345,
      ...(config ?? {}),
    });

    this.seed = this.cfg.seed;
  }

  getSnapshot(): RetrySnapshot {
    return {
      nowMs: this.nowMs,
      networkUp: this.networkUp,
      config: { ...this.cfg },
      counters: { ...this.counters },
      jobs: this.jobs.map((j) => this.cloneJob(j)),
      events: [...this.events],
    };
  }

  setConfig(config: Partial<RetryConfig>) {
    this.cfg = this.sanitizeConfig({
      ...this.cfg,
      ...config,
    });

    if (config.seed !== undefined) {
      this.seed = this.cfg.seed;
    }

    this.pushEvent("CONFIG", "configuration updated");
  }

  setNetworkUp(up: boolean) {
    this.networkUp = up;
    this.pushEvent("NETWORK", up ? "network recovered" : "network blackout");
  }

  reset() {
    this.nowMs = 0;
    this.seq = 0;
    this.seed = this.cfg.seed;
    this.jobs = [];
    this.events = [];
    this.networkUp = true;

    this.counters = {
      submitted: 0,
      totalAttempts: 0,
      failedAttempts: 0,
      scheduledRetries: 0,
      succeeded: 0,
      gaveUp: 0,
    };

    this.pushEvent("RESET", "retry scheduler reset");
  }

  submit(clientId = "client-1", options: RetrySubmitOptions = {}) {
    const normalizedClient = this.normalizeClientId(clientId);

    const job: InternalRetryJob = {
      id: `req-${++this.seq}`,
      clientId: normalizedClient,
      status: "SCHEDULED",
      attempt: 0,
      createdAtMs: this.nowMs,
      updatedAtMs: this.nowMs,
      nextRunAtMs: this.nowMs,
      history: [],
      forceFail: options.forceFail === true,
      forceSuccess: options.forceSuccess === true,
    };

    this.jobs.unshift(job);
    this.counters.submitted += 1;
    this.pushEvent("SUBMIT", `${job.id} submitted by ${job.clientId}`);

    this.runJob(job);

    return this.cloneJob(job);
  }

  burst(count: number, clientPrefix = "meter", options: RetrySubmitOptions = {}) {
    const safeCount = Math.max(1, Math.floor(count));
    const result: RetryJob[] = [];

    for (let i = 1; i <= safeCount; i++) {
      result.push(this.submit(`${clientPrefix}-${i}`, options));
    }

    return result;
  }

  advance(ms: number) {
    const delta = Math.max(0, ms);
    this.nowMs += delta;

    let guard = 0;

    while (true) {
      const due = this.jobs.filter(
        (j) => j.status === "SCHEDULED" && j.nextRunAtMs !== null && j.nextRunAtMs <= this.nowMs
      );

      if (due.length === 0) break;

      for (const job of due) {
        this.runJob(job);
      }

      guard += due.length;

      if (guard > 10000) break;
    }

    return this.getSnapshot();
  }

  private runJob(job: InternalRetryJob) {
    if (job.status !== "SCHEDULED") return;

    const scheduledAt = job.nextRunAtMs ?? this.nowMs;

    job.attempt += 1;
    job.updatedAtMs = this.nowMs;
    job.nextRunAtMs = null;

    this.counters.totalAttempts += 1;

    const success = this.shouldSucceed(job);

    if (success) {
      job.status = "SUCCESS";
      this.counters.succeeded += 1;

      job.history.push({
        attempt: job.attempt,
        scheduledAtMs: scheduledAt,
        executedAtMs: this.nowMs,
        outcome: "SUCCESS",
        delayMs: null,
        jitterMs: null,
        nextRunAtMs: null,
        reason: "service-response-ok",
      });

      this.pushEvent("SUCCESS", `${job.id} succeeded on attempt ${job.attempt}`);
      return;
    }

    this.counters.failedAttempts += 1;

    const maxAttempts = this.cfg.maxRetries + 1;

    if (job.attempt >= maxAttempts) {
      job.status = "GAVE_UP";
      this.counters.gaveUp += 1;

      job.history.push({
        attempt: job.attempt,
        scheduledAtMs: scheduledAt,
        executedAtMs: this.nowMs,
        outcome: "FAILURE",
        delayMs: null,
        jitterMs: null,
        nextRunAtMs: null,
        reason: "max-retries-reached",
      });

      this.pushEvent("GAVE_UP", `${job.id} stopped after ${job.attempt} attempts`);
      return;
    }

    const retryIndex = job.attempt;
    const delay = this.computeDelay(retryIndex);

    job.status = "SCHEDULED";
    job.nextRunAtMs = this.nowMs + delay.delayMs;
    job.updatedAtMs = this.nowMs;

    this.counters.scheduledRetries += 1;

    job.history.push({
      attempt: job.attempt,
      scheduledAtMs: scheduledAt,
      executedAtMs: this.nowMs,
      outcome: "FAILURE",
      delayMs: delay.delayMs,
      jitterMs: delay.jitterMs,
      nextRunAtMs: job.nextRunAtMs,
      reason: this.networkUp ? "temporary-service-failure" : "network-blackout",
    });

    this.pushEvent(
      "SCHEDULE",
      `${job.id} retry ${retryIndex} scheduled after ${delay.delayMs.toFixed(0)}ms`
    );
  }

  private shouldSucceed(job: InternalRetryJob) {
    if (!this.networkUp) return false;
    if (job.forceFail) return false;
    if (job.forceSuccess) return true;
    return this.nextRandom() < this.cfg.successRate / 100;
  }

  private computeDelay(retryIndex: number) {
    const raw = this.cfg.baseDelayMs * Math.pow(this.cfg.multiplier, Math.max(0, retryIndex - 1));
    const cappedBase = Math.min(raw, this.cfg.maxDelayMs, 30000);
    const jitterRange = cappedBase * (this.cfg.jitterPercent / 100);
    const jitterMs = jitterRange === 0 ? 0 : (this.nextRandom() * 2 - 1) * jitterRange;
    const delayMs = clamp(cappedBase + jitterMs, 1, Math.min(this.cfg.maxDelayMs, 30000));

    return {
      delayMs: Number(delayMs.toFixed(2)),
      jitterMs: Number(jitterMs.toFixed(2)),
    };
  }

  private sanitizeConfig(config: RetryConfig): RetryConfig {
    return {
      baseDelayMs: Math.max(1, Math.floor(config.baseDelayMs)),
      multiplier: Math.max(1, config.multiplier),
      jitterPercent: clamp(config.jitterPercent, 0, 100),
      maxDelayMs: clamp(Math.floor(config.maxDelayMs), 1, 30000),
      maxRetries: clamp(Math.floor(config.maxRetries), 0, 20),
      successRate: clamp(config.successRate, 0, 100),
      maxEvents: Math.max(1, Math.floor(config.maxEvents)),
      seed: Math.max(1, Math.floor(config.seed)),
    };
  }

  private nextRandom() {
    this.seed = (1664525 * this.seed + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private normalizeClientId(clientId: string) {
    const normalized = clientId.trim();
    return normalized.length > 0 ? normalized : "client-1";
  }

  private cloneJob(job: InternalRetryJob): RetryJob {
    return {
      id: job.id,
      clientId: job.clientId,
      status: job.status,
      attempt: job.attempt,
      createdAtMs: job.createdAtMs,
      updatedAtMs: job.updatedAtMs,
      nextRunAtMs: job.nextRunAtMs,
      history: job.history.map((h) => ({ ...h })),
    };
  }

  private pushEvent(type: RetryEvent["type"], message: string) {
    this.events.unshift({ t: this.nowMs, type, message });

    if (this.events.length > this.cfg.maxEvents) {
      this.events.length = this.cfg.maxEvents;
    }
  }
}