import type {
  BrowserProfile,
  DeviceCategory,
  DeviceFoldVariant,
  DevicePreset,
  TlsPresetId,
  UserAgentPreset,
} from './types';
import {
  DEVICE_CATEGORIES,
  DEVICE_PRESETS,
  USER_AGENT_PRESETS,
  type DeviceCategoryFilter,
} from './deviceCatalog';

export { DEVICE_CATEGORIES, DEVICE_PRESETS, USER_AGENT_PRESETS, type DeviceCategoryFilter };

export const MAX_USER_AGENT_LENGTH = 1024;
export const MIN_VIEWPORT_WIDTH = 240;
export const MAX_VIEWPORT_WIDTH = 3840;
export const MIN_VIEWPORT_HEIGHT = 240;
export const MAX_VIEWPORT_HEIGHT = 2160;
export const MIN_DEVICE_SCALE_FACTOR = 1;
export const MAX_DEVICE_SCALE_FACTOR = 4;
export const MAX_CUSTOM_DEVICE_PRESETS = 100;
export const MAX_DEVICE_PRESET_NAME_LENGTH = 64;

export function sanitizeUserAgent(raw: string): { valid: boolean; value: string; error?: string } {
  if (typeof raw !== 'string') {
    return { valid: false, value: '', error: 'User-Agent must be a string.' };
  }
  if (/[\r\n\0]/.test(raw)) {
    return { valid: false, value: '', error: 'User-Agent cannot contain newline or null characters.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, value: '', error: 'User-Agent cannot be empty.' };
  }
  if (trimmed.length > MAX_USER_AGENT_LENGTH) {
    return {
      valid: false,
      value: trimmed.slice(0, MAX_USER_AGENT_LENGTH),
      error: `User-Agent cannot exceed ${MAX_USER_AGENT_LENGTH} characters.`,
    };
  }
  return { valid: true, value: trimmed };
}

export function clampViewportDimension(value: unknown, min: number, max: number, fallback: number): number {
  const num = Math.round(Number(value));
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.max(min, Math.min(max, num));
}

export function clampDeviceScaleFactor(value: unknown, fallback = 1): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  const clamped = Math.max(MIN_DEVICE_SCALE_FACTOR, Math.min(MAX_DEVICE_SCALE_FACTOR, num));
  return Math.round(clamped * 1000) / 1000;
}

export function resolveProfileDeviceMetrics(profile: BrowserProfile): {
  width: number;
  height: number;
  deviceScaleFactor: number;
  isMobile: boolean;
  hasTouch: boolean;
} {
  const width = clampViewportDimension(profile.viewportWidth, MIN_VIEWPORT_WIDTH, MAX_VIEWPORT_WIDTH, 1280);
  const height = clampViewportDimension(profile.viewportHeight, MIN_VIEWPORT_HEIGHT, MAX_VIEWPORT_HEIGHT, 800);
  const deviceScaleFactor = clampDeviceScaleFactor(profile.deviceScaleFactor, 1);
  const isMobile = typeof profile.isMobile === 'boolean' ? profile.isMobile : width <= 480;
  const hasTouch = typeof profile.hasTouch === 'boolean' ? profile.hasTouch : isMobile;
  return { width, height, deviceScaleFactor, isMobile, hasTouch };
}

const BUILTIN_DEVICE_ID_SET = new Set(DEVICE_PRESETS.map((d) => d.id));
const VALID_DEVICE_CATEGORIES = new Set<DeviceCategory>(['mobile', 'tablet', 'foldable', 'desktop', 'bot']);
const VALID_FOLD_VARIANTS = new Set<DeviceFoldVariant>(['book', 'clamshell', 'dual-screen', 'cover']);
const VALID_TLS_PRESETS = new Set<TlsPresetId>(['native', 'chrome-134', 'firefox-136', 'safari-18', 'custom']);

function sanitizeShortField(raw: unknown, fallback: string, maxLen = 64): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\r\n\t\0]/g, ' ').trim();
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

