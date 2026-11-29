#!/usr/bin/env python3
"""Prepare first archive candidate. No production server, no updates, source use is explicit.
The historical sync service is not deployed: this candidate does NOT fake a login.
"""
import pathlib, sys
r=pathlib.Path(sys.argv[1])
def replace(path, old, new, n=1):
    f=r/path
    s=f.read_text(encoding="utf-8")
    assert s.count(old)==n,(path,old,s.count(old))
    f.write_text(s.replace(old,new),encoding="utf-8")
# The offline preflight already seals all three production endpoints and removes
# the update installation permission. Restore Internet for explicit source use.
replace("android/app/src/main/AndroidManifest.xml",
    '<uses-permission android:name="android.permission.INTERNET" tools:node="remove" />',
    '<uses-permission android:name="android.permission.INTERNET" />')
# Do not load any extensions before the user opens the source switch.
replace("android/app/src/main/kotlin/com/vantara/plugins/ExtensionEnginePlugin.kt",
    '''        scope.launch {
            for (spec in SPIKE_SOURCES) {
                if (spec.blockedReason != null) continue
                launch { runCatching { obtain(spec.pkg) } }
            }
        }''',
    '        // Archive: source initialization is deliberately on demand.')
# Freeze the native updater and JS discovery. Package identity and installer
# permission are independent protections.
replace("android/app/src/main/java/com/vantara/app/MainActivity.java",
    '        registerPlugin(AppUpdatePlugin.class);',
    '        // Archive: never register the production APK/web updater.')
replace("apps/web/lib/updater.js",
    "const plugin = () => globalThis.Capacitor?.Plugins?.AppUpdate ?? null;",
    "const plugin = () => null; // Archive: no production update discovery")
# Source flag lives only in this web session; no startup source networking.
replace("apps/web/lib/extension-engine.js",
    "function bridge() {",
    """let archiveSourcesEnabled = false;
export function setArchiveSourcesEnabled(enabled) { archiveSourcesEnabled = enabled === true; }
export function archiveSourcesAreEnabled() { return archiveSourcesEnabled; }
function bridge() {""")
replace("apps/web/lib/extension-engine.js",
    "return bridge() !== null;",
    "return archiveSourcesEnabled && bridge() !== null;")
replace("apps/web/lib/extension-engine.js",
    "const plugin = bridge();",
    """if (!archiveSourcesEnabled) throw new Error('المصادر متوقفة في الأرشيف');
    const plugin = bridge();""")
replace("apps/web/lib/extension-engine.js",
    "export default {\n",
    "export default {\n    setArchiveSourcesEnabled,\n    archiveSourcesAreEnabled,\n")
# The original shell can render its historical guest view without a session.
# On the archive entry screen the user decides whether to browse with sources.
# Sync remains unavailable until an isolated historical service is configured.
replace("apps/web/app.js",
    """    case 'gate': {
      state.screen = 'GATE';""",
    """    case 'gate': {
      if (!syncConfigured()) { globalThis.location.reload(); return; }
      state.screen = 'GATE';""")
f=r/"apps/web/app.js"
s=f.read_text(encoding="utf-8")
start=s.index("  if (!syncConfigured()) {\n", s.index("async function boot()"))
end=s.index("\n  if (sync.signedIn)",start)
s=s[:start]+"""  if (!syncConfigured()) {
    const wrap = el('main', 'gate');
    const inner = el('section', 'gate__inner');
    inner.append(el('h1', 'gate__word', 'VANTARA'));
    inner.append(el('p', 'gate__message', 'الأرشيف 1 · 0.0.3'));
    const label = el('label', 'gate__message', 'تفعيل المصادر لهذه الجلسة');
    const sources = el('input');
    sources.type = 'checkbox';
    sources.checked = false;
    sources.addEventListener('change', () => engine.setArchiveSourcesEnabled(sources.checked));
    label.append(sources);
    inner.append(label);
    inner.append(el('p', 'gate__message', 'المزامنة متوقفة — لا يوجد خادم أرشيف مستقل'));
    const open = el('button', 'btn', 'فتح الأرشيف');
    open.type = 'button';
    open.addEventListener('click', () => void go({ name: 'home' }));
    inner.append(open);
    wrap.append(inner);
    mount(wrap);
    return;
  }
"""+s[end:]
f.write_text(s,encoding="utf-8")
# No production server probes from the historical endpoint-settings sheet.
replace("apps/web/v35/shell.js",
    "  function openServerSheet() {",
    """  function openServerSheet() {
    // Archive endpoints are sealed. Do not probe a typed URL.
    openSheet(body => body.append(el('p', null, 'المزامنة متوقفة في الأرشيف')));
  }

  function archiveDisabledOriginalServerSheet() {""")
# Preserve its original home layout; only identify the intentional source-off state.
replace("apps/web/v35/shell.js",
    "title: 'المصادر داخل تطبيق أندرويد', text: 'الكتالوج يُقرأ من مصادرنا العربية بمحرّك التطبيق — افتح VANTARA على الجوال.'",
    "title: 'المصادر متوقفة', text: 'فعّل المصادر من شاشة دخول الأرشيف عند الحاجة.'")
print("VANTARA 1 candidate: historical home; sources explicit per session; production sync and updates sealed. Isolated sync not yet implemented.")
