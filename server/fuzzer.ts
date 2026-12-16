import { EventEmitter } from 'node:events';
import { performance } from 'node:perf_hooks';
import {
  buildFuzzCases,
  clampFuzzConfig,
  evaluateFuzzResponse,
  summarizeFuzzResults,
} from '../src/shared/apiFuzzer';
import type {
  BrowserProfile,
  FuzzCaseResult,
  FuzzMutationCase,
  FuzzRunConfig,
  FuzzRunSummary,
} from '../src/shared/types';
import { buildProbeRequestHeaders, executeTimedHttpRequest } from './httpProbeRunner';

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

    const executeOne = async (mutation: FuzzMutationCase): Promise<void> => {
      const reqHeaders = buildProbeRequestHeaders({
        profile,
        respectProfileHeaders: true,
        targetHeaders: mutation.headers,
      });

      const outcome = await executeTimedHttpRequest({
        url: mutation.url,
        method: mutation.method || 'GET',
        headers: reqHeaders,
        body: mutation.body,
        timeoutMs: config.timeoutMs,
        timeoutMessage: 'Fuzz probe timed out',
        parentSignal: controller.signal,
        maxTextSnippetBytes: 1600,
      });

      const evaluated = evaluateFuzzResponse({
        mutation,
        status: outcome.status,
        durationMs: outcome.durationMs,
        sizeBytes: outcome.sizeBytes,
        responseSnippet: outcome.responseSnippet ?? '',
        ...(outcome.error ? { error: outcome.error } : {}),
      });
      results.push({
        ...evaluated,
        timestamp: new Date().toISOString(),
      });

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
