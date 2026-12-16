import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  applyPluginNetworkRules,
  buildExtensionInitScripts,
  buildPrivacyInitScript,
  buildRuntimeTelemetryScript,
  formatExternalScrapeLogLine,
  macroStepsToPlaywrightCode,
  normalizeNavigationUrl,
  parseUpstreamProxyUrl,
  parseAutomationScript,
  sanitizeLogFileName,
  shouldBlockScriptUrl,
  shouldScrapeUrl,
  stepsToAutomationScript,
  validateUpstreamProxy,
  validateWorkspaceImport,
} from './rules';
import {
  createDefaultExtensions,
  createDefaultPlugins,
  createDefaultProfiles,
  createDefaultScrapeConfig,
  createDefaultScriptMonitorConfig,
  createInitialWorkspaceSnapshot,
  DEVICE_PRESETS,
} from './defaults';
import { EncryptedVaultStore, decryptJsonPayload, encryptJsonPayload } from '../../server/vault';

test('normalizeNavigationUrl handles relative sandbox paths and blocks dangerous schemes', () => {
  const rel = normalizeNavigationUrl('/sandbox/shop', 'http://127.0.0.1:3000');
  assert.equal(rel.valid, true);
  assert.equal(rel.normalizedUrl, 'http://127.0.0.1:3000/sandbox/shop');

  const jsScheme = normalizeNavigationUrl('javascript:alert(1)');
  assert.equal(jsScheme.valid, false);

  const metaIp = normalizeNavigationUrl('http://169.254.169.254/latest/meta-data/');
  assert.equal(metaIp.valid, false);
});

test('validateUpstreamProxy rejects invalid ports and metadata host', () => {
  assert.equal(validateUpstreamProxy({ enabled: false, protocol: 'http', host: '', port: 0 }).valid, true);
  assert.equal(validateUpstreamProxy({ enabled: true, protocol: 'http', host: 'proxy.local', port: 8080 }).valid, true);
  assert.equal(validateUpstreamProxy({ enabled: true, protocol: 'http', host: '169.254.169.254', port: 8080 }).valid, false);
  assert.equal(validateUpstreamProxy({ enabled: true, protocol: 'http', host: 'proxy.local', port: 99999 }).valid, false);
});

test('applyPluginNetworkRules injects headers, tags, and blocks matching URLs', () => {
  const plugins = createDefaultPlugins().map((p) =>
    p.id === 'plugin-tracker-blocker' ? { ...p, enabled: true } : p,
  );
  const res1 = applyPluginNetworkRules('http://127.0.0.1:3000/sandbox/shop', { Accept: 'text/html' }, plugins);
  assert.equal(res1.blocked, false);
  assert.equal(res1.headers['X-Prism-Inspected'], 'true');

  const res2 = applyPluginNetworkRules('https://example.com/analytics/collect', {}, plugins);
  assert.equal(res2.blocked, true);
  assert.ok(res2.tags.includes('Blocked-Tracker'));
});

test('buildPrivacyInitScript injects WebRTC protection and fingerprint spoofing', () => {
  const [profile] = createDefaultProfiles();
  profile.webrtcMode = 'strict-block';
  const script = buildPrivacyInitScript(profile, createDefaultPlugins());
  assert.ok(script.includes('strict-block'));
  assert.ok(script.includes('RTCPeerConnection'));
  assert.ok(script.includes(profile.fingerprint.webglRenderer));
  assert.ok(script.includes('HTMLCanvasElement.prototype.toDataURL'));
});

