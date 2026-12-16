import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildChromiumLaunchArgs, diffCookiesToStorageChanges } from './chromiumTabConfig';

describe('chromiumTabConfig helpers', () => {
  describe('buildChromiumLaunchArgs', () => {
    it('routes traffic through loopback middleman proxy and enforces WebRTC policy when non-default', () => {
      const args = buildChromiumLaunchArgs({
        userDataDir: '/tmp/profile-a',
        proxyPort: 45123,
        profile: {
          viewportWidth: 1440,
          viewportHeight: 900,
          webrtcMode: 'proxy-only-ice',
        },
      });

      assert.ok(args.includes('--user-data-dir=/tmp/profile-a'));
      assert.ok(args.includes('--proxy-server=http://127.0.0.1:45123'));
      assert.ok(args.includes('--window-size=1440,900'));
      assert.ok(args.includes('--webrtc-ip-handling-policy=disable_non_proxied_udp'));
      assert.ok(args.includes('--force-webrtc-ip-handling-policy=disable_non_proxied_udp'));
    });

    it('omits WebRTC IP override flags when profile uses default WebRTC mode', () => {
      const args = buildChromiumLaunchArgs({
        userDataDir: '/tmp/profile-b',
        proxyPort: 45124,
        profile: {
          viewportWidth: 1280,
          viewportHeight: 800,
          webrtcMode: 'default',
        },
      });

      assert.ok(!args.includes('--webrtc-ip-handling-policy=disable_non_proxied_udp'));
      assert.ok(!args.includes('--force-webrtc-ip-handling-policy=disable_non_proxied_udp'));
    });
  });

  describe('diffCookiesToStorageChanges', () => {
    it('detects newly set, updated, and removed cookies without duplicating unchanged ones', () => {
      let seq = 0;
      const prev = new Map<string, string>([
        ['127.0.0.1|/|keep', 'same'],
        ['127.0.0.1|/|session', 'old-val'],
        ['127.0.0.1|/|deleted', 'gone'],
      ]);

      const { nextMap, changes } = diffCookiesToStorageChanges(
        [
          { name: 'keep', value: 'same', domain: '127.0.0.1', path: '/' },
          { name: 'session', value: 'new-val', domain: '127.0.0.1', path: '/' },
          { name: 'added', value: 'fresh', domain: '127.0.0.1', path: '/app' },
        ],
        prev,
        'http://127.0.0.1:3000/sandbox',
        () => ++seq,
        '2026-12-16T00:00:00.000Z',
      );

      assert.equal(nextMap.size, 3);
      assert.equal(changes.length, 3);

      const updated = changes.find((c) => c.key === 'session');
      assert.equal(updated?.operation, 'set');
      assert.equal(updated?.oldValue, 'old-val');
      assert.equal(updated?.newValue, 'new-val');

      const added = changes.find((c) => c.key === 'added');
      assert.equal(added?.operation, 'set');
      assert.equal(added?.oldValue, undefined);
      assert.equal(added?.detail, 'domain=127.0.0.1 path=/app');

      const removed = changes.find((c) => c.key === 'deleted');
      assert.equal(removed?.operation, 'remove');
      assert.equal(removed?.oldValue, 'gone');
    });
  });
});
