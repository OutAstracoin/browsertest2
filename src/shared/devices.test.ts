import test from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultProfiles, normalizeWorkspaceSnapshot, createInitialWorkspaceSnapshot } from './defaults';
import {
  DEVICE_PRESETS,
  USER_AGENT_PRESETS,
  applyDevicePresetToProfile,
  clampDeviceScaleFactor,
  clampViewportDimension,
  filterDevicePresets,
  findDevicePresetById,
  findMatchingDevicePreset,
  getAllDevicePresets,
  resolveProfileDeviceMetrics,
  rotateDeviceViewport,
  sanitizeCustomDevicePresets,
  sanitizeUserAgent,
  summarizeUserAgent,
  validateAndNormalizeCustomDevicePreset,
} from './devices';

test('device and user-agent catalogs contain unique IDs and valid dimensions', () => {
  assert.ok(DEVICE_PRESETS.length >= 20, 'expected at least 20 device presets');
  assert.ok(USER_AGENT_PRESETS.length >= 18, 'expected at least 18 user-agent presets');

  const deviceIds = new Set(DEVICE_PRESETS.map((d) => d.id));
  assert.equal(deviceIds.size, DEVICE_PRESETS.length, 'device preset IDs must be unique');

  const uaIds = new Set(USER_AGENT_PRESETS.map((u) => u.id));
  assert.equal(uaIds.size, USER_AGENT_PRESETS.length, 'user-agent preset IDs must be unique');

  for (const d of DEVICE_PRESETS) {
    assert.ok(d.width >= 240 && d.width <= 3840, `valid width for ${d.id}`);
    assert.ok(d.height >= 240 && d.height <= 2160, `valid height for ${d.id}`);
    assert.ok(d.deviceScaleFactor >= 1 && d.deviceScaleFactor <= 4, `valid DPR for ${d.id}`);
    assert.equal(sanitizeUserAgent(d.userAgent).valid, true, `valid UA for ${d.id}`);
  }
});

test('sanitizeUserAgent trims valid values and rejects CRLF/NUL/empty/oversized values', () => {
  const ok = sanitizeUserAgent('  PrismQA-Agent/1.0 (Linux)  ');
  assert.equal(ok.valid, true);
  assert.equal(ok.value, 'PrismQA-Agent/1.0 (Linux)');

  assert.equal(sanitizeUserAgent('').valid, false);
  assert.equal(sanitizeUserAgent('   ').valid, false);
  assert.equal(sanitizeUserAgent('Bad\r\nX-Injected: 1').valid, false);
  assert.equal(sanitizeUserAgent('Bad\0Agent').valid, false);
  assert.equal(sanitizeUserAgent('A'.repeat(1025)).valid, false);
});

test('applyDevicePresetToProfile syncs viewport, DPR, touch, UA, and hardware fingerprint', () => {
  const base = createDefaultProfiles()[0];
  const iphone = findDevicePresetById('iphone-16-pro');
  assert.ok(iphone);

  const updated = applyDevicePresetToProfile(base, iphone, { syncUserAgent: true, syncFingerprint: true });
  assert.equal(updated.devicePresetId, 'iphone-16-pro');
  assert.equal(updated.viewportWidth, 393);
  assert.equal(updated.viewportHeight, 852);
  assert.equal(updated.deviceScaleFactor, 3);
  assert.equal(updated.isMobile, true);
  assert.equal(updated.hasTouch, true);
  assert.equal(updated.userAgent, iphone.userAgent);
  assert.equal(updated.fingerprint.platform, 'iPhone');
  assert.equal(updated.fingerprint.screenWidth, 393);
  assert.equal(updated.fingerprint.screenHeight, 852);
  assert.equal(updated.fingerprint.webglVendor, 'Apple Inc.');
  assert.equal(findMatchingDevicePreset(updated)?.id, 'iphone-16-pro');

  // Viewport-only mode preserves existing User-Agent
  const viewportOnly = applyDevicePresetToProfile(base, iphone, {
    syncUserAgent: false,
    syncFingerprint: false,
  });
  assert.equal(viewportOnly.userAgent, base.userAgent);
  assert.equal(viewportOnly.viewportWidth, 393);
  assert.equal(viewportOnly.viewportHeight, 852);
});

