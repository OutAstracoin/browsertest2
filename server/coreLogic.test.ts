import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { Request, Response } from 'express';
import { createInitialWorkspaceSnapshot, normalizeWorkspaceSnapshot } from '../src/shared/defaults';
import type { WorkspaceSnapshot } from '../src/shared/types';
import { asyncRoute } from './context';
import { parseConnectTarget } from './proxy';
import { EncryptedVaultStore } from './vault';

test('normalizeWorkspaceSnapshot fills missing fields and repairs activeProfileId', () => {
  const base = createInitialWorkspaceSnapshot();
  const legacy = {
    version: 1,
    activeProfileId: 'non-existent-profile',
    profiles: [
      {
        ...base.profiles[0],
        throttling: undefined,
        tlsFingerprint: undefined,
      },
    ],
    suites: base.suites,
    plugins: base.plugins,
    recordings: [],
  } as unknown as WorkspaceSnapshot;

  const normalized = normalizeWorkspaceSnapshot(legacy);
  assert.equal(normalized.activeProfileId, base.profiles[0].id);
  assert.ok(normalized.profiles[0].throttling);
  assert.equal(normalized.profiles[0].throttling?.cpuRate, 1);
  assert.ok(normalized.profiles[0].tlsFingerprint);
  assert.ok(Array.isArray(normalized.mockRules));
  assert.ok(Array.isArray(normalized.oauthTokens));
  assert.ok(normalized.interceptorConfig);
  assert.ok(normalized.scrapeConfig);
  assert.ok(normalized.scriptMonitorConfig);
  assert.ok(Array.isArray(normalized.extensions));
  assert.ok(Array.isArray(normalized.loadTestSuites));

  const emptyProfiles = normalizeWorkspaceSnapshot({
    ...base,
    activeProfileId: 'missing',
    profiles: [],
  });
  assert.ok(emptyProfiles.profiles.length >= 1);
  assert.equal(emptyProfiles.activeProfileId, emptyProfiles.profiles[0].id);
});

test('parseConnectTarget handles IPv4, hostnames, IPv6 brackets, and rejects invalid ports', () => {
  assert.deepEqual(parseConnectTarget('example.com:8443'), { host: 'example.com', port: 8443 });
  assert.deepEqual(parseConnectTarget('example.com'), { host: 'example.com', port: 443 });
  assert.deepEqual(parseConnectTarget('127.0.0.1:3000'), { host: '127.0.0.1', port: 3000 });
  assert.deepEqual(parseConnectTarget('[::1]:8443'), { host: '::1', port: 8443 });
  assert.deepEqual(parseConnectTarget('[2001:db8::1]'), { host: '2001:db8::1', port: 443 });

  assert.equal(parseConnectTarget(''), null);
  assert.equal(parseConnectTarget('   '), null);
  assert.equal(parseConnectTarget('example.com:0'), null);
  assert.equal(parseConnectTarget('example.com:70000'), null);
  assert.equal(parseConnectTarget('example.com:notaport'), null);
  assert.equal(parseConnectTarget('[::1'), null);
  assert.equal(parseConnectTarget('[]:443'), null);
});

test('EncryptedVaultStore persists with strict permissions, supports lock/unlock, and backs up corrupted files', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prismqa-vault-test-'));
  try {
    const store = new EncryptedVaultStore(tempDir);
    const vaultPath = path.join(tempDir, 'vault.enc.json');
    assert.equal(fs.existsSync(vaultPath), true);

    if (process.platform !== 'win32') {
      const mode = fs.statSync(vaultPath).mode & 0o777;
      assert.equal(mode, 0o600);
    }

    store.setPassphrase('super-secret-pass');
    store.lock();
    assert.equal(store.getSnapshot(), null);
    assert.throws(() => store.unlock('wrong-pass'), /Invalid vault passphrase/);

    store.unlock('super-secret-pass');
    assert.ok(store.getSnapshot());

    // Simulate a corrupted vault file and verify backup + recovery
    fs.writeFileSync(vaultPath, '{not-valid-json', 'utf8');
    const recovered = new EncryptedVaultStore(tempDir);
    assert.ok(recovered.getSnapshot());
    const files = fs.readdirSync(tempDir);
    assert.ok(
      files.some((f) => f.startsWith('vault.enc.json.corrupt.')),
      'Expected corrupted vault backup file to be created',
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('failed vault writes preserve the last committed settings and passphrase', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prismqa-vault-write-'));
  try {
    const vault = new EncryptedVaultStore(dir);
    vault.setPassphrase('  original-fixture  ');
    const previous = vault.getSnapshot();
    // An occupied temp-file path deterministically fails writes even with elevated filesystem permissions.
    fs.mkdirSync(path.join(dir, 'vault.enc.json.tmp'));
    assert.throws(() => vault.updateSnapshot((state) => ({ ...state, activeProfileId: state.profiles[1].id })));
    assert.throws(() => vault.setPassphrase('replacement-fixture'));
    assert.throws(() => vault.resetToDefault());
    assert.equal(vault.getSnapshot(), previous);
    vault.lock();
    assert.throws(() => vault.unlock('replacement-fixture'));
    assert.equal(vault.unlock('  original-fixture  ').unlocked, true);
    assert.deepEqual(vault.getSnapshot(), normalizeWorkspaceSnapshot(previous!));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('asyncRoute catches rejected promises and sends HTTP 500 JSON error', async () => {
  let statusCode = 0;
  let body: unknown = null;
  const fakeRes = {
    headersSent: false,
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
  } as unknown as Response;

  const middleware = asyncRoute(async () => {
    throw new Error('Synthetic async failure');
  });

  await middleware({} as Request, fakeRes, assert.fail);

  assert.equal(statusCode, 500);
  assert.deepEqual(body, { error: 'Synthetic async failure' });
});
