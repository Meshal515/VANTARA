import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const path = (p) => fileURLToPath(new URL(`../../../android/app/src/main/${p}`, import.meta.url));
const kotlin = (p) => readFileSync(path('kotlin/' + p), 'utf8');
const activity = () => kotlin('com/vantara/verification/VerificationActivity.kt');
const plugin = () => kotlin('com/vantara/verification/VerificationPlugin.kt');

it('one visible single-process verification activity, independent of source routing', () => {
  expect(plugin()).toMatch(/Intent\(context, VerificationActivity::class.java\)/);
  expect(plugin()).not.toMatch(/Stable215VerificationActivity|engineNetwork|prefersDoh/);
  expect(existsSync(path('kotlin/com/vantara/verification/Stable215VerificationActivity.kt'))).toBe(false);
  const manifest = readFileSync(path('AndroidManifest.xml'), 'utf8');
  expect(manifest).not.toContain('Stable215VerificationActivity');
  expect(manifest).not.toMatch(/android:process=":verification"/);
  expect(manifest).toMatch(/VerificationActivity"[\s\S]*?android:exported="false"/);
});

it('uses single-process MULTI_PROFILE with UA/Sec-CH-UA alignment and stale clearance cleanup', () => {
  expect(activity()).toMatch(/clearance != null && clearance != initialClearance/);
  expect(activity()).not.toMatch(/pageReady|CHALLENGE_PROBE|VerificationTunnel|ProxyController|continueButton/);
  expect(activity()).toMatch(/VantaraProfiles\.alignUserAgentMetadata\(this, resolvedUa\)/);
  expect(activity()).toMatch(/cf_clearance=; Path=\/; Max-Age=0/);
  expect(activity()).toMatch(/VantaraProfiles\.tachiyomiProfileName\(\)/);
});

it('opens the site on the system network first; the engine path is only for a page that never reached the site', () => {
  expect(activity()).toMatch(/if \(safe\) createBrowser\(\) else reroute\(/);
  expect(activity()).not.toMatch(/setProxyOverride/);
  const network = kotlin('com/vantara/verification/VerificationNetwork.kt');
  expect(network).toMatch(/landed -> FAILED/);
  expect(network).toMatch(/clearProxyOverride/);
});

it('retains isolated account-scoped MULTI_PROFILE validation and runtime result contract', () => {
  const profiles = kotlin('com/vantara/verification/VantaraProfiles.kt');
  expect(activity()).toMatch(/runtimeProfile\?\.matches/);
  expect(profiles).toMatch(/WebViewFeature\.MULTI_PROFILE/);
  expect(activity()).toMatch(/WebViewCompat\.setProfile\(view, targetProfile\)/);
  expect(activity()).toMatch(/WebViewCompat\.getProfile\(view\)\.cookieManager/);
  expect(activity()).toMatch(/if \(runtimeProfile != null\) result\.putExtra\("cookieOrigin", endpoint\?\.origin\)/);
});

it('preserves user-initiated flow, Same-Site/Cloudflare host allowlist, Turnstile 3P cookies, and TLS restrictions', () => {
  expect(plugin()).toMatch(/if \(!foreground/);
  expect(activity()).toMatch(/VerificationPolicy\.isAllowedVerificationNavigation\(current, target\)/);
  expect(activity()).toMatch(/!VerificationPolicy\.publicDns\(target\.host\)/);
  expect(activity()).toMatch(/handler\.cancel\(\); complete\("failed", "tls_error"\)/);
  expect(activity()).toMatch(/allowFileAccess = false/);
  expect(activity()).toMatch(/allowContentAccess = false/);
  expect(activity()).toMatch(/setAcceptThirdPartyCookies\(view, true\)/);
});

it('flushes authentic account-scoped profile cookies without fabricating Max-Age or clearing sessions', () => {
  expect(plugin()).toMatch(/data\?\.getStringExtra\("host"\) == item\.host && data\?\.getStringExtra\("token"\) == item\.token/);
  expect(plugin()).toMatch(/VantaraProfiles\.tachiyomiCookieManager\(\)\.flush\(\)/);
  expect(plugin()).toMatch(/PinGrantVault/);
  expect(plugin()).not.toMatch(/Max-Age=1800|Max-Age=0|removeAllCookies|sessionImport|VerificationAcceptance\.(?:probe|matrix)\s*\(/);
});

it('keeps debug redaction coverage and the silent interceptor unchanged', () => {
  const trace = kotlin('com/vantara/verification/VerificationTrace.kt');
  expect(trace).toContain('clearances.size');
  expect(trace).not.toMatch(/append\([^)]*clearances\.first\(\)\)/);
  expect(kotlin('eu/kanade/tachiyomi/network/interceptor/CloudflareInterceptor.kt')).toMatch(/setMatchingUserAgentMetadata\(view, userAgent\)/);
});

it('persists Cloudflare/browser clearance in the exact account-scoped MULTI_PROFILE across restarts and WebView fallbacks', () => {
  const cf = kotlin('eu/kanade/tachiyomi/network/interceptor/CloudflareInterceptor.kt');
  const bv = kotlin('eu/kanade/tachiyomi/network/interceptor/BrowserVerificationInterceptor.kt');
  const profiles = kotlin('com/vantara/verification/VantaraProfiles.kt');

  // 1) CloudflareInterceptor hidden WebView & byteFetch MUST bind to VantaraProfiles.tachiyomiProfileName()
  // and flush VantaraProfiles.tachiyomiCookieManager(), NEVER CookieManager.getInstance() ("Default" profile).
  expect(cf).toMatch(/VantaraProfiles\.tachiyomiProfileName\(\)/);
  expect(cf).toMatch(/WebViewCompat\.setProfile\(/);
  expect(cf).toMatch(/VantaraProfiles\.tachiyomiCookieManager\(\)/);
  expect(cf).not.toMatch(/CookieManager\.getInstance\(\)/);

  // 2) BrowserVerificationInterceptor MUST also use the exact same account-scoped profile & CookieManager.
  expect(bv).toMatch(/VantaraProfiles\.tachiyomiProfileName\(\)/);
  expect(bv).toMatch(/WebViewCompat\.setProfile\(/);
  expect(bv).toMatch(/VantaraProfiles\.tachiyomiCookieManager\(\)/);
  expect(bv).not.toMatch(/CookieManager\.getInstance\(\)/);

  // 3) VantaraProfiles MUST persist activeScope to SharedPreferences and restore it on cold start
  // so cookies saved under the user's account profile are never lost to "local:default" on relaunch.
  expect(profiles).toMatch(/SharedPreferences|getSharedPreferences/);
  expect(profiles).toMatch(/fun hydrate\(/);
  expect(plugin()).toMatch(/VantaraProfiles\.hydrate\(/);
});

it('the page opens on the system network; the engine route is a fallback after a failure and ends with the page', () => {
  const network = kotlin('com/vantara/verification/VerificationNetwork.kt');
  expect(network).toMatch(/private var tunnel: VerificationTunnel\? = null/);
  // لا مسار بديل قبل فشل، ولا بعد أن وصلت الصفحة الموقع مرة
  expect(network).toMatch(/landed -> FAILED\s+!viaEngine && engineRouteSupported && nameResolvesInEngine -> ENGINE_ROUTE/);
  expect(network.match(/setProxyOverride/g)).toHaveLength(1);
  expect(network).toMatch(/override fun close\(\)[\s\S]*clearProxyOverride/);
  // المتصفح للتطبيق كله: القاعدة لا تبقى بعد الصفحة، بأي طريق أُغلقت
  expect(activity().match(/network\.close\(\)/g).length).toBeGreaterThanOrEqual(2);
  expect(activity()).toMatch(/override fun onDestroy\(\)[\s\S]*?network\.close\(\)/);
});
