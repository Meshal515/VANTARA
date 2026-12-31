/**
 * الحسابات المرتبطة: AniList وMyAnimeList وTrakt، لكل حساب في VANTARA على هذا الجهاز وحده.
 * الرمز في المخزن المشفّر (secret-store.js) ولا يدخل الإعدادات ولا السجل. ما يصل من الخدمة يُكتب بالكتابات المعتادة، على دفعات
 * تنتظر كلٌّ منها إقرارها كما في الاستعادة (backup.js)، فلا يفيض الطابور ولا يُقال «تم» وهو لم يصل.
 */
import { definePrefs, pref } from '../prefs.js';
import { dropSecret, getSecret, putSecret } from '../secret-store.js';
import { planSync } from './plan.js';
import { readMine } from './mine.js';
import { LinkError, SERVICES, transport } from './services.js';

export const DIRECTIONS = Object.freeze([
  { id: 'both', name: 'في الاتجاهين', note: 'ما زاد في أحدهما يصل الآخر' },
  { id: 'in', name: 'إلى VANTARA فقط', note: 'لا يُكتب شيء في حسابك هناك' },
  { id: 'out', name: 'من VANTARA فقط', note: 'لا يتغيّر شيء هنا' },
]);
const SECTION = { anime: 'الأنمي', manga: 'المانجا' };
definePrefs(Object.values(SERVICES).flatMap((s) => {
  const of = (key, title, fallback = true, rest = {}) => ({ id: `link.${s.id}.${key}`, group: 'links', scope: 'account', type: 'toggle', fallback, title, ...rest });
  return [
    of('on', 'المزامنة التلقائية'), of('dir', 'الاتجاه', 'both', { type: 'choice', options: DIRECTIONS }),
    of('library', 'المكتبة'), of('progress', 'التقدم'), of('rating', 'التقييم'),
    ...(s.sections.length > 1 ? s.sections.map((id) => of(id, SECTION[id])) : []),
  ];
}));
export const linkPref = (id, key) => pref(`link.${id}.${key}`);

const KEY = 'vantara.link.v1', BATCH = 40, EVERY = 6 * 3_600_000, GAP = 10 * 60_000, SETTLE = 90_000;
const WATCHED = ['library', 'completions', 'ratings', 'chapter_marks'];
/** حساب واحد على خادم واحد. لا ينقل اسمًا إلى مخزن آخر مهما كانت حروفه. */
const spaceOf = (sync) => (sync.user?.userId ? `${sync.localMode ? 'local' : sync.serverId ?? 'none'}:${sync.user.userId}`.replace(/[^a-z0-9._:]/gi, (c) => `-${c.codePointAt(0).toString(16)}-`) : null);
const readAll = () => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; } };

