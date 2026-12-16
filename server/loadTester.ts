import { EventEmitter } from 'node:events';
import { performance } from 'node:perf_hooks';
import {
  clampLoadTestConfig,
  computeWorkerStartDelayMs,
  sanitizeReplayHeaders,
  summarizeLoadTestSamples,
  validateLoadTestTargetUrl,
} from '../src/shared/loadTest';
import { buildProfileExtraHeaders } from '../src/shared/rules';
import type {
  BrowserProfile,
  LoadTestConfig,
  LoadTestRequestTarget,
  LoadTestRunSummary,
  LoadTestSample,
} from '../src/shared/types';

export class LoadTestRunner extends EventEmitter {
  private localOrigin: string;
  private activeRunId: string | null = null;
  private activeAbortController: AbortController | null = null;
  private latestSummary: LoadTestRunSummary | null = null;

  constructor(localOrigin: string) {
    super();
    this.localOrigin = localOrigin;
  }

  public setLocalOrigin(origin: string): void {
    this.localOrigin = origin;
  }

  public isRunning(): boolean {
    return this.activeRunId !== null;
  }

  public getLatestSummary(): LoadTestRunSummary | null {
    return this.latestSummary;
  }

  public stop(): LoadTestRunSummary | null {
    if (this.activeAbortController) {
      this.activeAbortController.abort();
    }
    return this.latestSummary;
  }

