import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { createDefaultScrapeConfig } from '../src/shared/defaults';
import type { CookieItem } from '../src/shared/types';
import {
  captureSessionSnapshotFromCdp,
  collectPageAssetsFromCdp,
  collectStorageSnapshotFromCdp,
  restoreSessionSnapshotToCdp,
  type CdpCommandClient,
} from './chromiumCollector';

test('collectStorageSnapshotFromCdp returns fallback when CDP is absent and extracts storage when active', async () => {
  const cookies: CookieItem[] = [
    { name: 'sid', value: 'abc', domain: '127.0.0.1', path: '/', httpOnly: true, secure: false },
  ];

  const fallback = await collectStorageSnapshotFromCdp(null, 'http://127.0.0.1:3000/sandbox/shop', cookies);
  assert.equal(fallback.url, 'about:blank');
  assert.equal(fallback.cookies.length, 1);

  const mockCdp: CdpCommandClient = {
    send: async <T>(method: string) => {
      assert.equal(method, 'Runtime.evaluate');
      return {
        result: {
          value: {
            localStorage: { theme: 'dark' },
            sessionStorage: { flow: 'checkout' },
            indexedDB: ['prism-db (v1)'],
            cacheStorage: ['v1-static'],
            serviceWorkers: ['http://127.0.0.1:3000/sw.js'],
          },
        },
      } as T;
    },
  };

  const snap = await collectStorageSnapshotFromCdp(mockCdp, 'http://127.0.0.1:3000/sandbox/shop', cookies);
  assert.equal(snap.url, 'http://127.0.0.1:3000/sandbox/shop');
  assert.equal(snap.localStorage.theme, 'dark');
  assert.equal(snap.sessionStorage.flow, 'checkout');
  assert.deepEqual(snap.indexedDB, ['prism-db (v1)']);
});

test('collectPageAssetsFromCdp walks frame tree, deduplicates URLs, enforces maxAssetSizeKb, and captures inline assets', async () => {
  const cfg = { ...createDefaultScrapeConfig(), maxAssetSizeKb: 1 }; // 1024 bytes cap
  const pngBytes = Buffer.from('89504e470d0a1a0a', 'hex');

  const mockCdp: CdpCommandClient = {
    send: async <T>(method: string, params?: Record<string, unknown>) => {
      if (method === 'Page.getResourceTree') {
        return {
          frameTree: {
            frame: { id: 'f1', url: 'http://127.0.0.1:3000/sandbox/shop' },
            resources: [
              { url: 'http://127.0.0.1:3000/app.css', type: 'Stylesheet', mimeType: 'text/css', contentSize: 40 },
              { url: 'http://127.0.0.1:3000/app.css', type: 'Stylesheet', mimeType: 'text/css', contentSize: 40 },
              { url: 'http://127.0.0.1:3000/huge.bin', type: 'Other', mimeType: 'application/octet-stream', contentSize: 50000 },
            ],
          },
        } as T;
      }
      if (method === 'Page.getResourceContent') {
        if (params?.url === 'http://127.0.0.1:3000/sandbox/shop') {
          return { content: '<html><body>Shop</body></html>', base64Encoded: false } as T;
        }
        return { content: 'body { color: #fff; }', base64Encoded: false } as T;
      }
      if (method === 'Runtime.evaluate') {
        return {
          result: {
            value: {
              pageUrl: 'http://127.0.0.1:3000/sandbox/shop',
              html: '<!doctype html><html><body>Rendered</body></html>',
              inlineStyles: ['.card { padding: 8px; }'],
              inlineScripts: ['console.log("ok")'],
              inlineSvgs: ['<svg viewBox="0 0 10 10"><circle r="4"/></svg>'],
              dataUriImages: [{ src: `data:image/png;base64,${pngBytes.toString('base64')}`, alt: 'dot' }],
            },
          },
        } as T;
      }
      return {} as T;
    },
  };

  const result = await collectPageAssetsFromCdp(mockCdp, 'http://127.0.0.1:3000/sandbox/shop', cfg);
  assert.equal(result.pageUrl, 'http://127.0.0.1:3000/sandbox/shop');
  // 2 unique resource-tree items (shop + app.css; huge.bin skipped, duplicate app.css skipped) + 5 DOM items
  assert.equal(result.assets.length, 7);
  assert.ok(result.assets.some((a) => a.source === 'dom-snapshot' && a.suggestedName === 'rendered-dom.html'));
  assert.ok(result.assets.some((a) => a.mimeType === 'image/png' && a.data.equals(pngBytes)));
  assert.ok(!result.assets.some((a) => a.url.includes('huge.bin')));
});

