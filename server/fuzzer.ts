import { EventEmitter } from 'node:events';
import { performance } from 'node:perf_hooks';
import {
  buildFuzzCases,
  clampFuzzConfig,
  evaluateFuzzResponse,
  summarizeFuzzResults,
} from '../src/shared/apiFuzzer';
import { buildProfileExtraHeaders } from '../src/shared/rules';
import type {
  BrowserProfile,
  FuzzCaseResult,
  FuzzMutationCase,
  FuzzRunConfig,
  FuzzRunSummary,
} from '../src/shared/types';

export class ApiFuzzRunner extends EventEmitter {
  private localOrigin: string;
  private activeRunId: string | null = null;
  private activeAbortController: AbortController | null = null;
  private latestSummary: FuzzRunSummary | null = null;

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

  public getLatestSummary(): FuzzRunSummary | null {
    return this.latestSummary;
  }

  public stop(): FuzzRunSummary | null {
    if (this.activeAbortController) {
      this.activeAbortController.abort();
    }
    return this.latestSummary;
  }

  public async start(rawConfig: FuzzRunConfig, profile: BrowserProfile): Promise<FuzzRunSummary> {
    if (this.activeRunId) {
      throw new Error('An API fuzz run is already in progress. Stop it before starting a new run.');
    }

    const config = clampFuzzConfig(rawConfig);
    const built = buildFuzzCases(config, this.localOrigin);
    if (!built.valid || !built.normalizedTargetUrl || built.cases.length === 0) {
      throw new Error(built.error || 'No valid fuzz mutation cases were generated.');
    }

    const cases = built.cases;
    const runId = `fuzz-${Date.now()}`;
    const startedAtIso = new Date().toISOString();
    const results: FuzzCaseResult[] = [];
    const controller = new AbortController();

    this.activeRunId = runId;
    this.activeAbortController = controller;

    const initialSummary = summarizeFuzzResults({
      id: runId,
      targetName: config.targetName,
      targetUrl: built.normalizedTargetUrl,
      method: config.method,
      status: 'running',
      startedAt: startedAtIso,
      plannedCases: cases.length,
      results,
    });
    this.latestSummary = initialSummary;
    this.emit('progress', initialSummary);

    let nextIndex = 0;
    let lastEmitPerf = performance.now();

    const maybeEmitProgress = (force = false) => {
      const now = performance.now();
      if (!force && now - lastEmitPerf < 140) return;
      lastEmitPerf = now;
      const snap = summarizeFuzzResults({
        id: runId,
        targetName: config.targetName,
        targetUrl: built.normalizedTargetUrl!,
        method: config.method,
        status: controller.signal.aborted ? 'aborted' : 'running',
        startedAt: startedAtIso,
        plannedCases: cases.length,
        results,
      });
      this.latestSummary = snap;
      this.emit('progress', snap);
    };

    const profileHeaders = buildProfileExtraHeaders(profile);

    const executeOne = async (mutation: FuzzMutationCase): Promise<void> => {
      const reqHeaders: Record<string, string> = {
        ...profileHeaders,
        ...mutation.headers,
      };
      if (profile.userAgent && !reqHeaders['user-agent'] && !reqHeaders['User-Agent']) {
        reqHeaders['User-Agent'] = profile.userAgent;
      }

      const method = mutation.method || 'GET';
      const canHaveBody = method !== 'GET' && method !== 'HEAD';
      const reqStart = performance.now();

      const perReqAbort = new AbortController();
      const timeoutHandle = setTimeout(() => perReqAbort.abort(new Error('Fuzz probe timed out')), config.timeoutMs);
      const onParentAbort = () => perReqAbort.abort(new Error('Aborted by user'));
      controller.signal.addEventListener('abort', onParentAbort, { once: true });

      try {
        const res = await fetch(mutation.url, {
          method,
          headers: reqHeaders,
          body: canHaveBody && mutation.body !== undefined ? mutation.body : undefined,
          signal: perReqAbort.signal,
          redirect: 'follow',
        });
        const buf = await res.arrayBuffer();
        const durationMs = Math.max(1, Math.round(performance.now() - reqStart));
        const snippet = Buffer.from(buf).toString('utf8', 0, Math.min(buf.byteLength, 1600));
        const evaluated = evaluateFuzzResponse({
          mutation,
          status: res.status,
          durationMs,
          sizeBytes: buf.byteLength,
          responseSnippet: snippet,
        });
        results.push({
          ...evaluated,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        const durationMs = Math.max(1, Math.round(performance.now() - reqStart));
        const evaluated = evaluateFuzzResponse({
          mutation,
          status: 0,
          durationMs,
          sizeBytes: 0,
          responseSnippet: '',
          error: err instanceof Error ? err.message : 'Network error',
        });
        results.push({
          ...evaluated,
          timestamp: new Date().toISOString(),
        });
      } finally {
        clearTimeout(timeoutHandle);
        controller.signal.removeEventListener('abort', onParentAbort);
      }

      maybeEmitProgress(false);
    };

    const worker = async (): Promise<void> => {
      while (!controller.signal.aborted) {
        const idx = nextIndex++;
        const fuzzCase = cases[idx];
        if (!fuzzCase) break;
        await executeOne(fuzzCase);
      }
    };

    const workerCount = Math.min(config.concurrency, cases.length);
    void (async () => {
      try {
        await Promise.all(Array.from({ length: workerCount }, () => worker()));
      } finally {
        const finalSummary = summarizeFuzzResults({
          id: runId,
          targetName: config.targetName,
          targetUrl: built.normalizedTargetUrl!,
          method: config.method,
          status: controller.signal.aborted ? 'aborted' : 'completed',
          startedAt: startedAtIso,
          endedAt: new Date().toISOString(),
          plannedCases: cases.length,
          results,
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
