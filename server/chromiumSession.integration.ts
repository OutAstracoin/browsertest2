import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  createDefaultProfiles,
  createDefaultScrapeConfig,
  createDefaultScriptMonitorConfig,
} from '../src/shared/defaults';
import type { SavedSessionState } from '../src/shared/types';
import { ChromiumEngine } from './chromium';

test('Chromium restores storage once, only on the saved origin and in the original profile', async (t) => {
  // Serve both test origins from a loopback proxy without any upstream traffic.
  const fixture = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end('<!doctype html><title>Session fixture</title>');
  });
  fixture.on('connect', (_req, socket) => socket.destroy());
  fixture.listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  const address = fixture.address();
  assert.ok(address && typeof address !== 'string');
  const profilesRootDir = mkdtempSync(join(tmpdir(), 'prismqa-session-'));
  const [first, second] = createDefaultProfiles();
  const initialProfile = {
    ...first,
    savedSession: {
      savedAt: new Date().toISOString(),
      url: 'http://session.test/start',
      localStorage: { theme: 'saved' },
      sessionStorage: { step: 'saved' },
      cookies: [],
    },
  };
  const browser = new ChromiumEngine({
    proxyPort: address.port,
    localOrigin: 'http://session.test',
    profilesRootDir,
    initialProfile,
    initialPlugins: [],
    initialExtensions: [],
    initialScrapeConfig: createDefaultScrapeConfig(),
    initialScriptMonitorConfig: createDefaultScriptMonitorConfig(),
  });
  t.after(async () => {
    await browser.stop();
    fixture.closeAllConnections();
    fixture.close();
    rmSync(profilesRootDir, { recursive: true, force: true, maxRetries: 5 });
  });

  async function afterLoad(navigate: () => Promise<unknown>): Promise<SavedSessionState> {
    const [events] = await Promise.all([
      once(browser, 'auto-session-saved', { signal: AbortSignal.timeout(15000) }),
      navigate(),
    ]);
    assert.equal(events[0].profileId, browser.getStatus().profileId);
    return events[0].snapshot;
  }

  const other = await afterLoad(() => browser.launch(initialProfile, [], 'http://other.test/'));
  assert.deepEqual(other.localStorage, {});
  assert.deepEqual(other.sessionStorage, {});

  const expires = Math.floor(Date.now() / 1000) + 3600;
  await browser.setCookie({ name: 'fixture', value: 'original', domain: 'session.test', path: '/', expires });
  const saved = await afterLoad(() => browser.navigate(initialProfile.savedSession.url));
  assert.equal(saved.localStorage.theme, 'saved');
  assert.equal(saved.sessionStorage.step, 'saved');
  assert.equal(saved.cookies.find((cookie) => cookie.name === 'fixture')?.expires, expires);
  const change = await browser.evaluateConsoleExpression("localStorage.theme = 'new'; sessionStorage.step = 'new'");
  assert.ok(change.ok);
  await browser.clearAllCookies();
  const reloaded = await afterLoad(() => browser.reload());
  assert.equal(reloaded.localStorage.theme, 'new');
  assert.equal(reloaded.sessionStorage.step, 'new');
  assert.equal(reloaded.cookies.length, 0);

  const restored = await afterLoad(() => browser.restoreSessionSnapshot(saved, { navigate: true }));
  assert.equal(restored.localStorage.theme, 'saved');
  assert.equal(restored.sessionStorage.step, 'saved');
  const restoredCookie = restored.cookies.find((cookie) => cookie.name === 'fixture');
  assert.equal(restoredCookie?.value, 'original');
  assert.equal(restoredCookie.expires, expires);

  const switched = await afterLoad(() => browser.applyProfileSettings({ ...second, autoSaveSession: true }, []));
  assert.equal(browser.getStatus().profileId, second.id);
  assert.equal(new URL(switched.url).origin, 'http://session.test');
  assert.deepEqual(switched.localStorage, {});
  assert.deepEqual(switched.sessionStorage, {});
  assert.deepEqual(switched.cookies, []);
});
