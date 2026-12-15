import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import WebSocket from 'ws';
import { buildChromiumCandidatePaths } from '../src/shared/electronConfig';

const CDP_COMMAND_TIMEOUT_MS = 25000;
const DEVTOOLS_HTTP_TIMEOUT_MS = 10000;

export function resolveChromiumExecutable(): string {
  const explicit = process.env.CHROMIUM_EXECUTABLE_PATH?.trim();
  if (explicit && !explicit.includes('/') && !explicit.includes('\\')) {
    return explicit;
  }
  const candidates = buildChromiumCandidatePaths(process.platform, process.env);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    `No Chromium executable found (checked ${candidates.slice(0, 4).join(', ')}). Install Chrome/Chromium or set CHROMIUM_EXECUTABLE_PATH.`,
  );
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

export class CdpClient extends EventEmitter {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, PendingRequest>();

  constructor(wsUrl: string) {
    super();
    this.ws = new WebSocket(wsUrl);

    // Prevent unhandled WebSocket 'error' events from crashing Node after open
    this.ws.on('error', () => {
      // Closed handler cleans up pending calls
    });

    this.ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString('utf8')) as {
          id?: number;
          method?: string;
          params?: Record<string, unknown>;
          result?: unknown;
          error?: { message?: string };
        };
        if (typeof msg.id === 'number') {
          const req = this.pending.get(msg.id);
          if (req) {
            clearTimeout(req.timer);
            this.pending.delete(msg.id);
            if (msg.error) {
              req.reject(new Error(msg.error.message || 'CDP error'));
            } else {
              req.resolve(msg.result);
            }
          }
        } else if (msg.method) {
          this.emit(msg.method, msg.params || {});
        }
      } catch {
        // Ignore malformed frame
      }
    });

    this.ws.on('close', () => {
      for (const [, req] of this.pending) {
        clearTimeout(req.timer);
        req.reject(new Error('CDP connection closed'));
      }
      this.pending.clear();
      this.emit('closed');
    });
  }

  public waitForOpen(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const onOpen = () => {
        this.ws.off('error', onError);
        resolve();
      };
      const onError = (err: Error) => {
        this.ws.off('open', onOpen);
        reject(err);
      };
      this.ws.once('open', onOpen);
      this.ws.once('error', onError);
    });
  }

  public send<T = Record<string, unknown>>(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = CDP_COMMAND_TIMEOUT_MS,
  ): Promise<T> {
    if (this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('CDP WebSocket is not open'));
    }
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) {
          reject(new Error(`CDP command timed out (${method})`));
        }
      }, timeoutMs);
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
        timer,
      });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  public close(): void {
    try {
      this.ws.close();
    } catch {
      // Ignore
    }
  }
}

export function fetchHttpText(url: string, method: 'GET' | 'PUT' = 'GET'): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = http.request(url, { method, timeout: DEVTOOLS_HTTP_TIMEOUT_MS }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', reject);
    });
    req.on('timeout', () => {
      req.destroy(new Error(`DevTools HTTP request timed out: ${url}`));
    });
    req.on('error', reject);
    req.end();
  });
}

export async function fetchJson<T>(url: string, method: 'GET' | 'PUT' = 'GET'): Promise<T> {
  const raw = await fetchHttpText(url, method);
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    throw new Error(`Invalid JSON from ${url}: ${raw.slice(0, 120)} (${String(err)})`);
  }
}

export const MACRO_RECORDER_SCRIPT = `
(function(){
  if (window.__PRISM_MACRO_INSTALLED__) return;
  window.__PRISM_MACRO_INSTALLED__ = true;
  function buildSelector(el) {
    if (!el || !(el instanceof Element)) return 'body';
    const testId = el.getAttribute('data-testid');
    if (testId) return '[data-testid="' + testId.replace(/"/g, '\\\\"') + '"]';
    if (el.id) return '#' + el.id;
    const name = el.getAttribute('name');
    if (name) return el.tagName.toLowerCase() + '[name="' + name.replace(/"/g, '\\\\"') + '"]';
    const aria = el.getAttribute('aria-label');
    if (aria) return '[aria-label="' + aria.replace(/"/g, '\\\\"') + '"]';
    const cls = (typeof el.className === 'string' ? el.className.trim().split(/\\s+/).filter(Boolean).slice(0, 2).join('.') : '');
    return el.tagName.toLowerCase() + (cls ? '.' + cls : '');
  }
  document.addEventListener('click', function(e) {
    if (!window.__PRISM_RECORDING__) return;
    const target = e.target instanceof Element ? e.target.closest('button, a, input, select, [role="button"], [data-testid]') || e.target : null;
    if (!target) return;
    if (target.tagName === 'INPUT' && (target.type === 'text' || target.type === 'email' || target.type === 'password' || target.type === 'search')) return;
    const sel = buildSelector(target);
    const label = (target.textContent || '').trim().slice(0, 40) || sel;
    if (typeof window.__prismRecordAction === 'function') {
      window.__prismRecordAction(JSON.stringify({
        action: 'click',
        selector: sel,
        description: 'Click "' + label + '"'
      }));
    }
  }, true);
  document.addEventListener('change', function(e) {
    if (!window.__PRISM_RECORDING__) return;
    const target = e.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)) return;
    const sel = buildSelector(target);
    if (target.type === 'checkbox' || target.type === 'radio') {
      if (typeof window.__prismRecordAction === 'function') {
        window.__prismRecordAction(JSON.stringify({
          action: 'click',
          selector: sel,
          description: 'Toggle ' + sel
        }));
      }
      return;
    }
    if (typeof window.__prismRecordAction === 'function') {
      window.__prismRecordAction(JSON.stringify({
        action: 'fill',
        selector: sel,
        value: target.value,
        description: 'Fill ' + sel
      }));
    }
  }, true);
})();
`;
