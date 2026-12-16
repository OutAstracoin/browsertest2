import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import test, { type TestContext } from 'node:test';
import { PROXY_CHECK_CONSENT } from '../src/shared/rules';
import type { UpstreamProxyConfig } from '../src/shared/types';
import { checkProxyDiagnostics } from './proxyDiagnostics';
import { createProbeCertificate } from './tlsProbe';

async function listen(t: TestContext, server: net.Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); });
  return (server.address() as net.AddressInfo).port;
}

test('diagnostic requests use the selected proxy and a separate direct baseline', async (t) => {
  const certificate = await createProbeCertificate();
  const directIp = '192.0.2.11';
  const exitIp = '198.51.100.12';
  const auth = 'Basic ' + Buffer.from('tester:fixture-pass').toString('base64');
  const observed: string[] = [];
  let mode = 'normal';
  const echo = (origin: string) => JSON.stringify({ origin, headers: { Host: 'localhost', 'X-Forwarded-For': origin } });
  const checkHeaders = (req: http.IncomingMessage) => {
    for (const key of ['proxy-authorization', 'authorization', 'cookie']) assert.equal(key in req.headers, false);
  };
  const direct = https.createServer(certificate, (req, res) => {
    checkHeaders(req);
    if (req.url?.startsWith('/v3/')) {
      observed.push('network');
      assert.equal(req.url, '/v3/' + exitIp + '?tag=0');
      if (mode === 'limited') return res.writeHead(429).end();
      return res.end(JSON.stringify({
        status: 'ok', [exitIp]: { network: { type: 'Residential', asn: 'AS64500' }, detections: { vpn: true } },
      }));
    }
    observed.push('baseline');
    return res.end(mode === 'bad-baseline' ? '{}' : echo(directIp));
  });
  const directPort = await listen(t, direct);

  // CONNECT routes to a different TLS server. Any accidental direct fallback changes the observed exit.
  const proxied = https.createServer(certificate, (req, res) => {
    checkHeaders(req);
    observed.push('secure');
    if (mode === 'stalled') return res.writeHead(200).write('{');
    if (mode === 'oversized') return res.end(' '.repeat(65536) + echo(exitIp));
    if (mode === 'ambiguous') return res.end(echo(directIp + ', ' + exitIp));
    return res.end(echo(exitIp));
  });
  const proxiedPort = await listen(t, proxied);
  const proxy = http.createServer((req, res) => {
    observed.push('forward');
    assert.ok(req.headers['proxy-authorization'] === auth);
    assert.match(req.url ?? '', /^http:\/\/localhost\/get\?show_env=1&probe=/);
    if (mode === 'limited') return res.writeHead(302, { Location: 'http://localhost/redirect' }).end();
    return res.end(JSON.stringify({
      origin: exitIp,
      headers: mode === 'leak' ? { 'X-Client-IP': directIp, 'Proxy-Authorization': auth } : { Via: '1.1 fixture' },
    }));
  });
  proxy.on('connect', (req, client, head) => {
    observed.push('connect');
    assert.equal(req.url, 'localhost:' + directPort);
    if (req.headers['proxy-authorization'] !== auth) {
      client.end('HTTP/1.1 407 untrusted-message\r\n\r\n');
      return;
    }
    const upstream = net.connect(proxiedPort, '127.0.0.1', () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      client.pipe(upstream).pipe(client);
    });
    upstream.on('error', () => client.destroy());
    client.on('error', () => upstream.destroy());
    client.on('close', () => upstream.destroy());
  });
  const config: UpstreamProxyConfig = {
    enabled: true, protocol: 'http', host: '127.0.0.1', port: await listen(t, proxy),
    username: 'tester', password: 'fixture-pass',
  };
  const endpoints = {
    echo: new URL(`https://localhost:${directPort}/get?show_env=1`),
    httpEcho: new URL('http://localhost/get?show_env=1'),
    network: new URL(`https://localhost:${directPort}/v3/`),
    ca: certificate.cert, timeoutMs: 3000,
  };
  const run = (options = config) => checkProxyDiagnostics(options, PROXY_CHECK_CONSENT, endpoints);

  await t.test('missing consent, disabled and invalid proxies do no I/O', async () => {
    for (const consent of [undefined, true, 'stale']) {
      assert.equal((await checkProxyDiagnostics(config, consent, endpoints)).ok, false);
    }
    assert.equal((await run({ ...config, enabled: false })).ok, false);
    assert.equal((await run({ ...config, port: -1 })).ok, false);
    assert.deepEqual(observed, []);
  });

  await t.test('authentication and certificate failures stop before any direct request', async () => {
    const failure = await run({ ...config, password: 'wrong' });
    assert.equal(failure.ok, false);
    assert.match(failure.message, /authentication/i);
    assert.doesNotMatch(failure.message, /untrusted-message|wrong/);
    const untrusted = await checkProxyDiagnostics(config, PROXY_CHECK_CONSENT, { ...endpoints, ca: undefined });
    assert.equal(untrusted.ok, false);
    assert.match(untrusted.message, /TLS/);
    assert.deepEqual(observed.splice(0), ['connect', 'connect']);
  });

  await t.test('unusable HTTPS results never trigger a lookup or a direct fallback', async () => {
    for (mode of ['oversized', 'ambiguous']) {
      assert.equal((await run()).ok, false);
      assert.deepEqual(observed.splice(0), ['connect', 'secure']);
    }
  });

  await t.test('a stalled response body is bounded by the request deadline', async () => {
    mode = 'stalled';
    const result = await checkProxyDiagnostics(config, PROXY_CHECK_CONSENT, { ...endpoints, timeoutMs: 500 });
    assert.equal(result.ok, false);
    assert.match(result.message, /timed out/);
    assert.deepEqual(observed.splice(0), ['connect', 'secure']);
  });

  await t.test('combines verified exit metadata with HTTP forwarding evidence', async () => {
    mode = 'normal';
    const result = await run();
    assert.equal(result.ok, true, result.message);
    assert.deepEqual(observed.splice(0).sort(), ['baseline', 'connect', 'forward', 'network', 'secure']);
    assert.equal(result.diagnostics?.exitIp, exitIp);
    assert.equal(result.diagnostics?.networkType, 'residential');
    assert.equal(result.diagnostics?.anonymity, 'anonymous');
    assert.deepEqual(result.diagnostics?.detections, ['vpn']);
    assert.deepEqual(result.diagnostics?.warnings, []);
  });

  await t.test('leaks are reported without returning header values or the baseline IP', async () => {
    mode = 'leak';
    const result = await run();
    assert.equal(result.diagnostics?.anonymity, 'transparent');
    assert.match(result.diagnostics!.warnings.join(' '), /authorization/i);
    for (const secret of [directIp, auth, config.password!]) assert.ok(!JSON.stringify(result).includes(secret));
  });

  await t.test('unavailable supplemental checks preserve valid results', async () => {
    mode = 'bad-baseline';
    const missing = await run();
    assert.equal(missing.diagnostics?.anonymity, 'unknown');
    assert.equal(missing.diagnostics?.networkType, 'residential');
    mode = 'limited';
    const limited = await run();
    assert.equal(limited.ok, true);
    assert.equal(limited.diagnostics?.exitIp, exitIp);
    assert.equal(limited.diagnostics?.networkType, 'unknown');
    assert.equal(limited.diagnostics?.anonymity, 'unknown');
    assert.equal(limited.diagnostics?.httpObserved, false);
    assert.equal(limited.diagnostics?.warnings.length, 2);
  });
});
