import { isDeepStrictEqual } from 'node:util';
import type { Express } from 'express';
import {
  MAX_CUSTOM_DEVICE_PRESETS,
  resolveProfileDeviceMetrics,
  validateAndNormalizeCustomDevicePreset,
  type CustomDevicePresetInput,
} from '../../src/shared/devices';
import { profileSettingsError } from '../../src/shared/rules';
import { clampCpuThrottleRate, normalizeNetworkThrottlePreset, profileNetworkSettings } from '../../src/shared/throttling';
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
    res.set('Cache-Control', 'no-store').json(getBootstrapPayload());
  });

  app.post(
    '/api/vault/set-passphrase',
    asyncRoute((req, res) => {
      const summary = vault.setPassphrase(String(req.body?.passphrase || ''));
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ vault: summary });
    }, 400),
  );

  function lockWorkspace() {
    const summary = vault.lock();
    ctx.disconnectProxyClients();
    chromium.stopAutomation();
    broadcastWs({ type: 'state-sync', payload: getBootstrapPayload() });
    return summary;
  }

  app.post(
    '/api/vault/lock',
    asyncRoute((_req, res) => {
      res.json({ vault: lockWorkspace(), workspace: null });
    }, 400),
  );

  async function activateVaultWorkspace() {
    const snapshot = getActiveSnapshot();
    await syncAllRuntimePolicies(snapshot);
    if (chromium.getStatus().running) await chromium.applyProfileSettings(getActiveProfile(), snapshot.plugins);
    else await chromium.launch(getActiveProfile(), snapshot.plugins);
    const current = getBootstrapPayload();
    broadcastWs({ type: 'state-sync', payload: current });
    return current;
  }

  app.post(
    '/api/vault/unlock',
    asyncRoute(async (req, res) => {
      try {
        vault.unlock(String(req.body?.passphrase || ''));
      } catch {
        throw new HttpError(401, 'Invalid vault passphrase.');
      }
      try {
        const { vault: summary, workspace } = await activateVaultWorkspace();
        res.json({ vault: summary, workspace });
      } catch (error) {
        if (vault.getSummary().hasCustomPassphrase) lockWorkspace();
        throw error;
      }
    }, 500),
  );

  app.post(
    '/api/vault/reset',
    asyncRoute(async (_req, res) => {
      vault.resetToDefault();
      ctx.disconnectProxyClients();
      const { vault: summary, workspace } = await activateVaultWorkspace();
      res.json({ vault: summary, workspace });
    }, 500),
  );

  // Sandbox pages and the vault endpoints above remain available on locked startup.
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!vault.getSnapshot()) {
      res.status(423).json({ error: 'Unlock the vault before accessing the workbench.' });
      return;
    }
    next();
  });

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
      else throw new HttpError(400, 'Unknown browser action.');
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
            ? { ...p, ...profileNetworkSettings(p, throttling), updatedAt: new Date().toISOString() }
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
      ctx.disconnectProxyClients();
      await chromium.launch(active, nextWorkspace.plugins, chromium.getStatus().currentUrl || '/sandbox/shop');
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace, browser: chromium.getStatus() });
    }, 400),
  );

  app.post(
    '/api/profiles',
    asyncRoute(async (req, res) => {
      const incoming = req.body as BrowserProfile;
      const error = profileSettingsError(incoming);
      if (error) throw new HttpError(400, error);

      const metrics = resolveProfileDeviceMetrics(incoming);
      const updated: BrowserProfile = {
        ...incoming,
        userAgent: incoming.userAgent.trim(),
        viewportWidth: metrics.width,
        viewportHeight: metrics.height,
        deviceScaleFactor: metrics.deviceScaleFactor,
        isMobile: metrics.isMobile,
        hasTouch: metrics.hasTouch,
        updatedAt: new Date().toISOString(),
      };
      const previous = getActiveProfile().upstreamProxy;
      const nextWorkspace = workspaceService.saveProfileSettings(updated);

      if (nextWorkspace.activeProfileId === updated.id) {
        // Existing CONNECT tunnels keep their original upstream until the client reconnects.
        if ((previous?.enabled || updated.upstreamProxy.enabled) && !isDeepStrictEqual(previous, updated.upstreamProxy)) {
          ctx.disconnectProxyClients();
        }
        await chromium.applyProfileSettings(getActiveProfile(), nextWorkspace.plugins);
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
        ctx.disconnectProxyClients();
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

  function requireSessionProfile(id: string) {
    const workspace = vault.getSnapshot();
    if (!workspace) throw new HttpError(423, 'Unlock the vault before accessing a session.');
    const profile = workspace.profiles.find((item) => item.id === id);
    if (!profile) throw new HttpError(404, 'Profile not found.');
    const browser = chromium.getStatus();
    if (!browser.running || workspace.activeProfileId !== id || browser.profileId !== id) {
      throw new HttpError(409, 'Activate this profile and wait for Chromium to start before accessing its session.');
    }
    return profile;
  }

  app.post(
    '/api/profiles/:id/save-session',
    asyncRoute(async (req, res) => {
      const profile = requireSessionProfile(req.params.id);
      const snapshot = await chromium.captureSessionSnapshot();
      const nextWorkspace = workspaceService.saveProfileSession(profile.id, snapshot);
      if (!nextWorkspace) throw new HttpError(409, 'The active workspace changed during capture.');
      broadcastWs({ type: 'state-sync', payload: getStatePayload() });
      res.json({ workspace: nextWorkspace, savedSession: snapshot });
    }, 500),
  );

  app.post(
    '/api/profiles/:id/restore-session',
    asyncRoute(async (req, res) => {
      const profile = requireSessionProfile(req.params.id);
      if (!profile.savedSession) {
        throw new HttpError(404, 'No saved session found for this profile.');
      }
      await chromium.restoreSessionSnapshot(profile.savedSession, { navigate: true });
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