export interface CustomDevicePresetInput {
  id?: string;
  name: string;
  category?: DeviceCategory;
  width: number;
  height: number;
  deviceScaleFactor: number;
  userAgent: string;
  isMobile?: boolean;
  hasTouch?: boolean;
  platform?: string;
  vendor?: string;
  os?: string;
  browser?: string;
  hardwareConcurrency?: number;
  deviceMemory?: number;
  webglVendor?: string;
  webglRenderer?: string;
  tlsPreset?: TlsPresetId;
  foldVariant?: DeviceFoldVariant;
}

export function validateAndNormalizeCustomDevicePreset(
  raw: Partial<CustomDevicePresetInput>,
): { valid: true; preset: DevicePreset } | { valid: false; error: string } {
  const nameRaw = typeof raw?.name === 'string' ? raw.name.replace(/[\r\n\0]/g, '').trim() : '';
  if (!nameRaw) {
    return { valid: false, error: 'Preset name is required.' };
  }
  if (nameRaw.length > MAX_DEVICE_PRESET_NAME_LENGTH) {
    return {
      valid: false,
      error: `Preset name cannot exceed ${MAX_DEVICE_PRESET_NAME_LENGTH} characters.`,
    };
  }

  const widthNum = Math.round(Number(raw?.width));
  if (!Number.isFinite(widthNum) || widthNum < MIN_VIEWPORT_WIDTH || widthNum > MAX_VIEWPORT_WIDTH) {
    return {
      valid: false,
      error: `Viewport width must be between ${MIN_VIEWPORT_WIDTH} and ${MAX_VIEWPORT_WIDTH} px.`,
    };
  }

  const heightNum = Math.round(Number(raw?.height));
  if (!Number.isFinite(heightNum) || heightNum < MIN_VIEWPORT_HEIGHT || heightNum > MAX_VIEWPORT_HEIGHT) {
    return {
      valid: false,
      error: `Viewport height must be between ${MIN_VIEWPORT_HEIGHT} and ${MAX_VIEWPORT_HEIGHT} px.`,
    };
  }

  const dprNum = Number(raw?.deviceScaleFactor);
  if (!Number.isFinite(dprNum) || dprNum < MIN_DEVICE_SCALE_FACTOR || dprNum > MAX_DEVICE_SCALE_FACTOR) {
    return {
      valid: false,
      error: `Device pixel ratio (DPR) must be between ${MIN_DEVICE_SCALE_FACTOR} and ${MAX_DEVICE_SCALE_FACTOR}.`,
    };
  }

  const uaCheck = sanitizeUserAgent(typeof raw?.userAgent === 'string' ? raw.userAgent : '');
  if (!uaCheck.valid) {
    return { valid: false, error: uaCheck.error || 'A valid User-Agent string is required.' };
  }

  const category: DeviceCategory =
    raw?.category && VALID_DEVICE_CATEGORIES.has(raw.category)
      ? raw.category
      : widthNum <= 480
        ? 'mobile'
        : widthNum <= 1024
          ? 'tablet'
          : 'desktop';

  let id = typeof raw?.id === 'string' ? raw.id.trim() : '';
  if (id && BUILTIN_DEVICE_ID_SET.has(id)) {
    return { valid: false, error: 'Custom device preset ID cannot overwrite a built-in preset.' };
  }
  if (id && !/^[a-zA-Z0-9_-]{3,80}$/.test(id)) {
    return { valid: false, error: 'Custom device preset ID contains invalid characters.' };
  }
  if (!id) {
    const slug = nameRaw
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28);
    id = `custom-${slug || 'device'}-${Date.now().toString(36)}`;
  }

  const defaultIsMobile = category === 'mobile' || category === 'tablet' || category === 'foldable';
  const isMobile = typeof raw?.isMobile === 'boolean' ? raw.isMobile : defaultIsMobile;
  const hasTouch = typeof raw?.hasTouch === 'boolean' ? raw.hasTouch : isMobile;
  const defaultPlatform =
    category === 'desktop' || category === 'bot'
      ? 'MacIntel'
      : /iPhone/i.test(uaCheck.value)
        ? 'iPhone'
        : /iPad/i.test(uaCheck.value)
          ? 'iPad'
          : 'Linux armv8l';

  const foldVariant: DeviceFoldVariant | undefined =
    category === 'foldable'
      ? raw?.foldVariant && VALID_FOLD_VARIANTS.has(raw.foldVariant)
        ? raw.foldVariant
        : widthNum >= 600
          ? 'book'
          : 'clamshell'
      : undefined;

  const tlsPreset: TlsPresetId =
    raw?.tlsPreset && VALID_TLS_PRESETS.has(raw.tlsPreset) ? raw.tlsPreset : 'chrome-134';
  const now = new Date().toISOString();

  const hwRaw = Math.round(Number(raw?.hardwareConcurrency));
  const memRaw = Math.round(Number(raw?.deviceMemory));

  return {
    valid: true,
    preset: {
      id,
      name: nameRaw,
      category,
      vendor: sanitizeShortField(raw?.vendor, 'Custom'),
      os: sanitizeShortField(raw?.os, isMobile ? 'Mobile OS' : 'Desktop OS'),
      browser: sanitizeShortField(raw?.browser, 'Custom Browser'),
      width: widthNum,
      height: heightNum,
      deviceScaleFactor: Math.round(dprNum * 1000) / 1000,
      isMobile,
      hasTouch,
      userAgent: uaCheck.value,
      platform: sanitizeShortField(raw?.platform, defaultPlatform),
      hardwareConcurrency: Number.isFinite(hwRaw) && hwRaw >= 1 && hwRaw <= 64 ? hwRaw : 8,
      deviceMemory: Number.isFinite(memRaw) && memRaw >= 1 && memRaw <= 64 ? memRaw : 8,
      webglVendor: sanitizeShortField(raw?.webglVendor, 'Google Inc.'),
      webglRenderer: sanitizeShortField(raw?.webglRenderer, 'ANGLE (Custom Device)', 128),
      tlsPreset,
      ...(foldVariant ? { foldVariant } : {}),
      isCustom: true,
      updatedAt: now,
    },
  };
}

