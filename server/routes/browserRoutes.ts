import type { Express } from 'express';
import {
  MAX_CUSTOM_DEVICE_PRESETS,
  resolveProfileDeviceMetrics,
  sanitizeUserAgent,
  validateAndNormalizeCustomDevicePreset,
  type CustomDevicePresetInput,
} from '../../src/shared/devices';
import { validateUpstreamProxy } from '../../src/shared/rules';
import { clampCpuThrottleRate, normalizeNetworkThrottlePreset } from '../../src/shared/throttling';
import type { BrowserProfile, CookieItem, ThrottlingConfig } from '../../src/shared/types';
import { asyncRoute, HttpError, type WorkbenchContext } from '../context';
import { upsertItemById } from '../workspaceService';

export function registerBrowserRoutes(app: Express, ctx: WorkbenchContext): void {
  const {
    vault,
    workspaceService,
    chromium,
    getActiveSnapshot,
    getActiveProfile,
    getPlugins,
    getStatePayload,
    getBootstrapPayload,
    syncAllRuntimePolicies,
    broadcastWs,
  } = ctx;

  // State & Vault Routes
  app.get('/api/state', (_req, res) => {
    res.json(getBootstrapPayload());
  });

  app.post(
    '/api/vault/set-passphrase',
    asyncRoute((req, res) => {
      const summary = vault.setPassphrase(String(req.body?.passphrase || ''));
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ vault: summary });
    }, 400),
  );

  app.post(
    '/api/vault/lock',
    asyncRoute((_req, res) => {
      const summary = vault.lock();
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ vault: summary, workspace: null });
    }, 400),
  );

  app.post(
    '/api/vault/unlock',
    asyncRoute(async (req, res) => {
      const summary = vault.unlock(String(req.body?.passphrase || ''));
      const snap = getActiveSnapshot();
      await syncAllRuntimePolicies(snap);
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ vault: summary, workspace: snap });
    }, 401),
  );

  app.post(
    '/api/vault/reset',
    asyncRoute(async (_req, res) => {
      const summary = vault.resetToDefault();
      const snap = getActiveSnapshot();
      await syncAllRuntimePolicies(snap);
      await chromium.applyProfileSettings(getActiveProfile(), snap.plugins);
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ vault: summary, workspace: snap });
    }, 500),
  );

  // Browser Control & Multi-Tab Routes
  app.post(
    '/api/browser/navigate',
    asyncRoute(async (req, res) => {
      const target = await chromium.navigate(String(req.body?.url || ''));
      res.json({ url: target, browser: chromium.getStatus() });
    }, 400),
  );

  app.post(
    '/api/browser/action',
    asyncRoute(async (req, res) => {
      const action = String(req.body?.action || '');
      if (action === 'reload') await chromium.reload();
      else if (action === 'back') await chromium.goBack();
      else if (action === 'forward') await chromium.goForward();
      else if (action === 'restart')
        await chromium.launch(getActiveProfile(), getPlugins(), chromium.getStatus().currentUrl || '/sandbox/shop');
      else if (action === 'resume-challenge') chromium.resumeChallenge();
      else if (action === 'stop-automation') chromium.stopAutomation();
      res.json({ browser: chromium.getStatus() });
    }, 500),
  );

  app.post(
    '/api/browser/macro-recording',
    asyncRoute(async (req, res) => {
      await chromium.setMacroRecording(Boolean(req.body?.enabled));
      res.json({ browser: chromium.getStatus() });
    }, 500),
  );

  app.post(
    '/api/browser/throttling',
    asyncRoute(async (req, res) => {
      const throttling: ThrottlingConfig = {
        cpuRate: clampCpuThrottleRate(req.body?.cpuRate),
        networkPreset: normalizeNetworkThrottlePreset(req.body?.networkPreset),
      };
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        profiles: base.profiles.map((p) =>
          p.id === base.activeProfileId
            ? {
                ...p,
                throttling,
                offlineMode: throttling.networkPreset === 'offline',
                updatedAt: new Date().toISOString(),
              }
            : p,
        ),
      }));
      await chromium.setThrottling(throttling);
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace, browser: chromium.getStatus(), throttling });
    }, 400),
  );

  app.post(
    '/api/tabs',
    asyncRoute(async (req, res) => {
      const url = typeof req.body?.url === 'string' && req.body.url.trim() ? req.body.url : '/sandbox/shop';
      await chromium.createTab(url);
      res.json({ browser: chromium.getStatus() });
    }, 400),
  );

  app.post(
    '/api/tabs/:id/activate',
    asyncRoute(async (req, res) => {
      await chromium.activateTab(req.params.id || '');
      res.json({ browser: chromium.getStatus() });
    }, 400),
  );

  app.delete(
    '/api/tabs/:id',
    asyncRoute(async (req, res) => {
      await chromium.closeTab(req.params.id || '');
      res.json({ browser: chromium.getStatus() });
    }, 400),
  );

  // Cookie Management Routes (Live Chromium CDP)
  app.get(
    '/api/cookies',
    asyncRoute(async (_req, res) => {
      const cookies = await chromium.getCookies();
      res.json({ cookies });
    }, 500),
  );

  app.post(
    '/api/cookies',
    asyncRoute(async (req, res) => {
      const cookie = req.body as CookieItem;
      if (!cookie?.name) {
        throw new HttpError(400, 'Cookie name is required');
      }
      await chromium.setCookie(cookie);
      const cookies = await chromium.getCookies();
      res.json({ cookies });
    }, 400),
  );

  app.delete(
    '/api/cookies',
    asyncRoute(async (req, res) => {
      const name = String(req.query.name || '');
      const domain = String(req.query.domain || '');
      const pathVal = String(req.query.path || '/');
      if (req.query.all === 'true') {
        await chromium.clearAllCookies();
      } else {
        await chromium.deleteCookie(name, domain, pathVal);
      }
      const cookies = await chromium.getCookies();
      res.json({ cookies });
    }, 500),
  );

  // Profile Management & Session Persistence
  app.post(
    '/api/profiles/activate',
    asyncRoute(async (req, res) => {
      const profileId = String(req.body?.profileId || '');
      const nextWorkspace = workspaceService.mutate((base) => {
        if (!base.profiles.some((p) => p.id === profileId)) {
          throw new HttpError(404, 'Profile not found');
        }
        return { ...base, activeProfileId: profileId };
      });
      const active = nextWorkspace.profiles.find((p) => p.id === profileId)!;
      await chromium.launch(active, nextWorkspace.plugins, chromium.getStatus().currentUrl || '/sandbox/shop');
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace, browser: chromium.getStatus() });
    }, 400),
  );

  app.post(
    '/api/profiles',
    asyncRoute(async (req, res) => {
      const incoming = req.body as BrowserProfile;
      if (!incoming?.id || !incoming?.name) {
        throw new HttpError(400, 'Profile id and name are required');
      }
      const uaCheck = sanitizeUserAgent(incoming.userAgent);
      if (!uaCheck.valid) {
        throw new HttpError(400, uaCheck.error || 'Invalid User-Agent string');
      }
      const upstreamCheck = validateUpstreamProxy(incoming.upstreamProxy);
      if (!upstreamCheck.valid) {
        throw new HttpError(400, upstreamCheck.error || 'Invalid upstream proxy configuration');
      }

      const metrics = resolveProfileDeviceMetrics(incoming);
      const updated: BrowserProfile = {
        ...incoming,
        userAgent: uaCheck.value,
        viewportWidth: metrics.width,
        viewportHeight: metrics.height,
        deviceScaleFactor: metrics.deviceScaleFactor,
        isMobile: metrics.isMobile,
        hasTouch: metrics.hasTouch,
        updatedAt: new Date().toISOString(),
      };
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        profiles: upsertItemById(base.profiles, updated, 'append'),
      }));

      if (nextWorkspace.activeProfileId === updated.id) {
        await chromium.applyProfileSettings(updated, nextWorkspace.plugins);
        if (req.query.reload === '1' || req.query.reload === 'true') {
          await chromium.reload();
        }
      }
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace });
    }, 400),
  );

  app.delete(
    '/api/profiles/:id',
    asyncRoute(async (req, res) => {
      const id = req.params.id;
      const wasActive = getActiveSnapshot().activeProfileId === id;
      const nextWorkspace = workspaceService.mutate((base) => {
        if (base.profiles.length <= 1) {
          throw new HttpError(400, 'At least one profile must remain.');
        }
        const filtered = base.profiles.filter((p) => p.id !== id);
        const nextActiveId =
          base.activeProfileId === id ? filtered[0]?.id || base.activeProfileId : base.activeProfileId;
        return {
          ...base,
          activeProfileId: nextActiveId,
          profiles: filtered,
        };
      });
      if (wasActive) {
        const fallback =
          nextWorkspace.profiles.find((p) => p.id === nextWorkspace.activeProfileId) || nextWorkspace.profiles[0];
        if (fallback) {
          await chromium.launch(fallback, nextWorkspace.plugins, chromium.getStatus().currentUrl || '/sandbox/shop');
        }
      }
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace, browser: chromium.getStatus() });
    }, 400),
  );

  app.post(
    '/api/profiles/:id/save-session',
    asyncRoute(async (req, res) => {
      const snapshot = await chromium.captureSessionSnapshot();
      const nextWorkspace = workspaceService.mutate((base) => ({
        ...base,
        profiles: base.profiles.map((p) =>
          p.id === req.params.id ? { ...p, savedSession: snapshot, updatedAt: new Date().toISOString() } : p,
        ),
      }));
      res.json({ workspace: nextWorkspace, savedSession: snapshot });
    }, 500),
  );

  app.post(
    '/api/profiles/:id/restore-session',
    asyncRoute(async (req, res) => {
      const profile = getActiveSnapshot().profiles.find((p) => p.id === req.params.id);
      if (!profile?.savedSession) {
        throw new HttpError(404, 'No saved session found for this profile.');
      }
      await chromium.restoreSessionSnapshot(profile.savedSession);
      if (profile.savedSession.url && profile.savedSession.url.startsWith('http')) {
        await chromium.navigate(profile.savedSession.url);
      }
      res.json({ ok: true });
    }, 500),
  );

  // User-Defined Custom Device Presets (Persisted in Encrypted Local Vault)
  app.get('/api/device-presets', (_req, res) => {
    res.json({ customDevicePresets: workspaceService.getCustomDevicePresets() });
  });

  app.post(
    '/api/device-presets',
    asyncRoute((req, res) => {
      const incoming = (req.body || {}) as Partial<CustomDevicePresetInput>;
      const checked = validateAndNormalizeCustomDevicePreset(incoming);
      if (!checked.valid) {
        throw new HttpError(400, checked.error);
      }

      let savedPreset = checked.preset;
      const nextWorkspace = workspaceService.mutate((base) => {
        const existingList = base.customDevicePresets || [];
        const existing = existingList.find((item) => item.id === checked.preset.id);
        if (!existing && existingList.length >= MAX_CUSTOM_DEVICE_PRESETS) {
          throw new HttpError(400, `Cannot exceed ${MAX_CUSTOM_DEVICE_PRESETS} custom device presets.`);
        }
        savedPreset = {
          ...checked.preset,
          createdAt: existing?.createdAt || checked.preset.updatedAt,
        };
        return {
          ...base,
          customDevicePresets: upsertItemById(existingList, savedPreset, 'prepend'),
        };
      });

      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace, preset: savedPreset });
    }, 400),
  );

  app.delete(
    '/api/device-presets/:id',
    asyncRoute((req, res) => {
      const id = String(req.params.id || '').trim();
      if (!id) {
        throw new HttpError(400, 'Device preset id is required.');
      }

      const nextWorkspace = workspaceService.mutate((base) => {
        const existingList = base.customDevicePresets || [];
        if (!existingList.some((item) => item.id === id)) {
          throw new HttpError(404, 'Custom device preset not found.');
        }
        return {
          ...base,
          customDevicePresets: existingList.filter((item) => item.id !== id),
          profiles: base.profiles.map((p) => (p.devicePresetId === id ? { ...p, devicePresetId: undefined } : p)),
        };
      });

      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace });
    }, 400),
  );
}
