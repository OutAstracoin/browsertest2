import {
  DEFAULT_CONSOLE_EVAL_TIMEOUT_MS,
  formatCdpEvaluation,
  truncateConsoleOutput,
  type CdpExceptionDetailsLike,
  type CdpRemoteObjectLike,
} from '../src/shared/consoleTerminal';
import type { ConsoleEvalResult } from '../src/shared/types';
import type { CdpCommandClient } from './chromiumCollector';

type RawEvalResp = {
  result?: CdpRemoteObjectLike & { objectId?: string };
  exceptionDetails?: CdpExceptionDetailsLike;
};

const SAFE_OBJECT_SERIALIZER_FN = `function() {
  const seen = new WeakSet();
  try {
    const out = JSON.stringify(this, (_k, v) => {
      if (typeof v === 'bigint') return v.toString() + 'n';
      if (typeof v === 'function') return '[Function ' + (v.name || 'anonymous') + ']';
      if (typeof v === 'object' && v !== null) {
        if (seen.has(v)) return '[Circular]';
        seen.add(v);
      }
      return v;
    }, 2);
    return typeof out === 'string' ? out.slice(0, 32500) : null;
  } catch {
    return null;
  }
}`;

/**
 * Evaluates a JavaScript expression against a CDP Runtime domain with a hard timeout guard,
 * circular-safe object serialization, and guaranteed RemoteObject cleanup.
 */
export async function evaluateConsoleExpressionOnCdp(
  cdp: CdpCommandClient,
  tabMeta: { id: string; url: string },
  expression: string,
  options?: { awaitPromise?: boolean; timeoutMs?: number; hardTimeoutPaddingMs?: number },
): Promise<ConsoleEvalResult> {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_CONSOLE_EVAL_TIMEOUT_MS;
  const hardTimeoutPaddingMs = options?.hardTimeoutPaddingMs ?? 1500;
  const awaitPromise = options?.awaitPromise !== false;
  const startedAt = Date.now();

  const evalPromise = cdp.send<RawEvalResp>('Runtime.evaluate', {
    expression,
    includeCommandLineAPI: true,
    awaitPromise,
    returnByValue: false,
    generatePreview: true,
    userGesture: true,
    timeout: timeoutMs,
  });

  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutGuard = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Console evaluation timed out after ${timeoutMs}ms.`));
    }, timeoutMs + hardTimeoutPaddingMs);
  });

  let raw: RawEvalResp;
  try {
    raw = await Promise.race([evalPromise, timeoutGuard]);
  } finally {
    if (timer) clearTimeout(timer);
  }

  const durationMs = Date.now() - startedAt;
  const objectId = raw.result?.objectId;

  // Safely serialize plain objects/arrays without re-evaluating user code
  let enrichedResult: CdpRemoteObjectLike | undefined = raw.result;
  if (
    !raw.exceptionDetails &&
    objectId &&
    raw.result?.type === 'object' &&
    raw.result.subtype !== 'null' &&
    raw.result.subtype !== 'node' &&
    raw.result.subtype !== 'error' &&
    raw.result.className !== 'Window'
  ) {
    try {
      const serialized = await cdp.send<{ result?: { value?: string } }>('Runtime.callFunctionOn', {
        objectId,
        returnByValue: true,
        functionDeclaration: SAFE_OBJECT_SERIALIZER_FN,
      });
      if (typeof serialized.result?.value === 'string' && serialized.result.value.length > 0) {
        enrichedResult = {
          ...raw.result,
          description: truncateConsoleOutput(serialized.result.value),
          value: undefined,
          preview: undefined,
        };
      }
    } catch {
      // Fall back to CDP preview/description
    }
  }

  if (objectId) {
    void cdp.send('Runtime.releaseObject', { objectId }).catch(() => {});
  }

  const formatted = formatCdpEvaluation(enrichedResult, raw.exceptionDetails);

  return {
    ok: formatted.ok,
    expression,
    resultType: formatted.resultType,
    subtype: formatted.subtype,
    output: formatted.output,
    error: formatted.error,
    durationMs,
    tabId: tabMeta.id,
    url: tabMeta.url,
    timestamp: new Date().toISOString(),
  };
}
