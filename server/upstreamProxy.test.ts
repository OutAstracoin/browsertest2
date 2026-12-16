import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { createDefaultProfiles } from '../src/shared/defaults';
import { parseUpstreamProxyUrl, validateUpstreamProxy } from '../src/shared/rules';
import { MiddlemanProxyServer } from './proxy';
import {
  encodeIpv6ToBuffer,
  openUpstreamProxyTunnel,
  probeUpstreamProxyProtocol,
} from './upstreamProxy';

async function startEchoServer(): Promise<{ server: net.Server; port: number }> {
  const server = net.createServer((sock) => {
    sock.on('data', (chunk) => {
      sock.write(Buffer.concat([Buffer.from('ECHO:'), chunk]));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as net.AddressInfo;
  return { server, port: addr.port };
}

async function startMockSocks4Server(): Promise<{
  server: net.Server;
  port: number;
  seenTargets: Array<{ host: string; port: number; userId: string }>;
}> {
  const seenTargets: Array<{ host: string; port: number; userId: string }> = [];
  const server = net.createServer((client) => {
    let buf = Buffer.alloc(0);
    const onData = (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      if (buf.length < 9) return;
      const ver = buf[0];
      const cmd = buf[1];
      if (ver !== 0x04 || cmd !== 0x01) {
        client.end(Buffer.from([0x00, 0x5b, 0, 0, 0, 0, 0, 0]));
        return;
      }
      const dstPort = buf.readUInt16BE(2);
      const ip = `${buf[4]}.${buf[5]}.${buf[6]}.${buf[7]}`;
      const userEnd = buf.indexOf(0x00, 8);
      if (userEnd === -1) return;
      const userId = buf.subarray(8, userEnd).toString('utf8');
      let targetHost = ip;
      let consumed = userEnd + 1;
      // SOCKS4a domain
      if (buf[4] === 0 && buf[5] === 0 && buf[6] === 0 && buf[7] !== 0) {
        const hostEnd = buf.indexOf(0x00, consumed);
        if (hostEnd === -1) return;
        targetHost = buf.subarray(consumed, hostEnd).toString('utf8');
        consumed = hostEnd + 1;
      }
      client.off('data', onData);
      seenTargets.push({ host: targetHost, port: dstPort, userId });

      const connectHost = targetHost === 'echo.local' ? '127.0.0.1' : targetHost;
      const upstream = net.connect(dstPort, connectHost, () => {
        client.write(Buffer.from([0x00, 0x5a, 0, 0, 0, 0, 0, 0]));
        const trailing = buf.subarray(consumed);
        if (trailing.length > 0) upstream.write(trailing);
        client.pipe(upstream);
        upstream.pipe(client);
      });
      upstream.on('error', () => {
        client.end(Buffer.from([0x00, 0x5b, 0, 0, 0, 0, 0, 0]));
      });
    };
    client.on('data', onData);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as net.AddressInfo;
  return { server, port: addr.port, seenTargets };
}

async function startMockSocks5Server(expectedAuth?: { user: string; pass: string }): Promise<{
  server: net.Server;
  port: number;
  seenTargets: Array<{ host: string; port: number }>;
  readonly forwardedBytes: number;
}> {
  let forwardedBytes = 0;
  const seenTargets: Array<{ host: string; port: number }> = [];
  const server = net.createServer((client) => {
    let stage: 'greeting' | 'auth' | 'request' | 'pipe' = 'greeting';
    let buf = Buffer.alloc(0);

    const processBuf = () => {
      if (stage === 'greeting') {
        if (buf.length < 2) return;
        const nmethods = buf[1];
        if (buf.length < 2 + nmethods) return;
        const methods = Array.from(buf.subarray(2, 2 + nmethods));
        buf = buf.subarray(2 + nmethods);
        if (expectedAuth) {
          if (methods.includes(0x02)) {
            client.write(Buffer.from([0x05, 0x02]));
            stage = 'auth';
          } else {
            client.end(Buffer.from([0x05, 0xff]));
            return;
          }
        } else {
          client.write(Buffer.from([0x05, 0x00]));
          stage = 'request';
        }
      }

      if (stage === 'auth') {
        if (buf.length < 2) return;
        const ulen = buf[1];
        if (buf.length < 2 + ulen + 1) return;
        const user = buf.subarray(2, 2 + ulen).toString('utf8');
        const plen = buf[2 + ulen];
        if (buf.length < 3 + ulen + plen) return;
        const pass = buf.subarray(3 + ulen, 3 + ulen + plen).toString('utf8');
        buf = buf.subarray(3 + ulen + plen);

        if (expectedAuth && user === expectedAuth.user && pass === expectedAuth.pass) {
          client.write(Buffer.from([0x01, 0x00]));
          stage = 'request';
        } else {
          client.end(Buffer.from([0x01, 0x01]));
          return;
        }
      }

      if (stage === 'request') {
        if (buf.length < 4) return;
        const atyp = buf[3];
        let targetHost = '';
        let offset = 4;
        if (atyp === 0x01) {
          if (buf.length < offset + 6) return;
          targetHost = `${buf[4]}.${buf[5]}.${buf[6]}.${buf[7]}`;
          offset += 4;
        } else if (atyp === 0x03) {
          if (buf.length < offset + 1) return;
          const len = buf[offset];
          if (buf.length < offset + 1 + len + 2) return;
          targetHost = buf.subarray(offset + 1, offset + 1 + len).toString('utf8');
          offset += 1 + len;
        } else {
          client.end(Buffer.from([0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
          return;
        }
        const dstPort = buf.readUInt16BE(offset);
        offset += 2;
        const trailing = buf.subarray(offset);
        buf = Buffer.alloc(0);
        stage = 'pipe';
        seenTargets.push({ host: targetHost, port: dstPort });

        const connectHost = targetHost === 'echo.local' ? '127.0.0.1' : targetHost;
        const upstream = net.connect(dstPort, connectHost, () => {
          client.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 127, 0, 0, 1, 0, 0]));
          if (trailing.length > 0) upstream.write(trailing);
          client.pipe(upstream);
          upstream.pipe(client);
        });
        upstream.on('error', () => {
          client.end(Buffer.from([0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
        });
      }
    };

    client.on('data', (chunk) => {
      if (stage === 'pipe') {
        forwardedBytes += chunk.length;
        return;
      }
      buf = Buffer.concat([buf, chunk]);
      processBuf();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as net.AddressInfo;
  return { server, port: addr.port, seenTargets, get forwardedBytes() { return forwardedBytes; } };
}

test('middleman sends HTTP request bytes over the established SOCKS tunnel', async (t) => {
  const origin = http.createServer((_req, res) => res.end('local origin'));
  await new Promise<void>((resolve) => origin.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    origin.close();
    origin.closeAllConnections();
  });
  const originPort = (origin.address() as net.AddressInfo).port;
  const socks = await startMockSocks5Server();
  t.after(() => { socks.server.close(); });
  const [profile] = createDefaultProfiles();
  profile.upstreamProxy = { enabled: true, protocol: 'socks5', host: '127.0.0.1', port: socks.port };
  const gateway = new MiddlemanProxyServer(() => profile, () => []);
  const port = await gateway.start();
  t.after(() => gateway.stop());
  const body = await new Promise<string>((resolve, reject) => {
    http.get({
      hostname: '127.0.0.1', port, path: `http://127.0.0.1:${originPort}/sample`,
      agent: false, signal: AbortSignal.timeout(3000),
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve(data));
      res.on('error', reject);
    }).on('error', reject);
  });
  assert.equal(body, 'local origin');
  assert.deepEqual(socks.seenTargets, [{ host: '127.0.0.1', port: originPort }]);
  assert.ok(socks.forwardedBytes > 0, 'Gateway opened a tunnel but sent the HTTP request directly');
});

test('invalid upstream settings never fall back to direct HTTP or CONNECT', async (t) => {
  const [profile] = createDefaultProfiles();
  profile.upstreamProxy = { enabled: true, protocol: 'http', host: '', port: 0 };
  const origin = http.createServer((_req, res) => res.end('unexpected direct connection'));
  let connections = 0;
  origin.on('connection', () => { connections++; });
  await new Promise<void>((resolve) => origin.listen(0, '127.0.0.1', resolve));
  t.after(() => { origin.close(); origin.closeAllConnections(); });
  const destination = '127.0.0.1:' + (origin.address() as net.AddressInfo).port;
  const gateway = new MiddlemanProxyServer(() => profile, () => []);
  const port = await gateway.start();
  t.after(() => gateway.stop());
  for (const method of ['GET', 'CONNECT']) {
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1', port, agent: false, method, signal: AbortSignal.timeout(3000),
        path: method === 'CONNECT' ? destination : 'http://' + destination + '/',
      });
      req.on('response', (res) => { res.resume(); resolve(res.statusCode); });
      req.on('connect', (res, socket) => { socket.destroy(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end();
    });
    assert.equal(status, 502);
  }
  assert.equal(connections, 0);
});

test('proxy credentials from the client never reach a direct destination', async (t) => {
  const [profile] = createDefaultProfiles();
  const origin = http.createServer((req, res) => res.end(req.headers['proxy-authorization'] ? 'leaked' : 'clean'));
  await new Promise<void>((resolve) => origin.listen(0, '127.0.0.1', resolve));
  t.after(() => { origin.close(); });
  const destination = 'http://127.0.0.1:' + (origin.address() as net.AddressInfo).port;
  const gateway = new MiddlemanProxyServer(() => profile, () => []);
  const port = await gateway.start();
  t.after(() => gateway.stop());
  const body = await new Promise<string>((resolve, reject) => {
    http.get({
      hostname: '127.0.0.1', port, path: destination + '/', agent: false,
      headers: { 'Proxy-Authorization': 'Basic fixture' }, signal: AbortSignal.timeout(3000),
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => resolve(data));
      res.on('error', reject);
    }).on('error', reject);
  });
  assert.equal(body, 'clean');
});

test('validateUpstreamProxy and parseUpstreamProxyUrl support http, https, socks4, and socks5', () => {
  const s5 = parseUpstreamProxyUrl('socks5://qauser:secret@proxy.example.com:1080');
  assert.equal(s5.valid, true);
  assert.equal(s5.config?.protocol, 'socks5');
  assert.equal(s5.config?.host, 'proxy.example.com');
  assert.equal(s5.config?.port, 1080);
  assert.equal(s5.config?.username, 'qauser');
  assert.equal(s5.config?.password, 'secret');

  const s4 = parseUpstreamProxyUrl('socks4a://127.0.0.1:1081');
  assert.equal(s4.valid, true);
  assert.equal(s4.config?.protocol, 'socks4');
  assert.equal(s4.config?.port, 1081);

  const httpsProxy = parseUpstreamProxyUrl('https://gateway.example.net');
  assert.equal(httpsProxy.valid, true);
  assert.equal(httpsProxy.config?.protocol, 'https');
  assert.equal(httpsProxy.config?.port, 8443);

  const badScheme = parseUpstreamProxyUrl('ftp://proxy.example.com:21');
  assert.equal(badScheme.valid, false);

  const badMeta = validateUpstreamProxy({
    enabled: true,
    protocol: 'socks5',
    host: '169.254.169.254',
    port: 1080,
  });
  assert.equal(badMeta.valid, false);

  const ipv6 = encodeIpv6ToBuffer('::1');
  assert.ok(ipv6);
  assert.equal(ipv6.length, 16);
  assert.equal(ipv6[15], 1);
});

test('openUpstreamProxyTunnel tunnels traffic over real local SOCKS4 and SOCKS4a proxy', async () => {
  const echo = await startEchoServer();
  const socks4 = await startMockSocks4Server();
  try {
    const { socket } = await openUpstreamProxyTunnel(
      {
        enabled: true,
        protocol: 'socks4',
        host: '127.0.0.1',
        port: socks4.port,
        username: 'prismqa',
      },
      'echo.local',
      echo.port,
    );

    const reply = await new Promise<string>((resolve, reject) => {
      socket.once('data', (d) => resolve(d.toString('utf8')));
      socket.once('error', reject);
      socket.write('hello-socks4a');
    });
    socket.destroy();

    assert.equal(reply, 'ECHO:hello-socks4a');
    assert.deepEqual(socks4.seenTargets[0], { host: 'echo.local', port: echo.port, userId: 'prismqa' });
  } finally {
    socks4.server.close();
    echo.server.close();
  }
});

test('openUpstreamProxyTunnel & probeUpstreamProxyProtocol support real SOCKS5 with RFC 1929 auth', async () => {
  const echo = await startEchoServer();
  const socks5 = await startMockSocks5Server({ user: 'alice', pass: 'hunter2' });
  try {
    // Probe with wrong password fails cleanly
    const badProbe = await probeUpstreamProxyProtocol({
      enabled: true,
      protocol: 'socks5',
      host: '127.0.0.1',
      port: socks5.port,
      username: 'alice',
      password: 'wrong',
    });
    assert.equal(badProbe.ok, false);
    assert.match(badProbe.message, /authentication failed/i);

    // Probe with right password succeeds
    const okProbe = await probeUpstreamProxyProtocol({
      enabled: true,
      protocol: 'socks5',
      host: '127.0.0.1',
      port: socks5.port,
      username: 'alice',
      password: 'hunter2',
    });
    assert.equal(okProbe.ok, true);
    assert.match(okProbe.message, /RFC 1929 auth verified/i);

    // Full tunnel round-trip
    const { socket } = await openUpstreamProxyTunnel(
      {
        enabled: true,
        protocol: 'socks5',
        host: '127.0.0.1',
        port: socks5.port,
        username: 'alice',
        password: 'hunter2',
      },
      'echo.local',
      echo.port,
    );

    const reply = await new Promise<string>((resolve, reject) => {
      socket.once('data', (d) => resolve(d.toString('utf8')));
      socket.once('error', reject);
      socket.write('hello-socks5');
    });
    socket.destroy();

    assert.equal(reply, 'ECHO:hello-socks5');
    assert.deepEqual(socks5.seenTargets[0], { host: 'echo.local', port: echo.port });
  } finally {
    socks5.server.close();
    echo.server.close();
  }
});

test('openUpstreamProxyTunnel supports HTTP CONNECT proxy with Basic Proxy-Authorization', async () => {
  const echo = await startEchoServer();
  let seenAuth = '';
  const httpProxy = http.createServer();
  httpProxy.on('connect', (req, clientSocket, head) => {
    seenAuth = String(req.headers['proxy-authorization'] || '');
    const [host, portStr] = (req.url || '').split(':');
    const upstream = net.connect(Number(portStr), host === 'echo.local' ? '127.0.0.1' : host, () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length > 0) upstream.write(head);
      clientSocket.pipe(upstream);
      upstream.pipe(clientSocket);
    });
  });
  await new Promise<void>((resolve) => httpProxy.listen(0, '127.0.0.1', resolve));
  const proxyPort = (httpProxy.address() as net.AddressInfo).port;

  try {
    const { socket } = await openUpstreamProxyTunnel(
      {
        enabled: true,
        protocol: 'http',
        host: '127.0.0.1',
        port: proxyPort,
        username: 'qa',
        password: 'pw',
      },
      'echo.local',
      echo.port,
    );

    const reply = await new Promise<string>((resolve, reject) => {
      socket.once('data', (d) => resolve(d.toString('utf8')));
      socket.once('error', reject);
      socket.write('hello-http-connect');
    });
    socket.destroy();

    assert.equal(reply, 'ECHO:hello-http-connect');
    assert.equal(seenAuth, `Basic ${Buffer.from('qa:pw').toString('base64')}`);
  } finally {
    httpProxy.close();
    echo.server.close();
  }
});