test('rotateDeviceViewport swaps width and height and preserves preset matching', () => {
  const base = createDefaultProfiles()[0];
  const ipad = findDevicePresetById('ipad-pro-13');
  assert.ok(ipad);

  const portrait = applyDevicePresetToProfile(base, ipad);
  const landscape = rotateDeviceViewport(portrait);
  assert.equal(landscape.viewportWidth, 1376);
  assert.equal(landscape.viewportHeight, 1032);
  assert.equal(landscape.fingerprint.screenWidth, 1376);
  assert.equal(landscape.fingerprint.screenHeight, 1032);
  assert.equal(findMatchingDevicePreset(landscape)?.id, 'ipad-pro-13');
});

test('filterDevicePresets filters by category and search query', () => {
  const mobiles = filterDevicePresets('', 'mobile');
  assert.ok(mobiles.length >= 8);
  assert.ok(mobiles.every((d) => d.category === 'mobile'));

  const pixels = filterDevicePresets('pixel', 'all');
  assert.ok(pixels.length >= 2);
  assert.ok(pixels.every((d) => d.name.toLowerCase().includes('pixel')));

  const bots = filterDevicePresets('', 'bot');
  assert.ok(bots.length >= 2);
  assert.ok(bots.every((d) => d.category === 'bot'));
});

test('clamp helpers and resolveProfileDeviceMetrics enforce safe bounds', () => {
  assert.equal(clampViewportDimension(50, 240, 3840, 1280), 240);
  assert.equal(clampViewportDimension(9999, 240, 3840, 1280), 3840);
  assert.equal(clampViewportDimension(NaN, 240, 3840, 1280), 1280);

  assert.equal(clampDeviceScaleFactor(0.5), 1);
  assert.equal(clampDeviceScaleFactor(9), 4);
  assert.equal(clampDeviceScaleFactor(2.625), 2.625);

  const base = createDefaultProfiles()[0];
  const metrics = resolveProfileDeviceMetrics({
    ...base,
    viewportWidth: 390,
    viewportHeight: 844,
    deviceScaleFactor: undefined,
    isMobile: undefined,
    hasTouch: undefined,
  });
  assert.deepEqual(metrics, {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
  });

  assert.equal(summarizeUserAgent('curl/8.11.1'), 'curl 8.11 CLI');
  assert.equal(summarizeUserAgent('MyCustomBot/1.0'), 'MyCustomBot/1.0');
});

test('foldable device presets exist with valid dimensions, DPR, and fold variants', () => {
  const foldables = filterDevicePresets('', 'foldable');
  assert.ok(foldables.length >= 6, 'expected at least 6 foldable device presets');
  assert.ok(foldables.every((d) => d.category === 'foldable'));
  assert.ok(foldables.some((d) => d.id === 'galaxy-z-fold-6' && d.foldVariant === 'book'));
  assert.ok(foldables.some((d) => d.id === 'galaxy-z-flip-6' && d.foldVariant === 'clamshell'));
  assert.ok(foldables.some((d) => d.id === 'surface-duo-2' && d.foldVariant === 'dual-screen'));
  assert.ok(foldables.some((d) => d.id === 'galaxy-z-fold-6-cover' && d.foldVariant === 'cover'));
});