export function sanitizeCustomDevicePresets(raw: unknown): DevicePreset[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const valid: DevicePreset[] = [];
  for (const item of raw) {
    if (valid.length >= MAX_CUSTOM_DEVICE_PRESETS) break;
    if (!item || typeof item !== 'object') continue;
    const res = validateAndNormalizeCustomDevicePreset(item as Partial<CustomDevicePresetInput>);
    if (!res.valid) continue;
    if (seen.has(res.preset.id)) continue;
    seen.add(res.preset.id);
    const existingCreated =
      typeof (item as DevicePreset).createdAt === 'string' ? (item as DevicePreset).createdAt : res.preset.updatedAt;
    valid.push({
      ...res.preset,
      createdAt: existingCreated,
    });
  }
  return valid;
}

export function getAllDevicePresets(customPresets: DevicePreset[] = []): DevicePreset[] {
  if (!customPresets || customPresets.length === 0) return DEVICE_PRESETS;
  return [...customPresets, ...DEVICE_PRESETS];
}

export function findDevicePresetById(
  id?: string | null,
  customPresets: DevicePreset[] = [],
): DevicePreset | undefined {
  if (!id) return undefined;
  return customPresets.find((d) => d.id === id) || DEVICE_PRESETS.find((d) => d.id === id);
}

export function findMatchingDevicePreset(
  profile: BrowserProfile,
  customPresets: DevicePreset[] = [],
): DevicePreset | undefined {
  const catalog = getAllDevicePresets(customPresets);
  if (profile.devicePresetId) {
    const exactId = findDevicePresetById(profile.devicePresetId, customPresets);
    if (
      exactId &&
      ((exactId.width === profile.viewportWidth && exactId.height === profile.viewportHeight) ||
        (exactId.height === profile.viewportWidth && exactId.width === profile.viewportHeight))
    ) {
      return exactId;
    }
  }
  return catalog.find(
    (d) =>
      d.userAgent === profile.userAgent &&
      ((d.width === profile.viewportWidth && d.height === profile.viewportHeight) ||
        (d.height === profile.viewportWidth && d.width === profile.viewportHeight)),
  );
}

export function findMatchingUserAgentPreset(userAgent: string): UserAgentPreset | undefined {
  return USER_AGENT_PRESETS.find((p) => p.userAgent === userAgent);
}

