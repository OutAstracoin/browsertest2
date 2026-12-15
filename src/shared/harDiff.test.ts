import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildHarMatchKey,
  createSampleHarDiffPair,
  diffHarArchives,
  diffHarHeaderLists,
  parseHarArchiveJson,
} from './harDiff';

test('parseHarArchiveJson validates HAR 1.2 log.entries structure', () => {
  assert.equal(parseHarArchiveJson('{bad json').valid, false);
  assert.equal(parseHarArchiveJson('{"foo":1}').valid, false);
  const sample = createSampleHarDiffPair();
  const parsed = parseHarArchiveJson(JSON.stringify(sample.baseline));
  assert.equal(parsed.valid, true);
  assert.equal(parsed.archive?.log.entries.length, 4);
});

test('buildHarMatchKey supports path-and-query, path-only, and full-url modes', () => {
  const url = 'https://staging.example.com/api/items?page=2';
  assert.equal(buildHarMatchKey('post', url, 'path-and-query').key, 'POST /api/items?page=2');
  assert.equal(buildHarMatchKey('post', url, 'path-only').key, 'POST /api/items');
  assert.equal(buildHarMatchKey('post', url, 'full-url').key, 'POST https://staging.example.com/api/items?page=2');
});

test('diffHarHeaderLists compares headers case-insensitively and redacts Authorization tokens', () => {
  const deltas = diffHarHeaderLists(
    [
      { name: 'Authorization', value: 'Bearer secret_alpha_token_1234' },
      { name: 'Cache-Control', value: 'max-age=60' },
      { name: 'X-Old', value: 'legacy' },
    ],
    [
      { name: 'authorization', value: 'Bearer secret_beta_token_5678' },
      { name: 'cache-control', value: 'max-age=60' },
      { name: 'X-New', value: 'enabled' },
    ],
    true,
  );

  assert.equal(deltas.length, 3);
  const authDelta = deltas.find((d) => d.name.toLowerCase() === 'authorization');
  assert.ok(authDelta);
  assert.equal(authDelta.kind, 'changed');
  assert.ok(!authDelta.baselineValue?.includes('secret_alpha_token_1234'));
  assert.ok(!authDelta.candidateValue?.includes('secret_beta_token_5678'));
  assert.equal(deltas.find((d) => d.name === 'X-Old')?.kind, 'removed');
  assert.equal(deltas.find((d) => d.name === 'X-New')?.kind, 'added');
});

test('diffHarArchives detects status regressions, header diffs, payload changes, added/removed calls, and latency regressions', () => {
  const { baseline, candidate } = createSampleHarDiffPair();
  const report = diffHarArchives(baseline, candidate, {
    matchMode: 'path-and-query',
    latencyThresholdMs: 50,
    latencyThresholdPct: 25,
  });

  assert.equal(report.summary.matchedCount, 3);
  assert.equal(report.summary.addedCount, 1);
  assert.equal(report.summary.removedCount, 1);
  assert.equal(report.summary.statusRegressionsCount, 1);
  assert.equal(report.summary.headerChangesCount, 2);
  assert.equal(report.summary.payloadChangesCount, 2);
  assert.equal(report.summary.latencyRegressionsCount, 2);

  const loginEntry = report.entries.find((e) => e.displayPath.includes('/api/sandbox/login'));
  assert.equal(loginEntry?.statusRegression, true);
  assert.equal(loginEntry?.baselineStatus, 200);
  assert.equal(loginEntry?.candidateStatus, 503);

  const catalogEntry = report.entries.find((e) => e.displayPath.includes('/api/sandbox/catalog'));
  assert.equal(catalogEntry?.latencyRegression, true);
  assert.equal(catalogEntry?.payloadDiff.textChanged, true);
  assert.ok(catalogEntry?.payloadDiff.diffLines.some((l) => l.type === 'removed' || l.type === 'added'));

  const echoEntry = report.entries.find((e) => e.displayPath.includes('/api/sandbox/echo-headers'));
  assert.equal(echoEntry?.changeType, 'unchanged');
});
