import assert from 'node:assert/strict';
import test from 'node:test';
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
        return { result: { value: { local: { k1: 'v1' }, session: { s1: 'sv1' } } } } as T;
      }
      if (method === 'Page.addScriptToEvaluateOnNewDocument') {
        return { identifier: 'script-42' } as T;
      }
      return {} as T;
    },
  };

  const cookies: CookieItem[] = [{ name: 'auth', value: 'tok', domain: '127.0.0.1', path: '/' }];
  const captured = await captureSessionSnapshotFromCdp(mockCdp, 'http://127.0.0.1:3000/sandbox/auth', cookies);
  assert.equal(captured.localStorage.k1, 'v1');
  assert.equal(captured.sessionStorage.s1, 'sv1');

  let cleared = false;
  const restoredCookies: CookieItem[] = [];
  const nextScriptId = await restoreSessionSnapshotToCdp(mockCdp, captured, 'old-script-id', {
    clearAllCookies: async () => {
      cleared = true;
    },
    setCookie: async (c) => {
      restoredCookies.push(c);
    },
  });

  assert.equal(cleared, true);
  assert.equal(restoredCookies.length, 1);
  assert.equal(nextScriptId, 'script-42');
  assert.ok(cdpCalls.some((c) => c.method === 'Page.removeScriptToEvaluateOnNewDocument'));
  assert.ok(cdpCalls.some((c) => c.method === 'Page.addScriptToEvaluateOnNewDocument'));
});