export function summarizeUserAgent(userAgent: string, customPresets: DevicePreset[] = []): string {
  const match = findMatchingUserAgentPreset(userAgent);
  if (match) return match.shortLabel;
  const device = getAllDevicePresets(customPresets).find((d) => d.userAgent === userAgent);
  if (device) return `${device.browser} (${device.name})`;
  const trimmed = (userAgent || '').trim();
  if (!trimmed) return 'Custom UA';
  return trimmed.length > 26 ? `${trimmed.slice(0, 24)}…` : trimmed;
}

export function filterDevicePresets(
  query: string,
  category: DeviceCategoryFilter = 'all',
  customPresets: DevicePreset[] = [],
): DevicePreset[] {
  const q = (query || '').trim().toLowerCase();
  const catalog = getAllDevicePresets(customPresets);
  return catalog.filter((d) => {
    if (category === 'custom') {
      if (!d.isCustom) return false;
    } else if (category !== 'all' && d.category !== category) {
      return false;
    }
    if (!q) return true;
    return (
      d.name.toLowerCase().includes(q) ||
      d.vendor.toLowerCase().includes(q) ||
      d.os.toLowerCase().includes(q) ||
      d.browser.toLowerCase().includes(q) ||
      d.category.toLowerCase().includes(q) ||
      `${d.width}x${d.height}`.includes(q) ||
      `@${d.deviceScaleFactor}x`.includes(q)
    );
  });
}

export interface ApplyDevicePresetOptions {
  syncUserAgent?: boolean;
  syncFingerprint?: boolean;
  orientation?: 'portrait' | 'landscape';
}

export function applyDevicePresetToProfile(
  profile: BrowserProfile,
  preset: DevicePreset,
  options: ApplyDevicePresetOptions = {},
): BrowserProfile {
  const { syncUserAgent = true, syncFingerprint = true, orientation } = options;
  let width = preset.width;
  let height = preset.height;
  if (orientation === 'landscape' && height > width) {
    [width, height] = [height, width];
  } else if (orientation === 'portrait' && width > height) {
    [width, height] = [height, width];
  }

  const nextFingerprint = syncFingerprint
    ? {
        ...profile.fingerprint,
        platform: preset.platform,
        hardwareConcurrency: preset.hardwareConcurrency,
        deviceMemory: preset.deviceMemory,
        webglVendor: preset.webglVendor,
        webglRenderer: preset.webglRenderer,
        screenWidth: width,
        screenHeight: height,
      }
    : {
        ...profile.fingerprint,
        platform: syncUserAgent ? preset.platform : profile.fingerprint.platform,
        screenWidth: width,
        screenHeight: height,
      };

  const nextTlsPreset: TlsPresetId = preset.tlsPreset;
  const nextTls =
    syncFingerprint && profile.tlsFingerprint
      ? {
          ...profile.tlsFingerprint,
          preset: nextTlsPreset,
        }
      : profile.tlsFingerprint;

  return {
    ...profile,
    devicePresetId: preset.id,
    viewportWidth: width,
    viewportHeight: height,
    deviceScaleFactor: preset.deviceScaleFactor,
    isMobile: preset.isMobile,
    hasTouch: preset.hasTouch,
    userAgent: syncUserAgent ? preset.userAgent : profile.userAgent,
    fingerprint: nextFingerprint,
    tlsFingerprint: nextTls,
  };
}

export function rotateDeviceViewport(profile: BrowserProfile): BrowserProfile {
  const nextWidth = clampViewportDimension(profile.viewportHeight, MIN_VIEWPORT_WIDTH, MAX_VIEWPORT_WIDTH, 800);
  const nextHeight = clampViewportDimension(profile.viewportWidth, MIN_VIEWPORT_HEIGHT, MAX_VIEWPORT_HEIGHT, 1280);
  return {
    ...profile,
    viewportWidth: nextWidth,
    viewportHeight: nextHeight,
    fingerprint: {
      ...profile.fingerprint,
      screenWidth: nextWidth,
      screenHeight: nextHeight,
    },
  };
}