/** @param {{ sync: object, send?: Function, now?: () => number, pause?: (ms: number) => Promise<void> }} o */
export function createLinks({ sync, send = transport, now = Date.now, pause }) {
  const listeners = new Set(), running = new Map(), options = pause ? { pause } : {};
  const tell = () => { for (const l of listeners) l(); };
  const state = (id, space = spaceOf(sync)) => readAll()[space]?.[id] ?? null;
  function keep(id, space, change) {
    const all = readAll(), mine = { ...(all[space] ?? {}) };
    if (change) mine[id] = { ...(mine[id] ?? {}), ...change }; else delete mine[id];
    all[space] = mine;
    try { localStorage.setItem(KEY, JSON.stringify(all)); } finally { tell(); }
  }
  const secret = (id, space) => `link.${id}.${space}`;
  const saveKey = async (id, space, key) => { if (!(await putSecret(secret(id, space), JSON.stringify(key)))) throw new LinkError('storage'); };
  const readKey = async (name) => { try { return JSON.parse((await getSecret(name)) ?? 'null'); } catch { return null; } };
  const here = () => { const space = spaceOf(sync); if (!space) throw new LinkError('signed-out'); return space; };
  /** تبدّل الحساب أثناء العمل: يتوقف، ولا يُكتب في حساب غيره شيء. */
  const same = (space) => { if (spaceOf(sync) !== space) throw new LinkError('switched'); };

  async function token(id, space) {
    const key = await readKey(secret(id, space));
    if (!key?.access) throw new LinkError('expired');
    if (key.until - now() > 60_000) return key.access;
    if (!key.refresh || !SERVICES[id].renew) throw new LinkError('expired');
    let fresh;
    try { fresh = await SERVICES[id].renew(send, key); } catch (error) { throw error.status === 400 || error.status === 401 ? new LinkError('expired', error.status) : error; }
    await saveKey(id, space, { ...fresh, refresh: fresh.refresh ?? key.refresh });
    return fresh.access;
  }

  /** @returns {Promise<{ url: string, code?: string }>} ما يفتحه المتصفح. */
  async function begin(id) {
    const space = here(), step = await SERVICES[id].begin({ send });
    // نظام أندرويد قد يغلق التطبيق وأنت في المتصفح: ما ينتظر الرجوع يُحفظ مشفّرًا
    if (step.pending && !(await putSecret(`link.wait.${id}`, JSON.stringify({ space, ...step.pending })))) throw new LinkError('storage');
    return { url: step.url, code: step.code ?? null };
  }
  async function finish(id, given, extra = options) {
    const space = here(), waiting = SERVICES[id].way === 'paste' ? null : await readKey(`link.wait.${id}`);
    if (SERVICES[id].way !== 'paste' && waiting?.space !== space) throw new LinkError('state');
    const key = await SERVICES[id].finish(send, waiting, given, extra);
    await dropSecret(`link.wait.${id}`);
    same(space);
    const who = await SERVICES[id].who(send, key.access);
    same(space);
    await saveKey(id, space, key);
    // حساب آخر هناك: مقارنات الأول لا تخصه
    keep(id, space, null);
    keep(id, space, { who, linkedAt: now(), at: null, seen: {}, error: null });
    return who;
  }
  async function unlink(id) {
    const space = here();
    await dropSecret(secret(id, space));
    keep(id, space, null);
  }

  async function compare(id, space) {
    const access = await token(id, space), service = SERVICES[id];
    const sections = service.sections.length > 1 ? service.sections.filter((s) => linkPref(id, s)) : service.sections;
    const had = readMine(sync, { sections }).works;
    const theirs = await service.list(send, access, { sections, me: state(id, space)?.who?.id, options, have: (ref) => had.has(ref) });
    same(space);
    // تُقرأ بعد الرد لا قبله: ما أنهيته أثناء الطلب يُحسب، والمعرّفات التي عُرفت الآن
    const { works, unknown } = readMine(sync, { sections });
    const plan = planSync({ mine: works, theirs, dir: linkPref(id, 'dir'), want: { library: linkPref(id, 'library'), progress: linkPref(id, 'progress'), rating: linkPref(id, 'rating') }, seen: state(id, space)?.seen, step: service.step, now: now() });
    return { plan, access, unknown };
  }
  async function write(ops, space, progress) {
    for (let i = 0; i < ops.length; i += BATCH) {
      same(space);
      const ids = ops.slice(i, i + BATCH).map(([kind, payload]) => sync.enqueue(kind, payload, { requireDurable: true }));
      await sync.push({ force: true });
      if (ids.some((op) => sync.opState?.(op) === 'pending')) throw new LinkError('offline');
      progress(Math.min(ops.length, i + BATCH));
    }
  }
  /** ما سيحدث، بلا أن يحدث: يُعرض قبل أول مزامنة. */
  const preview = (id) => single(id, async (space) => { const { plan, unknown } = await compare(id, space); return { arriving: plan.arriving, leaving: plan.leaving, unknown }; });
  const syncNow = (id) => single(id, async (space) => {
    const { plan, access, unknown } = await compare(id, space), total = plan.pull.length + plan.push.length;
    let done = 0;
    await write(plan.pull, space, (n) => { done = n; running.get(id).part = done / total; tell(); });
    if (plan.push.length) await SERVICES[id].send(send, access, plan.push, { options, done: (part) => { same(space); done += part.length; running.get(id).part = done / total; tell(); } });
    same(space);
    keep(id, space, { at: now(), seen: plan.seen, last: { arriving: plan.arriving, leaving: plan.leaving, unknown }, error: null });
    return { arriving: plan.arriving, leaving: plan.leaving, unknown };
  });
  function single(id, work) {
    if (running.has(id)) return running.get(id).promise;
    const space = here(), job = { part: 0 };
    running.set(id, job);
    job.promise = (async () => {
      try { return await work(space); }
      catch (error) {
        const code = error instanceof LinkError ? error.code : 'service';
        // السبب باسمه وحده: لا رد الخدمة ولا الرمز
        if (code !== 'switched' && state(id, space)) keep(id, space, { error: code });
        throw error instanceof LinkError ? error : new LinkError(code);
      } finally { running.delete(id); tell(); }
    })();
    tell();
    return job.promise;
  }

  // ───────────── وحدها ─────────────
  // بعد أول مزامنة وافقت عليها فقط: عند فتح التطبيق إن مضت ست ساعات، وبعد أن تهدأ تغييراتك بعشر دقائق على الأقل بين مرتين.
  let timer = null;
  const tried = new Map(), ids = Object.keys(SERVICES);
  const last = (id) => Math.max(state(id)?.at ?? 0, tried.get(`${spaceOf(sync)}/${id}`) ?? 0);
  const ready = (id) => { const s = state(id); return Boolean(s?.at && s.error !== 'expired' && linkPref(id, 'on')); };
  async function tick(gap = EVERY) {
    if (!spaceOf(sync) || globalThis.navigator?.onLine === false) return;
    for (const id of ids) if (ready(id) && now() - last(id) >= gap) { tried.set(`${spaceOf(sync)}/${id}`, now()); await syncNow(id).catch(() => {}); }
  }
  function start() {
    const onSight = () => { if (globalThis.document?.visibilityState === 'visible') void tick(); };
    const first = setTimeout(() => void tick(), 20_000);
    const off = sync.onChange((tables) => {
      if (running.size || !tables?.some?.((t) => WATCHED.includes(t))) return;
      const linked = ids.filter(ready);
      if (!linked.length) return;
      clearTimeout(timer); timer = setTimeout(() => void tick(GAP), Math.max(SETTLE, ...linked.map((id) => GAP - (now() - last(id)))));
    });
    globalThis.document?.addEventListener('visibilitychange', onSight);
    return () => { off(); clearTimeout(first); clearTimeout(timer); globalThis.document?.removeEventListener('visibilitychange', onSight); };
  }
  return { state, begin, finish, unlink, preview, syncNow, tick, start, running: (id) => running.get(id) ?? null, onChange: (l) => { listeners.add(l); return () => listeners.delete(l); } };
}
/** رجوع من صفحة الموافقة: `com.vantara.app(.debug)://link/<خدمة>?…`، أو `null`. */
export function linkReturn(url) {
  const id = /^com\.vantara\.app(?:\.debug)?:\/\/link\/([a-z]+)\?/.exec(String(url ?? ''))?.[1];
  return id && SERVICES[id]?.way === 'return' ? { id, url: String(url) } : null;
}