  public async start(rawConfig: LoadTestConfig, profile: BrowserProfile): Promise<LoadTestRunSummary> {
    if (this.activeRunId) {
      throw new Error('A load test run is already in progress. Stop it before starting a new run.');
    }

    const config = clampLoadTestConfig(rawConfig);
    const rampUpSec = config.rampUpSec ?? 0;
    const enabledTargets: LoadTestRequestTarget[] = [];

    for (const t of config.targets || []) {
      if (!t.enabled) continue;
      const check = validateLoadTestTargetUrl(t.url, this.localOrigin);
      if (!check.valid || !check.normalizedUrl) {
        throw new Error(`Invalid replay target "${t.url}": ${check.error}`);
      }
      enabledTargets.push({
        ...t,
        method: (t.method || 'GET').toUpperCase(),
        url: check.normalizedUrl,
        headers: sanitizeReplayHeaders(t.headers),
      });
    }

    if (enabledTargets.length === 0) {
      throw new Error('Enable or add at least one valid HTTP request target before starting.');
    }

    const runId = `lt-${Date.now()}`;
    const startedAtMs = Date.now();
    const startedAtIso = new Date(startedAtMs).toISOString();
    const startedPerf = performance.now();
    const samples: LoadTestSample[] = [];
    const controller = new AbortController();

    this.activeRunId = runId;
    this.activeAbortController = controller;

    const workerCount = Math.min(config.concurrency, config.totalRequests);
    let liveActiveWorkers = rampUpSec > 0 ? 1 : workerCount;

    const initialSummary = summarizeLoadTestSamples({
      id: runId,
      suiteName: config.suiteName,
      status: 'running',
      startedAt: startedAtIso,
      startedAtMs,
      elapsedMs: 1,
      concurrency: config.concurrency,
      rampUpSec,
      activeWorkers: liveActiveWorkers,
      plannedRequests: config.totalRequests,
      samples,
    });
    this.latestSummary = initialSummary;
    this.emit('progress', initialSummary);

    let nextIndex = 0;
    let lastEmitPerf = performance.now();

    const maybeEmitProgress = (force = false) => {
      const now = performance.now();
      if (!force && now - lastEmitPerf < 180) return;
      lastEmitPerf = now;
      const snap = summarizeLoadTestSamples({
        id: runId,
        suiteName: config.suiteName,
        status: controller.signal.aborted ? 'aborted' : 'running',
        startedAt: startedAtIso,
        startedAtMs,
        elapsedMs: now - startedPerf,
        concurrency: config.concurrency,
        rampUpSec,
        activeWorkers: liveActiveWorkers,
        plannedRequests: config.totalRequests,
        samples,
      });
      this.latestSummary = snap;
      this.emit('progress', snap);
    };

    const profileHeaders = config.respectProfileHeaders ? buildProfileExtraHeaders(profile) : {};

    const executeOne = async (seq: number): Promise<void> => {
      const target = enabledTargets[seq % enabledTargets.length];
      if (!target) return;
      const reqHeaders: Record<string, string> = {
        ...profileHeaders,
        ...target.headers,
      };
      if (config.respectProfileHeaders && profile.userAgent && !reqHeaders['user-agent'] && !reqHeaders['User-Agent']) {
        reqHeaders['User-Agent'] = profile.userAgent;
      }

      const method = target.method || 'GET';
      const canHaveBody = method !== 'GET' && method !== 'HEAD';
      const reqStart = performance.now();

      const perReqAbort = new AbortController();
      const timeoutHandle = setTimeout(() => perReqAbort.abort(new Error('Request timed out')), config.timeoutMs);
      const onParentAbort = () => perReqAbort.abort(new Error('Aborted by user'));
      controller.signal.addEventListener('abort', onParentAbort, { once: true });

      try {
        const res = await fetch(target.url, {
          method,
          headers: reqHeaders,
          body: canHaveBody && target.body ? target.body : undefined,
          signal: perReqAbort.signal,
          redirect: 'follow',
        });
        const buf = await res.arrayBuffer();
        const finishedPerf = performance.now();
        const durationMs = Math.max(1, Math.round(finishedPerf - reqStart));
        samples.push({
          seq: seq + 1,
          timestamp: new Date().toISOString(),
          elapsedMs: Math.max(0, Math.round(finishedPerf - startedPerf)),
          targetId: target.id,
          method,
          url: target.url,
          status: res.status,
          durationMs,
          sizeBytes: buf.byteLength,
          rateLimited: res.status === 429,
          retryAfter: res.headers.get('retry-after') || undefined,
        });
      } catch (err) {
        const finishedPerf = performance.now();
        const durationMs = Math.max(1, Math.round(finishedPerf - reqStart));
        samples.push({
          seq: seq + 1,
          timestamp: new Date().toISOString(),
          elapsedMs: Math.max(0, Math.round(finishedPerf - startedPerf)),
          targetId: target.id,
          method,
          url: target.url,
          status: 0,
          durationMs,
          sizeBytes: 0,
          rateLimited: false,
          error: err instanceof Error ? err.message : 'Network error',
        });
      } finally {
        clearTimeout(timeoutHandle);
        controller.signal.removeEventListener('abort', onParentAbort);
      }

      maybeEmitProgress(false);
    };

    const rampController = new AbortController();

    const abortableDelay = (ms: number, extraSignal?: AbortSignal): Promise<void> =>
      new Promise((resolve) => {
        if (ms <= 0 || controller.signal.aborted || extraSignal?.aborted) {
          resolve();
          return;
        }
        const onAbort = () => {
          clearTimeout(timer);
          controller.signal.removeEventListener('abort', onAbort);
          extraSignal?.removeEventListener('abort', onAbort);
          resolve();
        };
        const timer = setTimeout(() => {
          controller.signal.removeEventListener('abort', onAbort);
          extraSignal?.removeEventListener('abort', onAbort);
          resolve();
        }, ms);
        controller.signal.addEventListener('abort', onAbort, { once: true });
        extraSignal?.addEventListener('abort', onAbort, { once: true });
      });

    // Reset before launching so worker counter reflects exact live workers
    liveActiveWorkers = 0;

    const worker = async (workerIndex: number): Promise<void> => {
      const startDelayMs = computeWorkerStartDelayMs(workerIndex, workerCount, rampUpSec);
      if (startDelayMs > 0) {
        await abortableDelay(startDelayMs, rampController.signal);
      }
      if (controller.signal.aborted || nextIndex >= config.totalRequests) {
        return;
      }

      liveActiveWorkers++;
      maybeEmitProgress(false);

      try {
        while (!controller.signal.aborted) {
          const seq = nextIndex++;
          if (seq >= config.totalRequests) {
            if (!rampController.signal.aborted) rampController.abort();
            break;
          }
          if (nextIndex >= config.totalRequests && !rampController.signal.aborted) {
            rampController.abort();
          }
          await executeOne(seq);
          if (config.delayBetweenRequestsMs > 0 && !controller.signal.aborted && nextIndex < config.totalRequests) {
            await abortableDelay(config.delayBetweenRequestsMs);
          }
        }
      } finally {
        liveActiveWorkers = Math.max(0, liveActiveWorkers - 1);
      }
    };

    // Heartbeat keeps live ramp-up timer, active worker count, and live charts ticking smoothly
    const heartbeat = setInterval(() => {
      if (this.activeRunId === runId && !controller.signal.aborted) {
        maybeEmitProgress(true);
      }
    }, 250);

    void (async () => {
      try {
        await Promise.all(Array.from({ length: workerCount }, (_, idx) => worker(idx)));
      } finally {
        clearInterval(heartbeat);
        if (!rampController.signal.aborted) rampController.abort();
        const endedPerf = performance.now();
        const finalSummary = summarizeLoadTestSamples({
          id: runId,
          suiteName: config.suiteName,
          status: controller.signal.aborted ? 'aborted' : 'completed',
          startedAt: startedAtIso,
          startedAtMs,
          endedAt: new Date().toISOString(),
          elapsedMs: endedPerf - startedPerf,
          concurrency: config.concurrency,
          rampUpSec,
          activeWorkers: 0,
          plannedRequests: config.totalRequests,
          samples,
        });
        this.latestSummary = finalSummary;
        this.activeRunId = null;
        this.activeAbortController = null;
        this.emit('progress', finalSummary);
        this.emit('finished', finalSummary);
      }
    })();

    return initialSummary;
  }
}
