import { EventEmitter } from 'node:events';
import { performance } from 'node:perf_hooks';
import {
  clampLoadTestConfig,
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
    const startedAtIso = new Date().toISOString();
    const startedPerf = performance.now();
    const samples: LoadTestSample[] = [];
    const controller = new AbortController();

    this.activeRunId = runId;
    this.activeAbortController = controller;

    const initialSummary = summarizeLoadTestSamples({
      id: runId,
      suiteName: config.suiteName,
      status: 'running',
      startedAt: startedAtIso,
      elapsedMs: 1,
      concurrency: config.concurrency,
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
        elapsedMs: now - startedPerf,
        concurrency: config.concurrency,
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
        const durationMs = Math.max(1, Math.round(performance.now() - reqStart));
        samples.push({
          seq: seq + 1,
          timestamp: new Date().toISOString(),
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
        const durationMs = Math.max(1, Math.round(performance.now() - reqStart));
        samples.push({
          seq: seq + 1,
          timestamp: new Date().toISOString(),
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

    const abortableDelay = (ms: number): Promise<void> =>
      new Promise((resolve) => {
        if (controller.signal.aborted) {
          resolve();
          return;
        }
        const onAbort = () => {
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(() => {
          controller.signal.removeEventListener('abort', onAbort);
          resolve();
        }, ms);
        controller.signal.addEventListener('abort', onAbort, { once: true });
      });

    const worker = async (): Promise<void> => {
      while (!controller.signal.aborted) {
        const seq = nextIndex++;
        if (seq >= config.totalRequests) break;
        await executeOne(seq);
        if (config.delayBetweenRequestsMs > 0 && !controller.signal.aborted && nextIndex < config.totalRequests) {
          await abortableDelay(config.delayBetweenRequestsMs);
        }
      }
    };

    const workerCount = Math.min(config.concurrency, config.totalRequests);
    void (async () => {
      try {
        await Promise.all(Array.from({ length: workerCount }, () => worker()));
      } finally {
        const endedPerf = performance.now();
        const finalSummary = summarizeLoadTestSamples({
          id: runId,
          suiteName: config.suiteName,
          status: controller.signal.aborted ? 'aborted' : 'completed',
          startedAt: startedAtIso,
          endedAt: new Date().toISOString(),
          elapsedMs: endedPerf - startedPerf,
          concurrency: config.concurrency,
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
