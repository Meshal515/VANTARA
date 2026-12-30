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
