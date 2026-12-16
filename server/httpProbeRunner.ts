import { performance } from 'node:perf_hooks';
import { buildProfileExtraHeaders } from '../src/shared/rules';
import type { BrowserProfile } from '../src/shared/types';

export interface TimedHttpProbeOptions {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
  timeoutMs: number;
  timeoutMessage?: string;
  parentSignal: AbortSignal;
  maxTextSnippetBytes?: number;
  fetchImpl?: typeof fetch;
}

export interface TimedHttpProbeResult {
  status: number;
  durationMs: number;
  finishedPerf: number;
  sizeBytes: number;
  retryAfter?: string;
  responseSnippet?: string;
  error?: string;
}

/**
 * Sleeps for `ms` milliseconds, resolving immediately if any provided AbortSignal fires.
 * Guarantees timer and event listener cleanup on both completion and abort.
 */
export function abortableDelay(
  ms: number,
  signals: Array<AbortSignal | undefined>,
): Promise<void> {
  const activeSignals = signals.filter((s): s is AbortSignal => Boolean(s));
  if (ms <= 0 || activeSignals.some((s) => s.aborted)) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const cleanup = () => {
      for (const sig of activeSignals) {
        sig.removeEventListener('abort', onAbort);
      }
    };
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      resolve();
    };
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    for (const sig of activeSignals) {
      sig.addEventListener('abort', onAbort, { once: true });
    }
  });
}

/**
 * Merges browser profile extra headers, per-request headers, and fallback User-Agent.
 */
export function buildProbeRequestHeaders(params: {
  profile: BrowserProfile;
  respectProfileHeaders: boolean;
  targetHeaders?: Record<string, string>;
}): Record<string, string> {
  const profileHeaders = params.respectProfileHeaders
    ? buildProfileExtraHeaders(params.profile)
    : {};
  const merged: Record<string, string> = {
    ...profileHeaders,
    ...(params.targetHeaders || {}),
  };
  const hasExplicitUserAgent = Object.keys(merged).some((k) => k.toLowerCase() === 'user-agent');
  if (params.respectProfileHeaders && params.profile.userAgent && !hasExplicitUserAgent) {
    merged['User-Agent'] = params.profile.userAgent;
  }
  return merged;
}

/**
 * Executes a single timed HTTP request with a composed per-request timeout and parent AbortSignal.
 * Always cleans up timers and abort listeners even on network failure or abort.
 */
export async function executeTimedHttpRequest(
  options: TimedHttpProbeOptions,
): Promise<TimedHttpProbeResult> {
  const method = (options.method || 'GET').toUpperCase();
  const canHaveBody = method !== 'GET' && method !== 'HEAD';
  const reqStart = performance.now();
  if (options.parentSignal.aborted) {
    return {
      status: 0,
      durationMs: 1,
      finishedPerf: reqStart,
      sizeBytes: 0,
      responseSnippet: '',
      error: 'Aborted by user',
    };
  }
  const fetchFn = options.fetchImpl ?? fetch;

  const perReqAbort = new AbortController();
  const timeoutHandle = setTimeout(
    () => perReqAbort.abort(new Error(options.timeoutMessage || 'Request timed out')),
    options.timeoutMs,
  );
  const onParentAbort = () => perReqAbort.abort(new Error('Aborted by user'));
  options.parentSignal.addEventListener('abort', onParentAbort, { once: true });

  try {
    const res = await fetchFn(options.url, {
      method,
      headers: options.headers,
      body: canHaveBody && options.body !== undefined ? options.body : undefined,
      signal: perReqAbort.signal,
      redirect: 'follow',
    });
    const buf = await res.arrayBuffer();
    const finishedPerf = performance.now();
    const durationMs = Math.max(1, Math.round(finishedPerf - reqStart));
    const responseSnippet =
      options.maxTextSnippetBytes && options.maxTextSnippetBytes > 0
        ? Buffer.from(buf).toString('utf8', 0, Math.min(buf.byteLength, options.maxTextSnippetBytes))
        : undefined;
    return {
      status: res.status,
      durationMs,
      finishedPerf,
      sizeBytes: buf.byteLength,
      retryAfter: res.headers.get('retry-after') || undefined,
      responseSnippet,
    };
  } catch (err) {
    const finishedPerf = performance.now();
    const durationMs = Math.max(1, Math.round(finishedPerf - reqStart));
    return {
      status: 0,
      durationMs,
      finishedPerf,
      sizeBytes: 0,
      responseSnippet: '',
      error: err instanceof Error ? err.message : 'Network error',
    };
  } finally {
    clearTimeout(timeoutHandle);
    options.parentSignal.removeEventListener('abort', onParentAbort);
  }
}
