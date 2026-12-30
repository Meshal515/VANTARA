/**
 * المرحلة 3 من «صفر مصادر مدمجة» (docs/audits/ZERO_BUILTIN_MIGRATION_PLAN.md): قائمة الإضافات في حسابك.
 *
 * النموذج الهجين (قرار المالك 21 نوفمبر): الإضافات نفسها (الكود) على الجهاز دائمًا، تُنزَّل من مستودعها موقّعة؛ والحساب
 * يحفظ **القائمة** فقط، بياناتك أنت: روابط المستودعات التي أضفتها ومفاتيح توقيعها، وأسماء الإضافات التي ثبّتها.
 * الخادم لا يفتحها ولا يعرضها لأحد (صف `settings` لصاحبه وحده)، ولا يمر عبره أي كود أو محتوى.
 *
 *  - حقل لكل مستودع (`extrepo_<بصمة الرابط>`) ولكل إضافة (`extpkg_<بصمة الحزمة>`)، بقيمة {on, at}: الدمج على مستوى
 *    الحقل في الخادم لا يضيّع تغيير جهاز آخر، والأحدث (at) يغلب.
 *  - ما تفعله بيدك يُكتب فورًا (onLocalExtensionChange)، ويُحفظ في سجل محلي حتى يرجع من الخادم، فلا تعيد المزامنة
 *    تثبيت ما حذفته وأنت بلا شبكة.
 *  - جهاز يرى في حسابك إضافة غير مثبّتة عنده: يضيف مستودعها (بمفتاح التوقيع نفسه، وإلا يرفض) ويثبّتها. وحذف من جهاز
 *    يحذف من الباقي.
 *  - أول مرة لكل حساب على جهاز: ما عنده يُضاف للحساب (التبنّي). بعدها ما ليس في الحساب لا يُلمس ولا يُكتب.
 *  - فشل تثبيت لا يكرر بلا حد: يُعاد بعد مهلة.
 *
 * القائمة يحفظها الخادم، فهي اقتراح لا أمر (قرار المالك 30 ديسمبر: أمان وسهولة):
 *  - المستودع الرسمي (رابطه وبصمته معًا) وكل مستودع موجود على هذا الجهاز بالبصمة نفسها: تتزامن إضافاته بلا سؤال.
 *  - غيره ينتظر ضغطة واحدة للمستودع كله (extension-consent.js). الجواب محفوظ على الجهاز لهذا الحساب والرابط والبصمة،
 *    و«لا» محلية لا تغيّر الحساب. بصمة ناقصة أو تخالف المعروفة لا تُضاف ولا يُسأل عنها.
 *  - الحذف القادم من حساب يطبَّق على ما أُضيف بذلك الحساب فقط، فخادم آخر لا يحذف إضافاتك.
 */

import { KEIYOUSHI } from './extension-engine.js';
import { serverIdOf } from './server-storage.js';
import { isBlockedSource } from './source-policy.js';

export const REPO_PREFIX = 'extrepo_';
export const EXT_PREFIX = 'extpkg_';
const LEDGER_KEY = 'vantara.extensionSync.v1';
/** جواب المستخدم: `{ <الحساب>: { '<الرابط> <البصمة>': 'yes'|'no' } }`. */
const CONSENT_KEY = 'vantara.extensionConsent.v1';
/** بأي حساب أُضيف كل ما على الجهاز: `{ 'ext:<الحزمة>'|'repo:<الرابط>': <الحساب>|'device' }`. */
const ORIGIN_KEY = 'vantara.extensionOrigin.v1';
const ON_DEVICE = 'device';
const MAX_PENDING = 20;
const FINGERPRINT = /^[0-9a-f]{64}$/;
const RETRY_MS = 10 * 60_000;
const PKG_RULE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;
const isBlockedPkg = (pkg) => isBlockedSource({ id: pkg, pkg });

/** بصمة ثابتة قصيرة (FNV-1a 64) لاسم الحقل: الرابط واسم الحزمة قد يطولان أو يحويان رموزًا لا يقبلها مفتاح الحقل. */
export function fieldKey(prefix, value) {
  let h = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(String(value))) {
    h ^= BigInt(byte);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return prefix + h.toString(16).padStart(16, '0');
}

const httpsUrl = (url) => { try { const u = new URL(String(url)); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } };
const print = (value) => String(value ?? '').toLowerCase().replace(/:/g, '');
const consentKey = (url, fingerprint) => `${url} ${print(fingerprint)}`;
const fresher = (a, b) => (!a ? b : !b ? a : Number(b.at) > Number(a.at) ? b : a);

