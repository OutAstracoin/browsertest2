import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import WebSocket from 'ws';
import type { WorkspaceBootstrapPayload } from '../src/shared/types';
import { EncryptedVaultStore, encryptJsonPayload } from './vault';

test('vault lock gates workbench data and proxy access across cold startup, unlock and relock', async (t) => {
  process.env.PRISMQA_EMBEDDED_SERVER = '1';
  const { startWorkbenchServer } = await import('../server');
  const dataDir = mkdtempSync(join(tmpdir(), 'prismqa-lock-'));
  const fixture = http.createServer((_req, res) => res.end('<title>Local fixture</title>'));
  fixture.on('connect', (req, client) => {
    if (req.url !== 'tunnel.test:443') return client.destroy();
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    client.on('end', () => client.end());
    client.on('error', () => client.destroy());
    return client;
  });
  fixture.listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  const address = fixture.address();
  assert.ok(address && typeof address !== 'string');
  const store = new EncryptedVaultStore(dataDir);
  const workspace = store.updateSnapshot((state) => {
    const active = state.profiles[1];
    active.autoSaveSession = false;
    active.upstreamProxy = { enabled: true, protocol: 'http', host: '127.0.0.1', port: address.port };
    return { ...state, activeProfileId: active.id };
  });
  const passphrase = 'local-vault-fixture';
  store.setPassphrase(passphrase);
  store.lock();
  const app = await startWorkbenchServer({ dataDir, port: 0, production: true, registerSignalHandlers: false });
  t.after(async () => {
    await app.shutdown();
    fixture.closeAllConnections();
    fixture.close();
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  });
  const api = (path: string, data?: unknown) => fetch(app.origin + '/api/' + path, {
    method: data === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data), signal: AbortSignal.timeout(20000),
  });
  const state = async () => (await (await api('state')).json()) as WorkspaceBootstrapPayload;
  const proxyStatus = () => new Promise<number | undefined>((resolve, reject) => {
    http.get({
      hostname: '127.0.0.1', port: app.proxyPort, path: app.origin + '/sandbox/shop',
      agent: false, signal: AbortSignal.timeout(3000),
    }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject);
  });
  const expectLocked = async () => {
    const snapshot = await state();
    assert.equal(snapshot.vault.unlocked, false);
    assert.equal(snapshot.workspace, null);
    assert.deepEqual(snapshot.browser.tabs, []);
    assert.deepEqual(snapshot.networkLogs, []);
    assert.deepEqual(snapshot.pendingIntercepts, []);
    assert.equal(snapshot.browser.profileId, '');
    assert.equal((await api('cookies')).status, 423);
    assert.equal((await api('browser/action', { action: 'reload' })).status, 423);
    assert.equal((await api('proxy/test', {})).status, 423);
    assert.equal(await proxyStatus(), 423);
    const ws = new WebSocket(app.origin.replace('http:', 'ws:') + '/ws');
    try {
      const [raw] = await once(ws, 'message', { signal: AbortSignal.timeout(5000) });
      const init = JSON.parse(raw.toString());
      assert.equal(init.type, 'init');
      assert.deepEqual(init.payload, snapshot);
    } finally {
      ws.terminate();
    }
  };
  await expectLocked();
  assert.equal((await api('vault/unlock', { passphrase: 'wrong' })).status, 401);
  assert.equal((await api('vault/unlock', { passphrase })).status, 200);
  const open = await state();
  assert.equal(open.browser.running, true);
  assert.equal(open.browser.profileId, workspace.activeProfileId);
  assert.equal(await proxyStatus(), 200);
  assert.equal((await api('cookies')).status, 200);
  const connect = http.request({
    hostname: '127.0.0.1', port: app.proxyPort, method: 'CONNECT', path: 'tunnel.test:443',
    agent: false, signal: AbortSignal.timeout(5000),
  });
  connect.end();
  const [response, tunnel] = await once(connect, 'connect');
  assert.equal(response.statusCode, 200);
  tunnel.resume();
  const active = open.workspace!.profiles[1];
  assert.equal((await api('profiles', { ...active, name: 'Updated name' })).status, 200);
  assert.equal(tunnel.destroyed, false);
  const closed = once(tunnel, 'close', { signal: AbortSignal.timeout(3000) });
  const changed = await api('profiles', {
    ...active, upstreamProxy: { ...active.upstreamProxy, username: 'rotated-fixture' },
  });
  assert.equal(changed.status, 200);
  await closed;
  const invalid = { ...workspace, profiles: [{ ...workspace.profiles[0], upstreamProxy: null }] };
  for (const bundle of [invalid, { encrypted: true, ciphertext: encryptJsonPayload(invalid, passphrase) }]) {
    assert.equal((await api('import', { bundle, passphrase })).status, 400);
    assert.equal((await state()).workspace?.activeProfileId, workspace.activeProfileId);
  }
  assert.equal((await api('vault/lock', {})).status, 200);
  await expectLocked();
  assert.equal((await api('vault/unlock', { passphrase })).status, 200);
  assert.equal((await state()).browser.activeTabId, open.browser.activeTabId);
});
