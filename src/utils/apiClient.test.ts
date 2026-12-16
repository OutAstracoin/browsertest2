import assert from 'node:assert/strict';
import test from 'node:test';
import { apiJson, parseAttachmentFilename } from './apiClient';

test('parseAttachmentFilename extracts quoted and unquoted filenames with safe fallback', () => {
  assert.equal(
    parseAttachmentFilename('attachment; filename="prismqa-bundle-2026.zip"', 'fallback.zip'),
    'prismqa-bundle-2026.zip',
  );
  assert.equal(
    parseAttachmentFilename('attachment; filename=report.txt; size=120', 'fallback.txt'),
    'report.txt',
  );
  assert.equal(parseAttachmentFilename(null, 'default.json'), 'default.json');
  assert.equal(parseAttachmentFilename('inline', 'default.json'), 'default.json');
});

test('apiJson parses JSON payloads and surfaces server error messages cleanly', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async (url: string | URL | Request) => {
      if (String(url).includes('/ok')) {
        return new Response(JSON.stringify({ ok: true, count: 3 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ error: 'Invalid proxy configuration' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const okRes = await apiJson<{ ok: boolean; count: number }>('/api/ok');
    assert.deepEqual(okRes, { ok: true, count: 3 });

    await assert.rejects(() => apiJson('/api/bad'), /Invalid proxy configuration/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
