import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultScrapeConfig } from '../src/shared/defaults';
import { buildScrapeArchiveBundle } from './scrapeZipExport';
import { parseZipEntries } from './zipBuilder';

describe('buildScrapeArchiveBundle', () => {
  it('builds a valid PKZIP bundle with manifest, redacted network headers, binary assets, and external log tail', () => {
    const config = {
      ...createDefaultScrapeConfig(),
      logFileName: 'scrape-test.log',
    };

    const result = buildScrapeArchiveBundle({
      scrapedAssets: [
        {
          id: 'ast-1',
          timestamp: '2026-01-01T00:00:00.000Z',
          url: 'https://example.test/app.js',
          pageUrl: 'https://example.test/',
          category: 'script',
          mimeType: 'application/javascript',
          fileName: 'app.js',
          archivePath: 'assets/scripts/app.js',
          sizeBytes: 29,
          sha256: 'deadbeef',
          source: 'cdp-network',
          isBinary: false,
          status: 200,
        },
      ],
      assetBuffers: new Map([['ast-1', Buffer.from('console.log("hello prismqa");', 'utf8')]]),
      scrapedNetwork: [
        {
          id: 'net-1',
          timestamp: '2026-01-01T00:00:00.000Z',
          direction: 'received',
          method: 'GET',
          url: 'https://example.test/api/profile',
          status: 200,
          headers: {
            authorization: 'Bearer secret-token-value',
            'x-custom': 'ok',
          },
          sizeBytes: 42,
          bodySnippet: '{"ok":true}',
        },
      ],
      storageChanges: [],
      messagingRecords: [],
      scriptEvents: [],
      options: {
        includeAssets: true,
        includeNetwork: true,
        includeStorage: true,
        includeMessaging: false,
        includeScripts: false,
        includeLogFile: true,
      },
      rawConfig: config,
      activeProfileName: 'QA-Audit',
      currentUrl: 'https://example.test/',
      readExternalLogTail: (fileName) => ({
        fileName,
        content: '[2026-01-01T00:00:00.000Z] HTTP:GET:200 https://example.test/api/profile\n',
      }),
    });

    assert.ok(result.buffer.length > 0);
    assert.ok(result.fileName.startsWith('prismqa-scrape-bundle-'));
    assert.ok(result.fileName.endsWith('.zip'));
    assert.equal(result.totalBytes, result.buffer.length);
    assert.equal(result.entryCount, 7);

    const parsed = parseZipEntries(result.buffer);
    const byPath = new Map(parsed.map((entry) => [entry.path, entry.content.toString('utf8')]));

    const manifest = JSON.parse(byPath.get('manifest.json') || '{}');
    assert.equal(manifest.profileName, 'QA-Audit');
    assert.equal(manifest.counts.assets, 1);
    assert.equal(manifest.counts.networkPayloads, 1);

    const network = JSON.parse(byPath.get('data/network-payloads.json') || '[]');
    assert.equal(network.length, 1);
    assert.equal(network[0].headers['x-custom'], 'ok');
    assert.ok(!JSON.stringify(network).includes('secret-token-value'));

    assert.equal(byPath.get('assets/scripts/app.js'), 'console.log("hello prismqa");');
    assert.ok((byPath.get('logs/scrape-test.log') || '').includes('HTTP:GET:200'));
  });
});
