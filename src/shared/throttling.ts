import type { BrowserProfile, CpuThrottleRate, NetworkThrottlePreset, ThrottlingConfig } from './types';

export interface NetworkThrottleDefinition {
  id: NetworkThrottlePreset;
  label: string;
  shortLabel: string;
  offline: boolean;
  latencyMs: number;
  downloadThroughputBps: number; // bytes/sec for CDP (-1 = unlimited)
  uploadThroughputBps: number;   // bytes/sec for CDP (-1 = unlimited)
  connectionType: 'none' | 'cellular4g' | 'cellular3g' | 'cellular2g' | 'wifi';
  bandwidthSummary: string;
}

export const NETWORK_THROTTLE_PRESETS: NetworkThrottleDefinition[] = [
  {
    id: 'none',
    label: 'No Throttling (Native)',
    shortLabel: 'Full',
    offline: false,
    latencyMs: 0,
    downloadThroughputBps: -1,
    uploadThroughputBps: -1,
    connectionType: 'wifi',
    bandwidthSummary: 'Unthrottled',
  },
  {
    id: '4g',
    label: 'Fast 4G (12 Mbps / 20ms)',
    shortLabel: '4G',
    offline: false,
    latencyMs: 20,
    downloadThroughputBps: 1_500_000,
    uploadThroughputBps: 750_000,
    connectionType: 'cellular4g',
    bandwidthSummary: '12 Mbps ↓ · 6 Mbps ↑ · 20ms',
  },
  {
    id: '3g',
    label: 'Regular 3G (1.5 Mbps / 150ms)',
    shortLabel: '3G',
    offline: false,
    latencyMs: 150,
    downloadThroughputBps: 187_500,
    uploadThroughputBps: 62_500,
    connectionType: 'cellular3g',
    bandwidthSummary: '1.5 Mbps ↓ · 500 Kbps ↑ · 150ms',
  },
  {
    id: 'slow-3g',
    label: 'Slow 3G (400 Kbps / 400ms)',
    shortLabel: 'Slow 3G',
    offline: false,
    latencyMs: 400,
    downloadThroughputBps: 50_000,
    uploadThroughputBps: 25_000,
    connectionType: 'cellular2g',
    bandwidthSummary: '400 Kbps ↓ · 200 Kbps ↑ · 400ms',
  },
  {
    id: 'offline',
    label: 'Offline (Disconnected)',
    shortLabel: 'Offline',
    offline: true,
    latencyMs: 0,
    downloadThroughputBps: 0,
    uploadThroughputBps: 0,
    connectionType: 'none',
    bandwidthSummary: '0 Kbps (Offline)',
  },
];

export const CPU_THROTTLE_OPTIONS: Array<{ rate: CpuThrottleRate; label: string; shortLabel: string }> = [
  { rate: 1, label: '1x (No CPU slowdown)', shortLabel: '1x CPU' },
  { rate: 2, label: '2x Slowdown', shortLabel: '2x CPU' },
  { rate: 4, label: '4x Slowdown', shortLabel: '4x CPU' },
  { rate: 6, label: '6x Slowdown', shortLabel: '6x CPU' },
];

export function clampCpuThrottleRate(rate: unknown): CpuThrottleRate {
  const num = Number(rate);
  if (num === 2 || num === 4 || num === 6) return num;
  return 1;
}

export function normalizeNetworkThrottlePreset(preset: unknown, offlineMode?: boolean): NetworkThrottlePreset {
  if (offlineMode) return 'offline';
  if (preset === '4g' || preset === '3g' || preset === 'slow-3g' || preset === 'offline') {
    return preset;
  }
  return 'none';
}

type ProfileNetworkSettings = Pick<BrowserProfile, 'offlineMode' | 'throttling'>;

export function resolveProfileThrottling(profile: ProfileNetworkSettings): ThrottlingConfig {
  return {
    cpuRate: clampCpuThrottleRate(profile.throttling?.cpuRate),
    networkPreset: normalizeNetworkThrottlePreset(profile.throttling?.networkPreset, profile.offlineMode),
  };
}

function lastOnlinePreset(profile: ProfileNetworkSettings): NetworkThrottlePreset {
  const preset = normalizeNetworkThrottlePreset(profile.throttling?.networkPreset);
  return preset === 'offline' ? 'none' : preset;
}

// Keep the last online speed while disconnected. Older profiles may store
// 'offline' in the preset itself, with no previous speed to recover.
export function profileNetworkSettings(profile: ProfileNetworkSettings, next: ThrottlingConfig): ProfileNetworkSettings {
  const offlineMode = next.networkPreset === 'offline';
  return {
    offlineMode,
    throttling: { cpuRate: next.cpuRate, networkPreset: offlineMode ? lastOnlinePreset(profile) : next.networkPreset },
  };
}

export function toggleOfflineThrottling(profile: ProfileNetworkSettings): ThrottlingConfig {
  const { cpuRate, networkPreset } = resolveProfileThrottling(profile);
  return { cpuRate, networkPreset: networkPreset === 'offline' ? lastOnlinePreset(profile) : 'offline' };
}

export function getNetworkThrottleDefinition(preset: NetworkThrottlePreset): NetworkThrottleDefinition {
  return NETWORK_THROTTLE_PRESETS.find((p) => p.id === preset) || NETWORK_THROTTLE_PRESETS[0];
}

export function resolveCdpNetworkConditions(
  throttling?: Partial<ThrottlingConfig>,
  offlineMode?: boolean,
): {
  offline: boolean;
  latency: number;
  downloadThroughput: number;
  uploadThroughput: number;
  connectionType: 'none' | 'cellular4g' | 'cellular3g' | 'cellular2g' | 'wifi';
} {
  const preset = normalizeNetworkThrottlePreset(throttling?.networkPreset, offlineMode);
  const def = getNetworkThrottleDefinition(preset);
  return {
    offline: def.offline,
    latency: def.latencyMs,
    downloadThroughput: def.downloadThroughputBps,
    uploadThroughput: def.uploadThroughputBps,
    connectionType: def.connectionType,
  };
}
