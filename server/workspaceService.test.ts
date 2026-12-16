import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request, Response } from 'express';
import { createInitialWorkspaceSnapshot } from '../src/shared/defaults';
import type { WorkspaceSnapshot } from '../src/shared/types';
import { asyncRoute, HttpError, resolveErrorStatus } from './context';
import {
  normalizeScrapeZipOptions,
  parseScrapeZipOptionsFromQuery,
  upsertItemById,
  WorkspaceService,
} from './workspaceService';

test('HttpError and asyncRoute preserve explicit 4xx status codes and fallback statuses', async () => {
  assert.equal(resolveErrorStatus(new HttpError(404, 'Not found')), 404);
  assert.equal(resolveErrorStatus(new Error('boom'), 400), 400);
  assert.equal(resolveErrorStatus('raw string', 500), 500);

  let capturedStatus = 0;
  let capturedBody: unknown = null;
  const mockRes = {
    headersSent: false,
    status(code: number) {
      capturedStatus = code;
      return this;
    },
    json(body: unknown) {
      capturedBody = body;
      return this;
    },
  } as unknown as Response;

  const handler = asyncRoute(async () => {
    throw new HttpError(401, 'Invalid passphrase');
  }, 500);

  await handler({} as Request, mockRes, assert.fail);
  assert.equal(capturedStatus, 401);
  assert.deepEqual(capturedBody, { error: 'Invalid passphrase' });

  const syncHandler = asyncRoute(() => { throw new Error('Bad input'); }, 400);
  await syncHandler({} as Request, mockRes, assert.fail);
  assert.equal(capturedStatus, 400);
  assert.deepEqual(capturedBody, { error: 'Bad input' });
});

test('upsertItemById updates matching items in place and respects prepend/append order', () => {
  const base = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }];
  const prepended = upsertItemById(base, { id: 'c', label: 'C' }, 'prepend');
  assert.deepEqual(prepended.map((x) => x.id), ['c', 'a', 'b']);

  const appended = upsertItemById(base, { id: 'c', label: 'C' }, 'append');
  assert.deepEqual(appended.map((x) => x.id), ['a', 'b', 'c']);

  const updated = upsertItemById(base, { id: 'b', label: 'B-updated' }, 'prepend');
  assert.deepEqual(updated, [{ id: 'a', label: 'A' }, { id: 'b', label: 'B-updated' }]);
});

test('parseScrapeZipOptionsFromQuery and normalizeScrapeZipOptions handle default-true flags cleanly', () => {
  assert.deepEqual(parseScrapeZipOptionsFromQuery({ assets: '0', logFile: 'false', network: '1' }), {
    includeAssets: false,
    includeNetwork: true,
    includeStorage: true,
    includeMessaging: true,
    includeScripts: true,
    includeLogFile: false,
  });

  assert.deepEqual(normalizeScrapeZipOptions({ includeMessaging: false }), {
    includeAssets: true,
    includeNetwork: true,
    includeStorage: true,
    includeMessaging: false,
    includeScripts: true,
    includeLogFile: true,
  });
});

function createWorkspaceService(storedSnapshot = createInitialWorkspaceSnapshot()) {
  return new WorkspaceService({
    getSnapshot: () => storedSnapshot,
    getSummary: () => ({
      initialized: true,
      unlocked: true,
      hasCustomPassphrase: false,
      algorithm: 'AES-256-GCM + scrypt',
      lastSavedAt: new Date().toISOString(),
    }),
    updateSnapshot: (updater: (ws: WorkspaceSnapshot) => WorkspaceSnapshot) => {
      storedSnapshot = updater(storedSnapshot);
      return storedSnapshot;
    },
  });
}

test('settings updates preserve newer sessions and duplicated profiles start without a session', () => {
  const service = createWorkspaceService();
  const draft = service.getActiveProfile();
  const snapshot = {
    savedAt: new Date().toISOString(), url: 'https://example.test/', cookies: [],
    localStorage: { theme: 'dark' }, sessionStorage: {},
  };
  assert.ok(service.saveProfileSession(draft.id, snapshot));
  service.saveProfileSettings({ ...draft, name: 'Updated' });
  assert.equal(service.getActiveProfile().name, 'Updated');
  assert.deepEqual(service.getActiveProfile().savedSession, snapshot);

  const next = service.saveProfileSettings({ ...service.getActiveProfile(), id: 'copy' });
  assert.equal(next.profiles.at(-1)?.id, 'copy');
  assert.equal(next.profiles.at(-1)?.savedSession, undefined);
  service.mutate((base) => ({ ...base, activeProfileId: 'copy' }));
  assert.equal(service.saveProfileSession(draft.id, { ...snapshot, localStorage: {} }), null);
  assert.deepEqual(service.getActiveSnapshot().profiles[0].savedSession, snapshot);
  assert.equal(service.getActiveProfile().savedSession, undefined);
});

test('profile saves reject duplicate Chromium directories before changing the workspace', () => {
  const service = createWorkspaceService();
  const active = service.getActiveProfile();
  const before = service.getActiveSnapshot().profiles.length;
  assert.throws(() => service.saveProfileSettings({ ...active, id: active.id.toUpperCase() }), /directory/);
  assert.equal(service.getActiveSnapshot().profiles.length, before);
});

test('WorkspaceService syncAllRuntimePolicies propagates every policy including proxyHeaderRules', async () => {
  const storedSnapshot = createInitialWorkspaceSnapshot();
  storedSnapshot.proxyHeaderRules = [
    {
      id: 'ph-1',
      name: 'X-Tenant',
      value: 'qa-alpha',
      scope: 'all',
      domainPattern: '',
      enabled: true,
      overwrite: true,
      updatedAt: new Date().toISOString(),
    },
  ];

  const service = createWorkspaceService(storedSnapshot);
  let syncedPolicies: Record<string, unknown> | null = null;
  let syncedExtCount = 0;

  await service.syncAllRuntimePolicies({
    chromium: {
      updateRuntimePolicies: async (opts) => {
        syncedPolicies = opts as Record<string, unknown>;
      },
    },
    extensionStore: {
      syncAll: (exts) => {
        syncedExtCount = exts.length;
      },
    },
  });

  assert.ok(syncedPolicies);
  assert.ok(Array.isArray((syncedPolicies as Record<string, unknown>).proxyHeaderRules));
  assert.equal(((syncedPolicies as Record<string, unknown>).proxyHeaderRules as Array<{ id: string }>)[0].id, 'ph-1');
  assert.ok('scrapeConfig' in syncedPolicies);
  assert.ok('scriptMonitorConfig' in syncedPolicies);
  assert.ok('interceptorConfig' in syncedPolicies);
  assert.ok('oauthTokens' in syncedPolicies);
  assert.ok('mockRules' in syncedPolicies);
  assert.ok('extensions' in syncedPolicies);
  assert.ok(syncedExtCount >= 1);
});
