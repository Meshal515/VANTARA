/**
 * مسرح الإضافات (30 ديسمبر 2026): وحدات التطبيق نفسها داخل WebView الحقيقي، بحساب ومحرك ثابتين بلا شبكة.
 * كل دالة تُرسل للصفحة كما هي: لا تعتمد على شيء خارجها.
 */

/** حساب يذكر مستودعًا لا يعرفه الجهاز وإضافتين منه، ومحرك يسجّل كل نداء. اسم المستودع يحمل وسمًا ومحرف اتجاه. */
export async function mountRepositoryQuestion() {
  const [{ startExtensionSync, fieldKey }, { showExtensionConsent }] = await Promise.all([import('/lib/extension-sync.js'), import('/lib/extension-consent.js')]);
  document.querySelectorAll('.vwel').forEach((n) => { n.style.display = 'none'; });
  const url = 'https://repo.journey.example/manga', fingerprint = 'ab'.repeat(32);
  const data = { [fieldKey('extrepo_', url)]: { url, name: '<img src=x>\u202EKeiyoushi', fingerprint, on: true, at: 1 } };
  for (const pkg of ['org.journey.extension.one', 'org.journey.extension.two']) data[fieldKey('extpkg_', pkg)] = { pkg, repo: url, on: true, at: 1 };
  const memory = new Map();
  const state = { repos: [], installed: [] };
  const target = {
    list: async () => structuredClone(state),
    addRepo: async (r) => { state.repos.push(r); }, removeRepo: async () => {},
    install: async (x) => { state.installed.push(x); }, uninstall: async () => {},
  };
  const start = async () => {
    window.__question?.driver.stop();
    const driver = startExtensionSync({
      sync: { serverId: 'journey', user: { userId: 'u' }, row: () => ({ data }), enqueue: async () => {} }, target,
      storage: { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => memory.set(k, v) },
      onPending: (list) => showExtensionConsent(list, (repository, yes) => driver.decide(repository, yes)),
    });
    window.__question = { driver, state, start, forget: () => memory.clear() };
    await driver.reconcile();
  };
  await start();
  await new Promise((r) => setTimeout(r, 400));
}

/** ما يراه المستخدم من السؤال، وما وصل المحرك حتى الآن. */
export function readRepositoryQuestion() {
  const { state } = window.__question;
  const text = (s) => document.querySelector(`.vask ${s}`)?.textContent ?? null;
  return {
    shown: Boolean(document.querySelector('.vask')), name: text('.vask__name'), place: text('.vask__place'), count: text('.vask__count'),
    images: document.querySelectorAll('.vask img').length, focused: Boolean(document.activeElement?.closest?.('.vask')),
    repos: state.repos.length, installed: state.installed.length,
  };
}

export async function restartRepositoryQuestion(forget) {
  if (forget) window.__question.forget();
  await window.__question.start();
  await new Promise((r) => setTimeout(r, 400));
}

export function closeRepositoryQuestion() {
  window.__question?.driver.stop();
  delete window.__question;
  document.querySelectorAll('.vwel').forEach((n) => { n.style.display = ''; });
}

