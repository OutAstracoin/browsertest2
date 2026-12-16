import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractIpv4FromMappedIpv6,
  isMetadataHost,
  isPrivateOrBlockedHost,
  isPrivateOrBlockedIpv4,
} from './networkSafety';

test('isPrivateOrBlockedIpv4 identifies RFC1918, loopback, link-local, and CGNAT ranges', () => {
  assert.equal(isPrivateOrBlockedIpv4('127.0.0.1'), true);
  assert.equal(isPrivateOrBlockedIpv4('10.20.30.40'), true);
  assert.equal(isPrivateOrBlockedIpv4('172.16.0.1'), true);
  assert.equal(isPrivateOrBlockedIpv4('172.31.255.254'), true);
  assert.equal(isPrivateOrBlockedIpv4('192.168.1.10'), true);
  assert.equal(isPrivateOrBlockedIpv4('169.254.169.254'), true);
  assert.equal(isPrivateOrBlockedIpv4('100.64.0.1'), true);
  assert.equal(isPrivateOrBlockedIpv4('0.0.0.0'), true);

  assert.equal(isPrivateOrBlockedIpv4('172.15.0.1'), false);
  assert.equal(isPrivateOrBlockedIpv4('172.32.0.1'), false);
  assert.equal(isPrivateOrBlockedIpv4('8.8.8.8'), false);
  assert.equal(isPrivateOrBlockedIpv4('93.184.216.34'), false);
  assert.equal(isPrivateOrBlockedIpv4('not-an-ip'), false);
});

test('extractIpv4FromMappedIpv6 decodes both dotted and URL-normalized hex forms', () => {
  assert.equal(extractIpv4FromMappedIpv6('[::ffff:127.0.0.1]'), '127.0.0.1');
  assert.equal(extractIpv4FromMappedIpv6('[::ffff:7f00:1]'), '127.0.0.1');
  assert.equal(extractIpv4FromMappedIpv6('[::ffff:a9fe:a9fe]'), '169.254.169.254');
  assert.equal(extractIpv4FromMappedIpv6('::ffff:c0a8:101'), '192.168.1.1');
  assert.equal(extractIpv4FromMappedIpv6('::1'), null);
});

test('isMetadataHost blocks IPv4, IPv6, hostname, and IPv4-mapped metadata endpoints', () => {
  assert.equal(isMetadataHost('169.254.169.254'), true);
  assert.equal(isMetadataHost('metadata.google.internal'), true);
  assert.equal(isMetadataHost('[fd00:ec2::254]'), true);
  assert.equal(isMetadataHost('fd00:ec2::254'), true);
  assert.equal(isMetadataHost('[::ffff:a9fe:a9fe]'), true);
  assert.equal(isMetadataHost('[::ffff:169.254.169.254]'), true);
  assert.equal(isMetadataHost('example.com'), false);
});

test('isPrivateOrBlockedHost blocks loopback, ULA, internal domains, and mapped private IPs', () => {
  assert.equal(isPrivateOrBlockedHost('localhost'), true);
  assert.equal(isPrivateOrBlockedHost('app.localhost'), true);
  assert.equal(isPrivateOrBlockedHost('service.internal'), true);
  assert.equal(isPrivateOrBlockedHost('printer.local'), true);
  assert.equal(isPrivateOrBlockedHost('[::1]'), true);
  assert.equal(isPrivateOrBlockedHost('[fe80::1]'), true);
  assert.equal(isPrivateOrBlockedHost('[fd12:3456::1]'), true);
  assert.equal(isPrivateOrBlockedHost('[::ffff:7f00:1]'), true);
  assert.equal(isPrivateOrBlockedHost('[::ffff:a00:1]'), true);

  assert.equal(isPrivateOrBlockedHost('api.example.com'), false);
  assert.equal(isPrivateOrBlockedHost('93.184.216.34'), false);
  assert.equal(isPrivateOrBlockedHost('[::ffff:808:808]'), false);
});
