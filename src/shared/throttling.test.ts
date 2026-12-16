import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  clampCpuThrottleRate,
  getNetworkThrottleDefinition,
  normalizeNetworkThrottlePreset,
  profileNetworkSettings,
  resolveCdpNetworkConditions,
  resolveProfileThrottling,
  toggleOfflineThrottling,
} from './throttling';

describe('throttling helpers', () => {
  it('clamps CPU throttle rates to supported 1, 2, 4, 6 multipliers', () => {
    assert.equal(clampCpuThrottleRate(1), 1);
    assert.equal(clampCpuThrottleRate(2), 2);
    assert.equal(clampCpuThrottleRate(4), 4);
    assert.equal(clampCpuThrottleRate(6), 6);
    assert.equal(clampCpuThrottleRate(99), 1);
    assert.equal(clampCpuThrottleRate('abc'), 1);
  });

  it('resolves CDP network conditions for 4G, 3G, Slow 3G, Offline, and None', () => {
    const g4 = resolveCdpNetworkConditions({ cpuRate: 2, networkPreset: '4g' });
    assert.equal(g4.offline, false);
    assert.equal(g4.latency, 20);
    assert.equal(g4.downloadThroughput, 1_500_000);

    const slow3g = resolveCdpNetworkConditions({ cpuRate: 4, networkPreset: 'slow-3g' });
    assert.equal(slow3g.offline, false);
    assert.equal(slow3g.latency, 400);
    assert.equal(slow3g.downloadThroughput, 50_000);

    const off = resolveCdpNetworkConditions({ cpuRate: 1, networkPreset: '4g' }, true);
    assert.equal(off.offline, true);
    assert.equal(off.downloadThroughput, 0);
  });

  it('normalizes unknown presets safely', () => {
    assert.equal(normalizeNetworkThrottlePreset('bogus'), 'none');
    assert.equal(getNetworkThrottleDefinition('3g').shortLabel, '3G');
  });

  it('switches between the menu and sidebar without losing the previous speed or CPU rate', () => {
    const online = { offlineMode: false, throttling: { cpuRate: 2, networkPreset: '3g' } } as const;
    const offline = profileNetworkSettings(online, { cpuRate: 2, networkPreset: 'offline' });
    assert.deepEqual(resolveProfileThrottling(offline), { cpuRate: 2, networkPreset: 'offline' });
    assert.equal(resolveCdpNetworkConditions(offline.throttling, offline.offlineMode).offline, true);
    const slowerCpu = profileNetworkSettings(offline, { cpuRate: 6, networkPreset: 'offline' });
    const restored = profileNetworkSettings(slowerCpu, toggleOfflineThrottling(slowerCpu));
    assert.deepEqual(restored, { offlineMode: false, throttling: { cpuRate: 6, networkPreset: '3g' } });
    assert.equal(resolveCdpNetworkConditions(restored.throttling, restored.offlineMode).offline, false);
    assert.deepEqual(toggleOfflineThrottling(restored), { cpuRate: 6, networkPreset: 'offline' });
  });

  it('reconnects legacy profiles even when the offline flag and preset disagree', () => {
    const legacy = { offlineMode: false, throttling: { cpuRate: 4, networkPreset: 'offline' } } as const;
    assert.deepEqual(toggleOfflineThrottling(legacy), { cpuRate: 4, networkPreset: 'none' });
    const normalized = profileNetworkSettings(legacy, resolveProfileThrottling(legacy));
    assert.equal(normalized.offlineMode, true);
    assert.deepEqual(toggleOfflineThrottling(normalized), { cpuRate: 4, networkPreset: 'none' });
  });
});
