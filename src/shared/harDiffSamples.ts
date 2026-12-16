import type { HarArchive, HarEntry, HarNameValuePair } from './har';

function makeSampleEntry(opts: {
  method: string;
  url: string;
  status: number;
  statusText: string;
  time: number;
  ts: string;
  resHeaders: HarNameValuePair[];
  body: string;
}): HarEntry {
  const byteSize = new TextEncoder().encode(opts.body).length;
  return {
    pageref: 'page_1',
    startedDateTime: opts.ts,
    time: opts.time,
    request: {
      method: opts.method,
      url: opts.url,
      httpVersion: 'HTTP/1.1',
      cookies: [],
      headers: [{ name: 'Accept', value: 'application/json' }],
      queryString: [],
      headersSize: -1,
      bodySize: 0,
    },
    response: {
      status: opts.status,
      statusText: opts.statusText,
      httpVersion: 'HTTP/1.1',
      cookies: [],
      headers: opts.resHeaders,
      content: {
        size: byteSize,
        mimeType: 'application/json',
        text: opts.body,
      },
      redirectURL: '',
      headersSize: -1,
      bodySize: byteSize,
    },
    cache: {},
    timings: { send: 0, wait: opts.time, receive: 0 },
  };
}

export function createSampleHarDiffPair(): { baseline: HarArchive; candidate: HarArchive } {
  const baseTs = '2026-12-14T10:00:00.000Z';
  const candTs = '2026-12-14T11:30:00.000Z';

  const baseline: HarArchive = {
    log: {
      version: '1.2',
      creator: { name: 'PrismQA Chromium Workbench', version: '1.0.0' },
      pages: [
        {
          id: 'page_1',
          startedDateTime: baseTs,
          title: 'Baseline v2.4.0 Staging Release',
          pageTimings: { onContentLoad: 210, onLoad: 430 },
        },
      ],
      entries: [
        makeSampleEntry({
          method: 'GET',
          url: 'http://127.0.0.1:3000/api/sandbox/catalog',
          status: 200,
          statusText: 'OK',
          time: 38,
          ts: baseTs,
          resHeaders: [
            { name: 'Content-Type', value: 'application/json' },
            { name: 'Cache-Control', value: 'public, max-age=60' },
            { name: 'X-Release-Version', value: 'v2.4.0' },
          ],
          body: JSON.stringify({
            items: [
              { id: 'pro-probe', price: 149, inStock: true },
              { id: 'proxy-node', price: 89, inStock: true },
            ],
            total: 2,
          }),
        }),
        makeSampleEntry({
          method: 'POST',
          url: 'http://127.0.0.1:3000/api/sandbox/login',
          status: 200,
          statusText: 'OK',
          time: 52,
          ts: baseTs,
          resHeaders: [
            { name: 'Content-Type', value: 'application/json' },
            { name: 'X-RateLimit-Remaining', value: '59' },
          ],
          body: JSON.stringify({ authenticated: true, role: 'qa-engineer' }),
        }),
        makeSampleEntry({
          method: 'GET',
          url: 'http://127.0.0.1:3000/api/sandbox/echo-headers',
          status: 200,
          statusText: 'OK',
          time: 24,
          ts: baseTs,
          resHeaders: [{ name: 'Content-Type', value: 'application/json' }],
          body: JSON.stringify({ ok: true, region: 'us-west-2' }),
        }),
        makeSampleEntry({
          method: 'GET',
          url: 'http://127.0.0.1:3000/api/sandbox/legacy-metrics',
          status: 200,
          statusText: 'OK',
          time: 31,
          ts: baseTs,
          resHeaders: [{ name: 'Content-Type', value: 'application/json' }],
          body: JSON.stringify({ deprecated: false }),
        }),
      ],
    },
  };

  const candidate: HarArchive = {
    log: {
      version: '1.2',
      creator: { name: 'PrismQA Chromium Workbench', version: '1.0.0' },
      pages: [
        {
          id: 'page_1',
          startedDateTime: candTs,
          title: 'Candidate v2.5.0-rc1 Build',
          pageTimings: { onContentLoad: 380, onLoad: 790 },
        },
      ],
      entries: [
        makeSampleEntry({
          method: 'GET',
          url: 'https://staging.prismqa.local/api/sandbox/catalog',
          status: 200,
          statusText: 'OK',
          time: 295,
          ts: candTs,
          resHeaders: [
            { name: 'Content-Type', value: 'application/json' },
            { name: 'Cache-Control', value: 'no-store' },
            { name: 'X-Release-Version', value: 'v2.5.0-rc1' },
            { name: 'X-Cache-Bypass', value: 'miss' },
          ],
          body: JSON.stringify({
            items: [
              { id: 'pro-probe', price: 159, inStock: true },
              { id: 'proxy-node', price: 89, inStock: false },
            ],
            total: 2,
          }),
        }),
        makeSampleEntry({
          method: 'POST',
          url: 'https://staging.prismqa.local/api/sandbox/login',
          status: 503,
          statusText: 'Service Unavailable',
          time: 410,
          ts: candTs,
          resHeaders: [
            { name: 'Content-Type', value: 'application/json' },
            { name: 'Retry-After', value: '15' },
          ],
          body: JSON.stringify({ authenticated: false, error: 'Upstream auth pool exhausted' }),
        }),
        makeSampleEntry({
          method: 'GET',
          url: 'https://staging.prismqa.local/api/sandbox/echo-headers',
          status: 200,
          statusText: 'OK',
          time: 22,
          ts: candTs,
          resHeaders: [{ name: 'Content-Type', value: 'application/json' }],
          body: JSON.stringify({ ok: true, region: 'us-west-2' }),
        }),
        makeSampleEntry({
          method: 'POST',
          url: 'https://staging.prismqa.local/api/sandbox/graphql',
          status: 200,
          statusText: 'OK',
          time: 44,
          ts: candTs,
          resHeaders: [{ name: 'Content-Type', value: 'application/json' }],
          body: JSON.stringify({ data: { ping: 'pong' } }),
        }),
      ],
    },
  };

  return { baseline, candidate };
}
