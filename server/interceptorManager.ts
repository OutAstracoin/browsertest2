import { EventEmitter } from 'node:events';
import { createDefaultInterceptorConfig } from '../src/shared/defaults';
import {
  buildCdpContinueParams,
  buildCdpFulfillParams,
  normalizeInterceptorConfig,
  shouldInterceptRequest,
  validateInterceptorResolution,
} from '../src/shared/interceptor';
import type {
  InterceptedRequest,
  InterceptorResolution,
  RequestInterceptorConfig,
} from '../src/shared/types';

export interface CdpFetchTransport {
  send<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
}

export interface ResolveInterceptResult {
  ok: boolean;
  status: 200 | 400 | 404;
  error?: string;
}

const DEFAULT_MAX_PENDING_INTERCEPTS = 200;

export class RequestInterceptorManager extends EventEmitter {
  private config: RequestInterceptorConfig;
  private readonly maxPending: number;
  private readonly pending = new Map<string, { item: InterceptedRequest; cdp: CdpFetchTransport }>();

  constructor(initialConfig?: RequestInterceptorConfig, maxPending = DEFAULT_MAX_PENDING_INTERCEPTS) {
    super();
    this.config = normalizeInterceptorConfig(initialConfig || createDefaultInterceptorConfig());
    this.maxPending = Math.max(1, maxPending);
  }

  public getConfig(): RequestInterceptorConfig {
    return this.config;
  }

  public isEnabled(): boolean {
    return this.config.enabled;
  }

  public getPending(): InterceptedRequest[] {
    return Array.from(this.pending.values()).map((entry) => entry.item);
  }

  public shouldPause(url: string, method: string, resourceType?: string): boolean {
    return shouldInterceptRequest(url, method, this.config, resourceType);
  }

  public async updateConfig(nextConfig: Partial<RequestInterceptorConfig>): Promise<number> {
    const wasEnabled = this.config.enabled;
    this.config = normalizeInterceptorConfig(nextConfig);
    if (wasEnabled && !this.config.enabled) {
      return await this.forwardAll();
    }
    return 0;
  }

  public async pauseRequest(item: InterceptedRequest, cdp: CdpFetchTransport): Promise<boolean> {
    if (this.pending.size >= this.maxPending) {
      // Prevent unbounded memory growth or browser lockup if queue is saturated
      try {
        await cdp.send('Fetch.continueRequest', { requestId: item.requestId });
      } catch {
        // Ignore if request/tab already closed
      }
      return false;
    }

    this.pending.set(item.requestId, { item, cdp });
    this.emitChanged();
    return true;
  }

  public async resolve(
    requestId: string,
    rawResolution: Partial<InterceptorResolution>,
  ): Promise<ResolveInterceptResult> {
    const trimmedId = String(requestId || '').trim();
    if (!trimmedId) {
      return { ok: false, status: 400, error: 'Request ID is required.' };
    }

    const validation = validateInterceptorResolution(rawResolution);
    if (!validation.ok) {
      return { ok: false, status: 400, error: validation.error };
    }

    const pending = this.pending.get(trimmedId);
    if (!pending) {
      return { ok: false, status: 404, error: 'Paused request no longer exists or was already resolved.' };
    }

    this.pending.delete(trimmedId);
    this.emitChanged();

    const resolution = validation.value;
    try {
      if (resolution.action === 'drop') {
        await pending.cdp.send('Fetch.failRequest', {
          requestId: trimmedId,
          errorReason: 'BlockedByClient',
        });
        return { ok: true, status: 200 };
      }

      if (resolution.action === 'mock') {
        await pending.cdp.send('Fetch.fulfillRequest', buildCdpFulfillParams(trimmedId, resolution));
        return { ok: true, status: 200 };
      }

      await pending.cdp.send('Fetch.continueRequest', buildCdpContinueParams(pending.item, resolution));
      return { ok: true, status: 200 };
    } catch {
      return { ok: false, status: 404, error: 'Browser tab closed or request expired before resolution.' };
    }
  }

  public async forwardAll(): Promise<number> {
    const ids = Array.from(this.pending.keys());
    let count = 0;
    for (const id of ids) {
      const result = await this.resolve(id, { action: 'forward' });
      if (result.ok) count++;
    }
    return count;
  }

  public async dropAll(): Promise<number> {
    const ids = Array.from(this.pending.keys());
    let count = 0;
    for (const id of ids) {
      const result = await this.resolve(id, { action: 'drop' });
      if (result.ok) count++;
    }
    return count;
  }

  public clearForTab(tabId: string): number {
    let removed = 0;
    for (const [reqId, entry] of Array.from(this.pending.entries())) {
      if (entry.item.tabId === tabId) {
        this.pending.delete(reqId);
        removed++;
      }
    }
    if (removed > 0) {
      this.emitChanged();
    }
    return removed;
  }

  public clearAll(): void {
    if (this.pending.size > 0) {
      this.pending.clear();
      this.emitChanged();
    }
  }

  private emitChanged(): void {
    this.emit('changed', this.getPending());
  }
}