test('validateAndNormalizeCustomDevicePreset validates, rejects unsafe input, and normalizes custom presets', () => {
  const ok = validateAndNormalizeCustomDevicePreset({
    name: '  QA Foldable Kiosk  ',
    category: 'foldable',
    foldVariant: 'book',
    width: 640,
    height: 960,
    deviceScaleFactor: 2.25,
    userAgent: 'Mozilla/5.0 (Linux; Android 15; PrismKiosk) Chrome/134.0.0.0 Mobile Safari/537.36',
    isMobile: true,
    hasTouch: true,
  });
  assert.equal(ok.valid, true);
  if (ok.valid) {
    assert.equal(ok.preset.name, 'QA Foldable Kiosk');
    assert.equal(ok.preset.width, 640);
    assert.equal(ok.preset.height, 960);
    assert.equal(ok.preset.deviceScaleFactor, 2.25);
    assert.equal(ok.preset.category, 'foldable');
    assert.equal(ok.preset.foldVariant, 'book');
    assert.equal(ok.preset.isCustom, true);
    assert.ok(ok.preset.id.startsWith('custom-qa-foldable-kiosk-'));
  }

  // Missing name
  assert.equal(
    validateAndNormalizeCustomDevicePreset({
      name: '   ',
      width: 400,
      height: 800,
      deviceScaleFactor: 2,
      userAgent: 'TestAgent/1.0',
    }).valid,
    false,
  );

  // Out-of-bounds dimensions & DPR
  assert.equal(
    validateAndNormalizeCustomDevicePreset({
      name: 'Too Small',
      width: 100,
      height: 800,
      deviceScaleFactor: 2,
      userAgent: 'TestAgent/1.0',
    }).valid,
    false,
  );
  assert.equal(
    validateAndNormalizeCustomDevicePreset({
      name: 'Bad DPR',
      width: 400,
      height: 800,
      deviceScaleFactor: 6,
      userAgent: 'TestAgent/1.0',
    }).valid,
    false,
  );

  // CRLF header injection in User-Agent
  assert.equal(
    validateAndNormalizeCustomDevicePreset({
      name: 'Injected UA',
      width: 400,
      height: 800,
      deviceScaleFactor: 2,
      userAgent: 'Bad\r\nX-Evil: 1',
    }).valid,
    false,
  );

  // Overwriting a built-in preset ID is rejected
  assert.equal(
    validateAndNormalizeCustomDevicePreset({
      id: 'iphone-16-pro',
      name: 'Spoofed Builtin',
      width: 400,
      height: 800,
      deviceScaleFactor: 2,
      userAgent: 'TestAgent/1.0',
    }).valid,
    false,
  );
});

test('custom device presets merge, filter, match rotated profiles, and survive snapshot normalization', () => {
  const res = validateAndNormalizeCustomDevicePreset({
    id: 'custom-qa-tablet-1',
    name: 'QA Slate 900',
    category: 'tablet',
    width: 900,
    height: 1200,
    deviceScaleFactor: 2.5,
    userAgent: 'Mozilla/5.0 (PrismQA Slate/2.5)',
    isMobile: true,
    hasTouch: true,
  });
  assert.equal(res.valid, true);
  if (!res.valid) return;

  const customList = sanitizeCustomDevicePresets([res.preset, { name: '' }, { id: 'iphone-16-pro', name: 'Bad' }]);
  assert.equal(customList.length, 1);

  assert.equal(getAllDevicePresets(customList).length, DEVICE_PRESETS.length + 1);
  assert.equal(findDevicePresetById('custom-qa-tablet-1', customList)?.name, 'QA Slate 900');

  const onlyCustom = filterDevicePresets('', 'custom', customList);
  assert.equal(onlyCustom.length, 1);
  assert.equal(onlyCustom[0].id, 'custom-qa-tablet-1');

  const base = createDefaultProfiles()[0];
  const applied = applyDevicePresetToProfile(base, customList[0]);
  assert.equal(findMatchingDevicePreset(applied, customList)?.id, 'custom-qa-tablet-1');

  const rotated = rotateDeviceViewport(applied);
  assert.equal(findMatchingDevicePreset(rotated, customList)?.id, 'custom-qa-tablet-1');

  const snap = normalizeWorkspaceSnapshot({
    ...createInitialWorkspaceSnapshot(),
    customDevicePresets: customList,
  });
  assert.equal(snap.customDevicePresets?.length, 1);
  assert.equal(snap.customDevicePresets?.[0].deviceScaleFactor, 2.5);
});
