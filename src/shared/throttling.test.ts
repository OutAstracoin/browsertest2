import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  clampCpuThrottleRate,
  getNetworkThrottleDefinition,
  normalizeNetworkThrottlePreset,
  resolveCdpNetworkConditions,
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
});