test('parseAutomationScript and stepsToAutomationScript roundtrip cleanly', () => {
  const source = [
    "await goto('/sandbox/login');",
    "await fill('#email', 'qa@prism.dev');",
    "await click('[data-testid=\"submit\"]');",
    'await wait(400);',
    "await assertText('#status', 'Signed in');",
    "await pauseForChallenge('[data-qa-challenge]');",
  ].join('\n');

  const parsed = parseAutomationScript(source);
  assert.equal(parsed.length, 6);
  assert.equal(parsed[1].action, 'fill');
  assert.equal(parsed[1].selector, '#email');
  assert.equal(parsed[1].value, 'qa@prism.dev');

  const serialized = stepsToAutomationScript(parsed);
  assert.ok(serialized.includes("await fill('#email', 'qa@prism.dev');"));

  const [profile] = createDefaultProfiles();
  const pw = macroStepsToPlaywrightCode('Login Smoke', '/sandbox/login', parsed, profile);
  assert.ok(pw.includes("import { test, expect } from '@playwright/test';"));
  assert.ok(pw.includes("await page.locator('#email').fill('qa@prism.dev');"));
});

test('AES-256-GCM vault encrypts, locks, unlocks, and rejects wrong passphrase', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prism-vault-test-'));
  try {
    const store = new EncryptedVaultStore(tmpDir);
    assert.equal(store.getSummary().unlocked, true);

    store.setPassphrase('hunter2-qa');
    store.lock();
    assert.equal(store.getSummary().unlocked, false);
    assert.equal(store.getSnapshot(), null);

    assert.throws(() => store.unlock('wrong-pass'));
    store.unlock('hunter2-qa');
    assert.equal(store.getSummary().unlocked, true);
    assert.ok((store.getSnapshot()?.profiles.length || 0) >= 3);

    const payload = { secret: 'token-123' };
    const enc = encryptJsonPayload(payload, 'bundle-key');
    const dec = decryptJsonPayload<{ secret: string }>(enc, 'bundle-key');
    assert.equal(dec.secret, 'token-123');
    assert.throws(() => decryptJsonPayload(enc, 'bad-key'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('validateWorkspaceImport validates plain and encrypted export bundles', () => {
  const [profile] = createDefaultProfiles();
  const plainCheck = validateWorkspaceImport({
    schemaVersion: 1,
    encrypted: false,
    payload: {
      version: 1,
      activeProfileId: profile.id,
      profiles: [profile],
      suites: [],
      plugins: [],
      recordings: [],
    },
  });
  assert.equal(plainCheck.valid, true);
  assert.equal(plainCheck.snapshot?.profiles[0].id, profile.id);

  const invalidCheck = validateWorkspaceImport({ profiles: [] });
  assert.equal(invalidCheck.valid, false);
});

test('import keeps persistent headers and custom devices and rejects broken or overlapping profiles', () => {
  const workspace = createInitialWorkspaceSnapshot();
  workspace.customDevicePresets = [{ ...DEVICE_PRESETS[0], id: 'custom-fixture', isCustom: true }];
  const [profile] = workspace.profiles;
  const header = {
    id: 'keep-me', name: 'X-Example', value: 'sample', enabled: true, scope: 'all' as const,
    domainPattern: '', overwrite: true, updatedAt: profile.updatedAt,
  };
  const imported = validateWorkspaceImport({ payload: { ...workspace, proxyHeaderRules: [header] } });
  assert.deepEqual(imported.snapshot?.proxyHeaderRules, [header]);
  assert.deepEqual(imported.snapshot?.customDevicePresets, workspace.customDevicePresets);
  for (const invalid of [
    { ...profile, upstreamProxy: { ...profile.upstreamProxy, enabled: true, port: -1 } },
    { ...profile, fingerprint: null }, { ...profile, customHeaders: null },
    { ...profile, id: '' }, { ...profile, id: 42 },
  ]) {
    assert.equal(validateWorkspaceImport({ profiles: [invalid] }).valid, false);
  }
  for (const [first, second] of [['same', 'same'], ['profile-a', 'PROFILE-A'], ['a.b', 'a_b']]) {
    assert.equal(validateWorkspaceImport({ profiles: [{ ...profile, id: first }, { ...profile, id: second }] }).valid, false);
  }
});

test('proxy URL parsing preserves explicit port 80 even when URL normalizes it away', () => {
  for (const url of ['proxy.test:80', 'https://proxy.test:80', 'socks5://name:pass@[::1]:80/']) {
    assert.equal(parseUpstreamProxyUrl(url).config?.port, 80);
  }
  assert.equal(parseUpstreamProxyUrl('http://proxy.test/').config?.port, 8080);
});

test('shouldScrapeUrl enforces master toggle and excluded URL / domain rules', () => {
  const cfg = createDefaultScrapeConfig();
  assert.equal(shouldScrapeUrl('https://example.com/api/data', cfg), true);
  assert.equal(shouldScrapeUrl('about:blank', cfg), false);

  cfg.excludedUrlRules = [
    { id: 'r1', pattern: 'example.com', enabled: true },
    { id: 'r2', pattern: '*.telemetry.org', enabled: true },
    { id: 'r3', pattern: 'disabled.net', enabled: false },
  ];
  assert.equal(shouldScrapeUrl('https://example.com/page', cfg), false);
  assert.equal(shouldScrapeUrl('https://sub.example.com/collect', cfg), false);
  assert.equal(shouldScrapeUrl('https://events.telemetry.org/v1', cfg), false);
  assert.equal(shouldScrapeUrl('https://disabled.net/ok', cfg), true);
  assert.equal(shouldScrapeUrl('http://127.0.0.1:3000/sandbox/lab', cfg), true);

  cfg.enabled = false;
  assert.equal(shouldScrapeUrl('http://127.0.0.1:3000/sandbox/lab', cfg), false);
});

test('shouldBlockScriptUrl, sanitizeLogFileName, and external log formatting behave safely', () => {
  const scriptCfg = createDefaultScriptMonitorConfig();
  scriptCfg.blockedUrlPatterns = ['evil-bundle.js', 'tracker.js'];
  assert.equal(shouldBlockScriptUrl('https://cdn.site/evil-bundle.js?v=1', scriptCfg), true);
  assert.equal(shouldBlockScriptUrl('http://127.0.0.1:3000/app.js', scriptCfg), false);
  scriptCfg.enabled = false;
  assert.equal(shouldBlockScriptUrl('https://cdn.site/evil-bundle.js', scriptCfg), false);

  assert.equal(sanitizeLogFileName('../../etc/passwd'), 'etc_passwd.txt');
  assert.equal(sanitizeLogFileName('my-audit-log.txt'), 'my-audit-log.txt');

  const line = formatExternalScrapeLogLine({
    timestamp: '2026-12-12T00:00:00.000Z',
    category: 'STORAGE:localStorage',
    url: 'http://127.0.0.1:3000/sandbox/lab',
    summary: 'set key=token',
    detail: 'old=\nnew=abc',
  });
  assert.ok(line.startsWith('[2026-12-12T00:00:00.000Z] [STORAGE:localStorage] [http://127.0.0.1:3000/sandbox/lab]'));
  assert.ok(!line.includes('\n'));
});

test('buildExtensionInitScripts and buildRuntimeTelemetryScript compose valid guest hooks', () => {
  const exts = createDefaultExtensions();
  const extScript = buildExtensionInitScripts(exts);
  assert.ok(extScript.includes('__PRISM_EXTENSION_ACTIVE__'));
  assert.ok(extScript.includes('data-prism-a11y'));

  const disabledOnly = exts.map((e) => ({ ...e, enabled: false }));
  assert.equal(buildExtensionInitScripts(disabledOnly), '');

  const scrapeCfg = createDefaultScrapeConfig();
  const scriptCfg = createDefaultScriptMonitorConfig();
  scriptCfg.blockDynamicEval = true;
  scriptCfg.blockWasm = true;
  const telemetry = buildRuntimeTelemetryScript(scrapeCfg, scriptCfg);
  assert.ok(telemetry.includes('__prismStorageTelemetry'));
  assert.ok(telemetry.includes('__prismMessageTelemetry'));
  assert.ok(telemetry.includes('__prismScriptEvent'));
  assert.ok(telemetry.includes('"blockDynamicEval":true'));
  assert.ok(telemetry.includes('"blockWasm":true'));
});