/** قائمة الحساب من `settings.data` (نص JSON أو كائن). كل حقل يُتحقق من اسمه ومحتواه؛ الغريب يُتجاهل. */
export function readAccount(data) {
  let value = data;
  if (typeof value === 'string') { try { value = JSON.parse(value); } catch { value = null; } }
  const repos = new Map(), exts = new Map();
  if (!value || typeof value !== 'object') return { repos, exts };
  for (const [key, rec] of Object.entries(value)) {
    if (!rec || typeof rec !== 'object' || typeof rec.on !== 'boolean' || !Number.isFinite(Number(rec.at))) continue;
    if (key.startsWith(REPO_PREFIX) && httpsUrl(rec.url) && fieldKey(REPO_PREFIX, rec.url) === key) repos.set(key, rec);
    else if (key.startsWith(EXT_PREFIX) && PKG_RULE.test(String(rec.pkg ?? '')) && fieldKey(EXT_PREFIX, rec.pkg) === key) exts.set(key, rec);
  }
  return { repos, exts };
}

/** حقل ما فعله المستخدم بيده: إضافة/إزالة مستودع، تثبيت/حذف إضافة. */
export function fieldFor(change, at) {
  if (change?.type === 'repo' && httpsUrl(change.url)) {
    return [fieldKey(REPO_PREFIX, change.url), { url: change.url, name: change.name ?? null, fingerprint: change.fingerprint ?? null, on: Boolean(change.on), at }];
  }
  if (change?.type === 'ext' && PKG_RULE.test(String(change.pkg ?? ''))) {
    if (Boolean(change.on) && isBlockedPkg(change.pkg)) return null;
    return [fieldKey(EXT_PREFIX, change.pkg), { pkg: change.pkg, repo: change.repo ?? null, on: Boolean(change.on), at }];
  }
  return null;
}

/**
 * الخطة (دالة خالصة): ما يُكتب للحساب، وما يُضاف ويُثبَّت ويُحذف على هذا الجهاز.
 * `local`: { repos: [{url, name, fingerprint}], installed: [{pkg, repo}] } من المحرك.
 * `ledger`: ما كتبه هذا الجهاز ولم يرجع من الخادم بعد (يغلب الأقدم منه). `adopt`: أول مرة لهذا الحساب هنا.
 * `answers`: أجوبة المستخدم لهذا الحساب (consentKey ← yes/no). `mine(kind, id)`: هل أُضيف هنا بهذا الحساب؟
 * `pending`: مستودعات تنتظر ضغطة، كل واحد بعدد إضافاته.
 */
export function planSync({ account, ledger = {}, local, adopt = false, now = Date.now(), answers = {}, mine = () => false }) {
  const push = {}, pending = new Map();
  const addRepos = [], removeRepos = [], installs = [], uninstalls = [];
  const localRepos = new Map((local?.repos ?? []).map((r) => [String(r.url), r]));
  const installed = new Map((local?.installed ?? []).map((x) => [String(x.pkg), x]));
  const effective = (map, prefix) => {
    const out = new Map(map);
    for (const [key, rec] of Object.entries(ledger)) if (key.startsWith(prefix)) out.set(key, fresher(out.get(key), rec));
    return out;
  };
  const repos = effective(account.repos, REPO_PREFIX);
  const exts = effective(account.exts, EXT_PREFIX);

  /** yes: بلا سؤال. ask: ينتظر المستخدم. no: رفضه. never: هوية ناقصة أو تخالف المعروف لهذا الرابط. */
  const verdict = (url, fingerprint) => {
    const key = print(fingerprint), here = localRepos.get(String(url));
    if (!FINGERPRINT.test(key)) return 'never';
    if (url === KEIYOUSHI.url) return key === KEIYOUSHI.fingerprint ? 'yes' : 'never';
    if (here) return print(here.fingerprint) === key ? 'yes' : 'never';
    return answers[consentKey(url, key)] ?? 'ask';
  };
  for (const rec of repos.values()) {
    const here = localRepos.has(String(rec.url));
    if (!rec.on) { if (here && mine('repo', rec.url)) removeRepos.push(rec.url); continue; }
    if (here) continue;
    const says = verdict(rec.url, rec.fingerprint);
    if (says === 'yes') addRepos.push({ url: rec.url, fingerprint: print(rec.fingerprint) });
    else if (says === 'ask' && pending.size < MAX_PENDING) pending.set(rec.url, { url: rec.url, fingerprint: print(rec.fingerprint), name: rec.name ?? null, count: 0 });
  }
  for (const rec of exts.values()) {
    const pkg = String(rec.pkg);
    const here = installed.has(pkg);
    if (isBlockedPkg(pkg)) {
      // بوابة SAFE الإلزامية: لا استعادة لأي إضافة محجوبة عبر المزامنة، وإزالة ما وُجد منها محليًا.
      if (here && !uninstalls.includes(pkg)) uninstalls.push(pkg);
      continue;
    }
    if (!rec.on) { if (here && mine('ext', pkg)) uninstalls.push(pkg); continue; }
    if (here || !rec.repo) continue;
    // البصمة المعلنة في الحساب للمستودع، أو بصمته على هذا الجهاز إن لم يذكره الحساب
    const listed = repos.get(fieldKey(REPO_PREFIX, rec.repo)), known = localRepos.get(String(rec.repo));
    if (!known && !listed?.on) continue;
    const fingerprint = print(listed?.on ? listed.fingerprint : known.fingerprint);
    if (verdict(rec.repo, fingerprint) === 'yes') installs.push({ pkg, repo: rec.repo, fingerprint });
    else if (pending.has(rec.repo)) pending.get(rec.repo).count += 1;
  }
  for (const x of installed.values()) {
    if (isBlockedPkg(x.pkg) && !uninstalls.includes(x.pkg)) uninstalls.push(x.pkg);
  }
  if (adopt) {
    for (const r of localRepos.values()) {
      const key = fieldKey(REPO_PREFIX, r.url);
      if (!repos.has(key) && httpsUrl(r.url)) push[key] = { url: r.url, name: r.name ?? null, fingerprint: r.fingerprint ?? null, on: true, at: now };
    }
    for (const x of installed.values()) {
      if (isBlockedPkg(x.pkg)) continue;
      const key = fieldKey(EXT_PREFIX, x.pkg);
      if (!exts.has(key) && PKG_RULE.test(String(x.pkg))) push[key] = { pkg: x.pkg, repo: x.repo ?? null, on: true, at: now };
    }
  }
  return { push, addRepos, removeRepos, installs, uninstalls, pending: [...pending.values()] };
}

