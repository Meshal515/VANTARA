const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { assetPath, isAppFrame, configuredAddonUrl } = require('./security.cjs');

test('local assets keep their fixed app origin and cannot read outside the bundle', () => {
  const root = path.resolve('/tmp/vantara-assets');
  assert.equal(assetPath(root, 'vantara://app/desktop/index.html'), path.join(root, 'desktop/index.html'));
  assert.equal(assetPath(root, 'vantara://app/'), path.join(root, 'index.html'));
  for (const url of ['file:///etc/passwd', 'vantara://other/app.js', 'vantara://app/%2e%2e%2fsecret', 'vantara://app/%5c..%5csecret', 'vantara://app/%00x']) {
    assert.throws(() => assetPath(root, url));
  }
});

test('only the local app frame receives native IPC access', () => {
  assert.equal(isAppFrame('vantara://app/desktop/index.html'), true);
  assert.equal(isAppFrame('vantara://app/index.html'), true);
  for (const url of ['https://app/', 'vantara://app.evil/', 'vantara://remote/', 'about:blank', null]) assert.equal(isAppFrame(url), false);
});

test('configured Stremio links retain their exact parameters and reject non-manifests', () => {
  assert.equal(configuredAddonUrl('stremio://torrentio.strem.fun/providers=one%2Ctwo/manifest.json?key=abc%2Bdef'), 'https://torrentio.strem.fun/providers=one%2Ctwo/manifest.json?key=abc%2Bdef');
  for (const url of ['stremio://127.0.0.1/manifest.json', 'stremio://localhost/manifest.json', 'stremio://user:pass@addon.example/manifest.json', 'stremio://addon.example/configure', 'javascript:alert(1)']) assert.throws(() => configuredAddonUrl(url));
});

test('BE-66: assertPublicHttpsUrl blocks loopback, private LAN, cloud metadata, and non-https URLs', () => {
  const { assertPublicHttpsUrl } = require('./security.cjs');
  assert.equal(assertPublicHttpsUrl('https://torrentio.strem.fun/configure').hostname, 'torrentio.strem.fun');
  for (const bad of [
    'http://example.com',
    'https://localhost/admin',
    'https://127.0.0.1:8080/',
    'https://10.0.0.1/',
    'https://192.168.1.1/',
    'https://172.16.0.5/',
    'https://169.254.169.254/latest/meta-data/',
    'https://[::1]/',
    'https://[fe80::1]/',
    'https://[fc00::1]/',
    'https://printer.local/',
    'https://user:pass@example.com/',
  ]) {
    assert.throws(() => assertPublicHttpsUrl(bad), `should reject ${bad}`);
  }
});

test('B6-1: assertPublicHttpsUrl blocks IPv4-compatible IPv6 and reserved IPv4 ranges', () => {
  const { assertPublicHttpsUrl } = require('./security.cjs');
  for (const bad of [
    'https://[::127.0.0.1]/',
    'https://[::10.0.0.1]/',
    'https://198.18.0.1/',
    'https://192.0.0.1/',
    'https://240.0.0.1/',
  ]) {
    assert.throws(() => assertPublicHttpsUrl(bad), `should reject ${bad}`);
  }
});


