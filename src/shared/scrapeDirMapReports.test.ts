import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildSyntheticBundlePreview } from './scrapeDirMapReports';
import type { DirMapNode } from './scrapeDirMapTypes';
import type { ScrapeZipExportOptions } from './types';

const BASE_ZIP_OPTIONS: ScrapeZipExportOptions = {
  includeAssets: true,
  includeNetwork: true,
  includeStorage: false,
  includeMessaging: true,
  includeScripts: true,
  includeLogFile: true,
};

function makeNode(overrides: Partial<DirMapNode>): DirMapNode {
  return {
    id: 'file:manifest.json',
    name: 'manifest.json',
    path: 'manifest.json',
    kind: 'bundle-meta',
    sizeBytes: 120,
    fileCount: 1,
    includedInZip: true,
    excludedCount: 0,
    ...overrides,
  };
}

describe('buildSyntheticBundlePreview', () => {
  it('respects zip inclusion flags in manifest preview counts', () => {
    const out = buildSyntheticBundlePreview(makeNode({ id: 'file:manifest.json' }), {
      scrapedAssets: [],
      scrapedNetwork: [],
      storageChanges: [
        {
          id: 's1',
          timestamp: '2026-01-01T00:00:00.000Z',
          url: 'http://127.0.0.1:3000/sandbox',
          storageType: 'localStorage',
          operation: 'set',
          key: 'theme',
          newValue: 'dark',
        },
      ],
      messagingRecords: [],
      scriptEventsCount: 3,
      logFileName: 'session.txt',
      zipOptions: BASE_ZIP_OPTIONS,
    });

    assert.ok(out);
    const parsed = JSON.parse(out);
    assert.equal(parsed.counts.storageChanges, 0);
    assert.equal(parsed.counts.scriptEvents, 3);
  });

  it('truncates external log tail to last 1500 characters or shows empty message', () => {
    const logNode = makeNode({ id: 'file:logs/session.txt', name: 'session.txt', kind: 'bundle-log' });
    const emptyOut = buildSyntheticBundlePreview(logNode, {
      scrapedAssets: [],
      scrapedNetwork: [],
      storageChanges: [],
      messagingRecords: [],
      scriptEventsCount: 0,
      logFileName: 'session.txt',
      zipOptions: BASE_ZIP_OPTIONS,
    });
    assert.match(emptyOut || '', /currently empty/i);

    const longLog = `${'A'.repeat(1600)}TAIL_MARKER`;
    const tailOut = buildSyntheticBundlePreview(logNode, {
      scrapedAssets: [],
      scrapedNetwork: [],
      storageChanges: [],
      messagingRecords: [],
      scriptEventsCount: 0,
      logFileName: 'session.txt',
      logFileContent: longLog,
      zipOptions: BASE_ZIP_OPTIONS,
    });
    assert.ok(tailOut);
    assert.equal(tailOut.length, 1500);
    assert.ok(tailOut.endsWith('TAIL_MARKER'));
  });

  it('returns null for folder or unknown file nodes', () => {
    const out = buildSyntheticBundlePreview(makeNode({ id: 'dir:root', kind: 'folder' }), {
      scrapedAssets: [],
      scrapedNetwork: [],
      storageChanges: [],
      messagingRecords: [],
      scriptEventsCount: 0,
      logFileName: 'session.txt',
      zipOptions: BASE_ZIP_OPTIONS,
    });
    assert.equal(out, null);
  });
});
