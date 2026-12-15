import assert from 'node:assert/strict';
import test from 'node:test';
import { createDefaultProfiles } from './defaults';
import { buildHarArchive } from './har';
import type { NetworkLogEntry } from './types';

test('buildHarArchive generates valid HAR 1.2 structure with entries, queryString, postData, and pages', () => {
  const profiles = createDefaultProfiles();
  profiles[0].savedSession = {
    savedAt: '2026-12-12T10:00:00.000Z',
    url: 'http://127.0.0.1:3000/sandbox/login',
    cookies: [{ name: 'prism_qa_session', value: 'tok123', domain: '127.0.0.1', path: '/' }],
    localStorage: { user: 'qa@prism.dev' },
    sessionStorage: {},
  };

  const logs: NetworkLogEntry[] = [
    {
      id: 'n-2',
      timestamp: '2026-12-12T10:05:00.000Z',
      method: 'POST',
      url: 'http://127.0.0.1:3000/api/sandbox/login?mode=qa',
      host: '127.0.0.1:3000',
      path: '/api/sandbox/login?mode=qa',
      status: 200,
      statusText: 'OK',
      type: 'xhr',
      source: 'proxy',
      route: 'Middleman Direct',
      durationMs: 18,
      sizeBytes: 94,
      requestHeaders: {
        'content-type': 'application/json',
        cookie: 'qa_consent=accepted',
      },
      responseHeaders: {
        'content-type': 'application/json',
      },
      requestBody: '{"email":"qa@prism.dev"}',
      responseBodySnippet: '{"authenticated":true}',
      pluginTags: ['API-Traffic'],
    },
  ];

  const har = buildHarArchive({
    networkLogs: logs,
    activeProfile: profiles[0],
    profiles,
    liveCookies: profiles[0].savedSession.cookies,
    currentUrl: 'http://127.0.0.1:3000/sandbox/login',
    includeSavedSessions: true,
  });

  assert.equal(har.log.version, '1.2');
  assert.equal(har.log.creator.name, 'PrismQA Chromium Workbench');
  assert.equal(har.log.pages.length, 2);
  assert.equal(har.log.entries.length, 1);

  const entry = har.log.entries[0];
  assert.equal(entry.pageref, 'page_1');
  assert.equal(entry.request.method, 'POST');
  assert.deepEqual(entry.request.queryString, [{ name: 'mode', value: 'qa' }]);
  assert.deepEqual(entry.request.cookies, [{ name: 'qa_consent', value: 'accepted' }]);
  assert.equal(entry.request.postData?.text, '{"email":"qa@prism.dev"}');
  assert.equal(entry.response.status, 200);
  assert.equal(entry.response.content.text, '{"authenticated":true}');
  assert.equal(entry.timings.wait, 18);
});
