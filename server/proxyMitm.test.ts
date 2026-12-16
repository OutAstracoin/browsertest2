import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import http2 from 'node:http2';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { createDefaultProfiles } from '../src/shared/defaults';
import type { MatchReplaceRule, NetworkLogEntry } from '../src/shared/types';
import { MiddlemanProxyServer } from './proxy';
import { LocalCertificateAuthority } from './tlsCa';

function openConnectSocket(proxyPort: number, targetHost: string, targetPort: number): Promise<import('node:net').Socket> {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port: proxyPort,
      method: 'CONNECT',
      path: `${targetHost}:${targetPort}`,
    });
    req.once('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        reject(new Error(`CONNECT failed with status ${res.statusCode}`));
        return;
      }
      resolve(socket);
    });
    req.once('error', reject);
    req.end();
  });
}

describe('Interception Proxy Data Plane (HTTPS MITM, HTTP/2, Match & Replace)', () => {
  it('inspects HTTPS HTTP/1.1 and HTTP/2 traffic with dynamic leaf certs and applies Match & Replace rules', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prismqa-mitm-test-'));
    const ca = new LocalCertificateAuthority(tmpDir);
    const targetLeaf = ca.getLeafCertificate('127.0.0.1');

    // Local HTTPS target server
    const targetServer = https.createServer(
      { key: targetLeaf.keyPem, cert: targetLeaf.certPem },
      (req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json', 'X-Server-Tag': 'origin-raw' });
        res.end(
          JSON.stringify({
            path: req.url,
            traceHeader: req.headers['x-qa-rewrite'] || null,
            banner: 'Original Banner Text',
          }),
        );
      },
    );

    await new Promise<void>((resolve) => targetServer.listen(0, '127.0.0.1', () => resolve()));
    const targetAddr = targetServer.address();
    const targetPort = typeof targetAddr === 'object' && targetAddr ? targetAddr.port : 0;

    const rules: MatchReplaceRule[] = [
      {
        id: 'mr-1',
        name: 'Add QA Rewrite Header',
        enabled: true,
        target: 'request-header',
        urlPattern: '/inspect',
        match: '',
        replace: 'X-QA-Rewrite: active-from-proxy',
        isRegex: false,
        caseSensitive: false,
        updatedAt: '2026-01-01T00:00:00Z',
      },
      {
        id: 'mr-2',
        name: 'Rewrite Banner JSON',
        enabled: true,
        target: 'response-body',
        urlPattern: '/inspect',
        match: 'Original Banner Text',
        replace: 'Rewritten By MatchReplace',
        isRegex: false,
        caseSensitive: false,
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ];

    const captured: NetworkLogEntry[] = [];
    const profile = createDefaultProfiles()[0];
    const proxy = new MiddlemanProxyServer(
      () => profile,
      () => [],
      () => [],
      () => [],
      () => [],
      {
        ca,
        upstreamCaPem: ca.getRootCaPem(),
        getMatchReplaceRules: () => rules,
        getMitmConfig: () => ({ mitmEnabled: true, http2Enabled: true, wsProxyEnabled: true }),
      },
    );
    proxy.on('traffic', (entry: NetworkLogEntry) => captured.push(entry));
    const proxyPort = await proxy.start();

    try {
      // 1) HTTPS HTTP/1.1 through MITM proxy
      const tunnel1 = await openConnectSocket(proxyPort, '127.0.0.1', targetPort);
      const http1Body = await new Promise<string>((resolve, reject) => {
        const tlsConn = tls.connect({
          socket: tunnel1,
          host: '127.0.0.1',
          ca: ca.getRootCaPem(),
          rejectUnauthorized: true,
          ALPNProtocols: ['http/1.1'],
        });
        const req = https.request(
          {
            hostname: '127.0.0.1',
            port: targetPort,
            path: '/inspect?mode=h1',
            method: 'GET',
            createConnection: () => tlsConn,
          },
          (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
          },
        );
        req.once('error', reject);
        req.end();
      });

      const parsedH1 = JSON.parse(http1Body) as { traceHeader: string; banner: string };
      assert.equal(parsedH1.traceHeader, 'active-from-proxy');
      assert.equal(parsedH1.banner, 'Rewritten By MatchReplace');

      // 2) Binary HTTP/2 (h2) through MITM proxy
      const tunnel2 = await openConnectSocket(proxyPort, '127.0.0.1', targetPort);
      const http2Body = await new Promise<string>((resolve, reject) => {
        const tlsConn = tls.connect({
          socket: tunnel2,
          host: '127.0.0.1',
          ca: ca.getRootCaPem(),
          rejectUnauthorized: true,
          ALPNProtocols: ['h2'],
        });
        const client = http2.connect(`https://127.0.0.1:${targetPort}`, {
          createConnection: () => tlsConn,
        });
        client.once('error', reject);
        const h2Req = client.request({ ':path': '/inspect?mode=h2', ':method': 'GET' });
        const chunks: Buffer[] = [];
        h2Req.on('data', (c: Buffer) => chunks.push(c));
        h2Req.on('end', () => {
          client.close();
          resolve(Buffer.concat(chunks).toString('utf8'));
        });
        h2Req.once('error', reject);
        h2Req.end();
      });

      const parsedH2 = JSON.parse(http2Body) as { traceHeader: string; banner: string };
      assert.equal(parsedH2.traceHeader, 'active-from-proxy');
      assert.equal(parsedH2.banner, 'Rewritten By MatchReplace');

      // Allow setImmediate async emitters to flush
      await new Promise((r) => setTimeout(r, 40));

      assert.ok(captured.some((e) => e.protocol === 'http/1.1' && e.mitmInspected === true));
      assert.ok(captured.some((e) => e.protocol === 'h2' && e.mitmInspected === true));
    } finally {
      await proxy.stop();
      await new Promise<void>((resolve) => targetServer.close(() => resolve()));
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