/**
 * المشغّل: يقرأ حسابك من المزامنة، ويطبّق الخطة على المحرك. `target` من المحرك (`syncTarget` في extension-engine.js):
 * نداءاته لا تمر بـonLocalExtensionChange، فما تطبّقه المزامنة لا يُكتب من جديد.
 * `onPending(list)`: المستودعات التي تنتظر جوابك الآن (فارغة = لا سؤال)، والجواب بـ`decide`.
 */
export function startExtensionSync({ sync, target, storage = globalThis.localStorage, now = () => Date.now(), retryMs = RETRY_MS, onPending = () => {} } = {}) {
  if (!sync || !target) return null;
  // المحرك يُسأل عند كل جولة: جسر ويندوز أو الجوال قد يجهز بعد بدء الواجهة
  const engineTarget = () => (typeof target === 'function' ? target() : target);
  const owner = () => sync.user?.userId ?? null;
  // المعرّف وحده يختاره كل خادم لنفسه: الحساب هو الخادم والمعرّف معًا
  const scopeOf = (user) => `${sync.localMode ? 'local' : serverIdOf(sync.serverId)}:${user}`;
  const read = (key) => { try { return JSON.parse(storage?.getItem(key) ?? 'null'); } catch { return null; } };
  const save = (key, value) => { try { storage?.setItem(key, JSON.stringify(value)); } catch { /* تخزين ممتلئ: السجل في الذاكرة يكفي للجلسة */ } };
  const readLedger = () => read(LEDGER_KEY) ?? {};
  const failedAt = new Map();
  let running = null, again = false, stopped = false, shown = '[]';

  function ask(list) {
    const next = JSON.stringify(list);
    if (next === shown) return;
    shown = next;
    try { onPending(list); } catch { /* واجهة معطوبة لا توقف المزامنة */ }
  }

  async function write(scope, fields) {
    if (!Object.keys(fields).length) return;
    const all = readLedger();
    const mine = all[scope] ?? { adopted: false, fields: {} };
    mine.fields = { ...mine.fields, ...fields };
    all[scope] = mine;
    save(LEDGER_KEY, all);
    await sync.enqueue('settings.patch', { fields }, { requireDurable: true });
  }

  const remember = (id, scope) => { const all = read(ORIGIN_KEY) ?? {}; all[id] ??= scope; save(ORIGIN_KEY, all); };
  const forget = (id) => { const all = read(ORIGIN_KEY); if (all && id in all) { delete all[id]; save(ORIGIN_KEY, all); } };

  /** ما فعلته بيدك: يُكتب لحسابك فورًا. */
  async function onLocal(change) {
    const user = owner();
    if (!user || stopped) return;
    const field = fieldFor(change, now());
    if (!field) return;
    const id = change.type === 'repo' ? `repo:${change.url}` : `ext:${change.pkg}`;
    if (change.on) remember(id, scopeOf(user));
    else {
      forget(id);
      // أزلته بيدك: موافقتك السابقة عليه انتهت
      if (change.type === 'repo') {
        const all = read(CONSENT_KEY) ?? {};
        for (const answers of Object.values(all)) for (const key of Object.keys(answers)) if (key.startsWith(`${change.url} `)) delete answers[key];
        save(CONSENT_KEY, all);
      }
    }
    await write(scopeOf(user), { [field[0]]: field[1] }).catch(() => {});
  }

  /** بأي حساب جاء كل ما على الجهاز. ما لا نعرف حسابه ملك الجهاز، فلا يحذفه أي خادم. */
  function origins(local, account, scope, upgraded) {
    const before = read(ORIGIN_KEY);
    const after = {};
    const set = (id, rec) => { after[id] = before?.[id] ?? (!before && upgraded && rec?.on ? scope : ON_DEVICE); };
    for (const r of local.repos) set(`repo:${r.url}`, account.repos.get(fieldKey(REPO_PREFIX, r.url)));
    for (const x of local.installed) set(`ext:${x.pkg}`, account.exts.get(fieldKey(EXT_PREFIX, x.pkg)));
    save(ORIGIN_KEY, after);
    return after;
  }

  async function pass() {
    const user = owner();
    if (!user || stopped) { ask([]); return null; }
    const scope = scopeOf(user);
    const account = readAccount(sync.row('settings', user)?.data ?? null);
    const all = readLedger();
    // سجل النسخ السابقة كان بمعرّف المستخدم وحده؛ `before` تبقى حتى تُكتب أصول ما على الجهاز (origins)
    const mine = all[scope] ?? (all[user] ? { ...all[user], before: true } : { adopted: false, fields: {} });
    delete all[user];
    // ما رجع من الخادم بقيمة لا تقل حداثة يخرج من السجل
    for (const [key, rec] of Object.entries(mine.fields)) {
      const back = account.repos.get(key) ?? account.exts.get(key);
      if (back && Number(back.at) >= Number(rec.at)) delete mine.fields[key];
    }
    all[scope] = mine;
    save(LEDGER_KEY, all);
    const t = engineTarget();
    if (!t) return null;
    const state = await t.list();
    if (owner() !== user || stopped) return null;
    const local = {
      repos: (state?.repos ?? []).map((r) => ({ url: r.url, name: r.name, fingerprint: r.fingerprint ?? null })),
      installed: (state?.installed ?? []).map((x) => ({ pkg: x.pkg, repo: x.repo ?? null })),
    };
    const from = origins(local, account, scope, mine.before === true);
    const plan = planSync({
      account, ledger: mine.fields, local, adopt: !mine.adopted, now: now(),
      answers: read(CONSENT_KEY)?.[scope] ?? {}, mine: (kind, id) => from[`${kind}:${id}`] === scope,
    });
    ask(plan.pending);
    await write(scope, plan.push);
    if (!mine.adopted) { const latest = readLedger(); latest[scope] = { ...(latest[scope] ?? { fields: {} }), adopted: true }; save(LEDGER_KEY, latest); }
    // لم يفشل قط = مستحق الآن؛ فشل = بعد المهلة من فشله فقط
    const due = (key) => !failedAt.has(key) || failedAt.get(key) + retryMs <= now();
    const attempt = async (key, fn) => {
      if (!due(key) || owner() !== user || stopped) return false;
      try { await fn(); failedAt.delete(key); return true; } catch { failedAt.set(key, now()); return false; }
    };
    for (const r of plan.addRepos) if (await attempt(`repo:${r.url}`, () => t.addRepo(r))) remember(`repo:${r.url}`, scope);
    for (const x of plan.installs) if (await attempt(`ext:${x.pkg}`, () => t.install(x))) remember(`ext:${x.pkg}`, scope);
    for (const pkg of plan.uninstalls) if (await attempt(`del:${pkg}`, () => t.uninstall({ pkg }))) forget(`ext:${pkg}`);
    for (const url of plan.removeRepos) if (await attempt(`unrepo:${url}`, () => t.removeRepo({ url }))) forget(`repo:${url}`);
    return plan;
  }

  /** جواب المستخدم على مستودع معروض: يُحفظ على هذا الجهاز لهذا الحساب والرابط والبصمة، ثم تُطبَّق القائمة. */
  function decide({ url, fingerprint }, yes) {
    const user = owner();
    if (!user || stopped) return Promise.resolve(null);
    const all = read(CONSENT_KEY) ?? {};
    all[scopeOf(user)] = { ...all[scopeOf(user)], [consentKey(url, fingerprint)]: yes ? 'yes' : 'no' };
    save(CONSENT_KEY, all);
    return reconcile();
  }

  /** مطابقة جهازك بحسابك: عند الإقلاع وعند كل تغيّر في الحساب. نداء واحد في كل مرة، والمتأخر يُجمع في جولة تالية. */
  function reconcile() {
    if (running) { again = true; return running; }
    running = pass().catch(() => null).finally(() => {
      running = null;
      if (again && !stopped) { again = false; void reconcile(); }
    });
    return running;
  }

  return { reconcile, onLocal, decide, stop: () => { stopped = true; ask([]); } };
}