/** صفحتا مصدرين على موقع واحد يطلب التحقق، ومصدر ثالث على موقع آخر. صفحة التحقق بديلة: الاختبار لتدفق الواجهة لا للموقع. */
export async function mountSiteCheck() {
  const [{ createSourceVerification }, { renderSourceMode }] = await Promise.all([import('/lib/source-verification.js'), import('/v35/source-mode.js')]);
  document.querySelectorAll('.vwel').forEach((n) => { n.style.display = 'none'; });
  const stage = document.createElement('div');
  stage.id = 'siteCheck';
  stage.className = 'v35';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#000;overflow:auto';
  document.body.append(stage);
  const seen = { opened: 0, asked: {}, answer: 'cancelled' };
  const passed = new Set();
  const verification = createSourceVerification({ plugin: {
    pending: async () => ({ pending: ['www.one.example', 'two.example'].filter((h) => !passed.has(h)).map((host) => ({ host, token: host, state: 'required' })) }),
    addListener: async () => ({ remove: async () => {} }),
    begin: async ({ host }) => {
      seen.opened += 1;
      await new Promise((r) => setTimeout(r, 200));
      if (seen.answer !== 'verified') return { host, state: 'cancelled', reason: 'user_cancelled' };
      passed.add(host);
      return { host, state: 'verified' };
    },
  } });
  await verification.ready;
  for (const [id, host] of [['a', 'www.one.example'], ['b', 'www.one.example'], ['c', 'two.example']]) {
    const view = renderSourceMode({
      addon: { key: id, name: `Source ${id}`, sourceId: id, homepage: `https://${host}`, contentTypes: ['anime'], capabilities: ['home', 'search'] },
      adapter: { home: async () => {
        seen.asked[id] = (seen.asked[id] ?? 0) + 1;
        if (!passed.has(host)) throw Object.assign(new Error('الموقع يطلب تحققًا'), { code: 'VERIFICATION_REQUIRED', data: { needsHuman: true, verificationHost: host } });
        return { items: [{ id: `${id}-1`, title: `Work of ${id}` }] };
      } },
      onVerify: (error, retry) => verification.beginSource({ host: error.data.verificationHost, sourceId: id, retry }),
    });
    view.dataset.journey = id;
    stage.append(view);
  }
  window.__siteCheck = { seen, verification };
  await new Promise((r) => setTimeout(r, 900));
}

export function readSiteCheck(answer) {
  const { seen } = window.__siteCheck;
  if (answer) seen.answer = answer;
  const state = (id) => {
    const view = document.querySelector(`#siteCheck [data-journey="${id}"]`);
    return view.querySelector('.addon-source-error') ? 'waiting' : view.querySelector('.up-title') ? 'works' : 'empty';
  };
  return { opened: seen.opened, asked: { ...seen.asked }, a: state('a'), b: state('b'), c: state('c') };
}

export function closeSiteCheck() {
  window.__siteCheck?.verification.close();
  delete window.__siteCheck;
  document.querySelector('#siteCheck')?.remove();
  document.querySelectorAll('.vwel').forEach((n) => { n.style.display = ''; });
}

/** إضافة مانجا حقيقية من المستودع الرسمي (شبكة المحاكي)، ومعرّف مصدرها وإصدارها. */
export async function installRealSource(pkg) {
  const { KEIYOUSHI } = await import('/lib/extension-engine.js');
  const plugin = globalThis.Capacitor.Plugins.ExtensionEngine;
  await plugin.addRepo({ url: KEIYOUSHI.url, fingerprint: KEIYOUSHI.fingerprint });
  await plugin.installExtension({ repo: KEIYOUSHI.url, pkg });
  const row = (await plugin.repos()).installed.find((x) => x.pkg === pkg);
  return { id: row.sourceIds[0], version: row.version };
}

/** كما يفتحه المستخدم: المحرك الأصلي يحمّل الإضافة فعلًا، ثم ما تعرضه صفحة الإضافات. */
export async function openRealSource({ id, pkg }) {
  const plugin = globalThis.Capacitor.Plugins.ExtensionEngine;
  const error = await plugin.prepare({ sourceId: id }).then((r) => (r?.ok ? null : 'not ok'), (e) => String(e?.message ?? e));
  const row = (await plugin.repos()).installed.find((x) => x.pkg === pkg);
  return { error, version: row?.version ?? null, listed: (await plugin.sources()).sources.some((s) => s.id === id) };
}

/** خدمة إضافة أُزيلت من موقعها، بالنقل الأصلي نفسه الذي تستعمله إضافات Stremio. */
export async function askRemovedAddon() {
  const { createNativeTransport } = await import('/addons/native-transport.js');
  const error = await createNativeTransport().json('https://raw.githubusercontent.com/keiyoushi/extensions/repo/no-such-addon/manifest.json').then(() => null, (e) => e);
  return { status: error?.status ?? null, message: error?.message ?? null };
}
