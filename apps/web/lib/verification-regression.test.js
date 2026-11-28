import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const path = (p) => fileURLToPath(new URL(`../../../android/app/src/main/${p}`, import.meta.url));
const kotlin = (p) => readFileSync(path('kotlin/' + p), 'utf8');
const activity = () => kotlin('com/vantara/verification/VerificationActivity.kt');
const plugin = () => kotlin('com/vantara/verification/VerificationPlugin.kt');

it('one visible verification activity, independent of source routing', () => {
  expect(plugin()).toMatch(/Intent\(context, VerificationActivity::class.java\)/);
  expect(plugin()).not.toMatch(/Stable215VerificationActivity|engineNetwork|prefersDoh/);
  expect(existsSync(path('kotlin/com/vantara/verification/Stable215VerificationActivity.kt'))).toBe(false);
  const manifest = readFileSync(path('AndroidManifest.xml'), 'utf8');
  expect(manifest).not.toContain('Stable215VerificationActivity');
  expect(manifest).toMatch(/VerificationActivity"[\s\S]*?android:process=":verification"[\s\S]*?android:exported="false"/);
});

it('restores the 215 window without the newer proxy, probe or manual completion path', () => {
  expect(activity()).toMatch(/clearance != null && clearance != initialClearance/);
  expect(activity()).not.toMatch(/pageReady|CHALLENGE_PROBE|VerificationTunnel|ProxyController|continueButton|alignUserAgentMetadata/);
  expect(activity()).toMatch(/WebView\.setDataDirectorySuffix\("verification"\)/);
  expect(activity()).toMatch(/initialClearance = VerificationPolicy\.clearance\(selectedCookies\?\.getCookie\(current\.origin \+ "\/"\)\)/);
  expect(activity()).not.toMatch(/initialClearance\s*=\s*null|cf_clearance=;/);
});

it('retains isolated runtime profile validation and the existing runtime result contract', () => {
  expect(activity()).toMatch(/runtimeProfile\?\.matches/);
  expect(activity()).toMatch(/WebViewFeature\.MULTI_PROFILE/);
  expect(activity()).toMatch(/WebViewCompat\.setProfile\(view, profile\)/);
  expect(activity()).toMatch(/WebViewCompat\.getProfile\(view\)\.cookieManager/);
  expect(activity()).toMatch(/if \(runtimeProfile != null\) result\.putExtra\("cookieOrigin", endpoint\?\.origin\)/);
});

it('preserves the original user-initiated flow, endpoint and TLS restrictions', () => {
  expect(plugin()).toMatch(/if \(!foreground/);
  expect(activity()).toMatch(/target\?\.origin != current\.origin/);
  expect(activity()).toMatch(/!VerificationPolicy\.publicDns\(target\.host\)/);
  expect(activity()).toMatch(/handler\.cancel\(\); complete\("failed", "tls_error"\)/);
  expect(activity()).toMatch(/allowFileAccess = false/);
  expect(activity()).toMatch(/allowContentAccess = false/);
  expect(activity()).toMatch(/setAcceptThirdPartyCookies\(view, false\)/);
});

it('imports only the validated host cookie and does not clear existing sessions', () => {
  expect(plugin()).toMatch(/data\?\.getStringExtra\("host"\) == item\.host && data\?\.getStringExtra\("token"\) == item\.token/);
  expect(plugin()).toMatch(/if \(value == null\)/);
  expect(plugin()).toMatch(/setCookie\(item\.origin \+ "\/"/);
  expect(plugin()).toMatch(/if \(accepted\) \{ CookieManager\.getInstance\(\)\.flush\(\); finish\("verified", null\) \}/);
  expect(plugin()).not.toMatch(/Max-Age=0|removeAllCookies|sessionImport|VerificationAcceptance\.(?:probe|matrix)\s*\(/);
});

it('keeps debug redaction coverage and the silent interceptor unchanged', () => {
  const trace = kotlin('com/vantara/verification/VerificationTrace.kt');
  expect(trace).toContain('clearances.size');
  expect(trace).not.toMatch(/append\([^)]*clearances\.first\(\)\)/);
  expect(kotlin('eu/kanade/tachiyomi/network/interceptor/CloudflareInterceptor.kt')).toMatch(/setMatchingUserAgentMetadata\(view, userAgent\)/);
});
