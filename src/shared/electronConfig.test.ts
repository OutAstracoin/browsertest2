import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildChromiumCandidatePaths,
  buildFfmpegCandidatePaths,
  isAllowedInternalOrigin,
  isPopoutWindowUrl,
  isSafeExternalUrl,
  resolveDataDir,
} from './electronConfig.ts';

test('isAllowedInternalOrigin strictly allows matching local HTTP origin', () => {
  const origin = 'http://127.0.0.1:41234';
  assert.equal(isAllowedInternalOrigin('http://127.0.0.1:41234/?popout=1', origin), true);
  assert.equal(isAllowedInternalOrigin('http://127.0.0.1:41234/sandbox/shop', origin), true);
  assert.equal(isAllowedInternalOrigin('http://127.0.0.1:3000/', origin), false);
  assert.equal(isAllowedInternalOrigin('http://localhost:41234/', origin), false);
  assert.equal(isAllowedInternalOrigin('https://127.0.0.1:41234/', origin), false);
  assert.equal(isAllowedInternalOrigin('file:///etc/passwd', origin), false);
  assert.equal(isAllowedInternalOrigin('javascript:alert(1)', origin), false);
  assert.equal(isAllowedInternalOrigin('not-a-url', origin), false);
});

test('isPopoutWindowUrl only matches popout=1 on the local origin', () => {
  const origin = 'http://127.0.0.1:5050';
  assert.equal(isPopoutWindowUrl('http://127.0.0.1:5050/?popout=1', origin), true);
  assert.equal(isPopoutWindowUrl('http://127.0.0.1:5050/index.html?popout=1&tab=t1', origin), true);
  assert.equal(isPopoutWindowUrl('http://127.0.0.1:5050/?popout=0', origin), false);
  assert.equal(isPopoutWindowUrl('https://evil.example/?popout=1', origin), false);
});

test('isSafeExternalUrl permits only http and https protocols', () => {
  assert.equal(isSafeExternalUrl('https://example.com/docs'), true);
  assert.equal(isSafeExternalUrl('http://localhost:8080/health'), true);
  assert.equal(isSafeExternalUrl('javascript:alert(1)'), false);
  assert.equal(isSafeExternalUrl('file:///Users/test/secret.txt'), false);
  assert.equal(isSafeExternalUrl('data:text/html,<h1>hi</h1>'), false);
  assert.equal(isSafeExternalUrl('custom-scheme://launch'), false);
});

test('resolveDataDir prefers explicit option, then env var, then cwd fallback', () => {
  assert.equal(
    resolveDataDir({
      explicitDataDir: '/Users/demo/Library/Application Support/PrismQA/data',
      envDataDir: '/tmp/env-data',
      cwd: '/app',
    }),
    '/Users/demo/Library/Application Support/PrismQA/data',
  );
  assert.equal(
    resolveDataDir({
      explicitDataDir: '   ',
      envDataDir: '/tmp/env-data',
      cwd: '/app',
    }),
    '/tmp/env-data',
  );
  assert.equal(resolveDataDir({ cwd: '/workspace/prismqa/' }), '/workspace/prismqa/data');
});

test('buildChromiumCandidatePaths orders env override first and includes platform defaults', () => {
  const macCandidates = buildChromiumCandidatePaths('darwin', {
    CHROMIUM_EXECUTABLE_PATH: '/custom/chromium',
    HOME: '/Users/qa',
  });
  assert.equal(macCandidates[0], '/custom/chromium');
  assert.ok(macCandidates.includes('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'));
  assert.ok(macCandidates.includes('/Users/qa/Applications/Chromium.app/Contents/MacOS/Chromium'));

  const winCandidates = buildChromiumCandidatePaths('win32', {
    LOCALAPPDATA: 'C:\\Users\\qa\\AppData\\Local',
  });
  assert.ok(winCandidates.includes('C:\\Users\\qa\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe'));
  assert.ok(winCandidates.includes('C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'));

  const linuxCandidates = buildChromiumCandidatePaths('linux');
  assert.equal(linuxCandidates[0], '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell');
  assert.ok(linuxCandidates.includes('/usr/bin/chromium'));
});

test('buildFfmpegCandidatePaths prioritizes env override and falls back to ffmpeg', () => {
  const list = buildFfmpegCandidatePaths('darwin', { FFMPEG_PATH: '/custom/ffmpeg' });
  assert.equal(list[0], '/custom/ffmpeg');
  assert.equal(list[list.length - 1], 'ffmpeg');
});
