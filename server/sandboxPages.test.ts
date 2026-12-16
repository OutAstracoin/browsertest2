import assert from 'node:assert/strict';
import test from 'node:test';
import {
  renderSandboxChallengePage,
  renderSandboxLabPage,
  renderSandboxLoginPage,
  renderSandboxPrivacyProbePage,
  renderSandboxShopPage,
} from './sandboxPages';

test('sandbox HTML page renderers output expected documents and active nav links', () => {
  const shop = renderSandboxShopPage();
  assert.ok(shop.includes('<title>QA Storefront</title>'));
  assert.ok(shop.includes('href="/sandbox/shop" class="active"'));

  const login = renderSandboxLoginPage();
  assert.ok(login.includes('<title>Auth & Cookies Target</title>'));
  assert.ok(login.includes('href="/sandbox/login" class="active"'));

  const privacy = renderSandboxPrivacyProbePage();
  assert.ok(privacy.includes('<title>Privacy & WebRTC Probe</title>'));
  assert.ok(privacy.includes('href="/sandbox/privacy-probe" class="active"'));

  const lab = renderSandboxLabPage();
  assert.ok(lab.includes('<title>WS, Storage & Script Lab</title>'));
  assert.ok(lab.includes('href="/sandbox/lab" class="active"'));
});

test('renderSandboxChallengePage reflects bypass header safely with HTML escaping', () => {
  const withoutBypass = renderSandboxChallengePage();
  assert.ok(withoutBypass.includes('manual verification required'));
  assert.ok(!withoutBypass.includes('checked />'));

  const withBypass = renderSandboxChallengePage('<script>alert(1)</script>');
  assert.ok(withBypass.includes('checked />'));
  assert.ok(withBypass.includes('Staging bypass header detected: &lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!withBypass.includes('<script>alert(1)</script>'));
});