test('captureSessionSnapshotFromCdp and restoreSessionSnapshotToCdp round-trip cookies and storage scripts', async () => {
  const cdpCalls: Array<{ method: string; params?: Record<string, unknown> }> = [];
  const mockCdp: CdpCommandClient = {
    send: async <T>(method: string, params?: Record<string, unknown>) => {
      cdpCalls.push({ method, params });
      if (method === 'Runtime.evaluate') {
        return { result: { value: {
          url: 'http://127.0.0.1:3000/sandbox/auth',
          localStorage: { k1: 'v1' },
          sessionStorage: { s1: 'sv1' },
        } } } as T;
      }
      if (method === 'Page.addScriptToEvaluateOnNewDocument') {
        return { identifier: 'script-42' } as T;
      }
      return {} as T;
    },
  };

  const cookies: CookieItem[] = [{ name: 'auth', value: 'tok', domain: '127.0.0.1', path: '/' }];
  const captured = await captureSessionSnapshotFromCdp(mockCdp, cookies);
  assert.equal(captured.url, 'http://127.0.0.1:3000/sandbox/auth');
  assert.equal(captured.localStorage.k1, 'v1');
  assert.equal(captured.sessionStorage.s1, 'sv1');

  let cleared = false;
  const restoredCookies: CookieItem[] = [];
  const script = await restoreSessionSnapshotToCdp(mockCdp, captured, 'old-script-id', {
    clearAllCookies: async () => {
      cleared = true;
    },
    setCookie: async (c) => {
      restoredCookies.push(c);
    },
  });

  assert.equal(cleared, true);
  assert.equal(restoredCookies.length, 1);
  assert.deepEqual(script, { identifier: 'script-42', origin: 'http://127.0.0.1:3000' });
  assert.ok(cdpCalls.some((c) => c.method === 'Page.removeScriptToEvaluateOnNewDocument'));
  const source = cdpCalls.find((c) => c.method === 'Page.addScriptToEvaluateOnNewDocument')?.params?.source;
  assert.ok(typeof source === 'string');
  function runRestore(origin: string, isTopLevel: boolean) {
    const writes: string[] = [];
    const storage = { setItem: (key: string, value: string) => writes.push(`${key}=${value}`) };
    const window: { top?: object } = {};
    window.top = isTopLevel ? window : {};
    runInNewContext(String(source), { window, location: { origin }, localStorage: storage, sessionStorage: storage });
    return writes;
  }
  assert.deepEqual(runRestore(script.origin, true), ['k1=v1', 's1=sv1']);
  assert.deepEqual(runRestore(script.origin, false), []);
  assert.deepEqual(runRestore('http://127.0.0.1:3001', true), []);
  assert.deepEqual(runRestore('https://127.0.0.1:3000', true), []);
});

test('session operations fail before persisting unreadable storage or clearing cookies for an invalid origin', async () => {
  const cdp: CdpCommandClient = { send: async <T>() => ({} as T) };
  await assert.rejects(captureSessionSnapshotFromCdp(cdp, []), /Cannot capture storage/);
  const invalid = { savedAt: '', url: 'about:blank', cookies: [], localStorage: {}, sessionStorage: {} };
  await assert.rejects(restoreSessionSnapshotToCdp(cdp, invalid, null, {
    clearAllCookies: async () => assert.fail('Unexpected cookie clear'),
    setCookie: async () => assert.fail('Unexpected cookie write'),
  }), /HTTP or HTTPS/);
});
