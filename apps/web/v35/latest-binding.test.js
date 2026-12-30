/**
 * ربط «آخر التحديثات» بالقشرة كما هو في shell.js (النص نفسه يُشغَّل هنا ببدائل): متى تتحدث الرئيسية، ومتى يُسحب جديد
 * الأعضاء، ومن يُسمع بعد تبديل الحساب.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createFeedSnapshot } from './feed-snapshot.js';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const slice = (text, from, to) => { const a = text.indexOf(from), b = text.indexOf(to, a); if (a < 0 || b < 0) throw new Error(`moved: ${from}`); return text.slice(a, b); };
const BINDING = slice(read('./shell.js'), '  let latestRunnerRef = null;', '  onChapters(observeMangaChapters);');

function bind({ signedIn = true, pull = async () => {} } = {}) {
  const runners = [];
  let changed = () => {}, mirror = null;
  const migrations = [];
  const scope = {
    sync: { serverId: 's1', user: { userId: 'a' }, signedIn, localMode: false, ready: Promise.resolve(), translation: vi.fn(), onChange: (fn) => { changed = fn; return () => {}; } },
    openLatestStore: ({ account }) => ({ account }),
    startLatestRunner: () => {
      const listeners = new Set();
      const runner = { onEvents: (fn) => listeners.add(fn), onProgress() {}, stop: vi.fn(), pullNow: vi.fn(pull), observe: vi.fn(), announce: (events) => { for (const fn of listeners) fn(events); } };
      runners.push(runner);
      return runner;
    },
    connectLocalMangaObserver() {}, connectLocalTimeline: (o) => { mirror = o.mirror; },
    mirrorServer: async ({ onEvents }) => onEvents([{}]), migrateLatest: async (o) => { migrations.push(o); return { done: true }; },
    refreshHomeUpdates: vi.fn(async () => {}), rememberCover() {}, announceCover() {}, q: () => null, currentPage: () => 'home', motionActive: () => false, afterMotion: (_p, fn) => fn(),
    handsDown: 0, handsAt: 0, latestDebugStore: null, latestMigrationReady: false,
  };
  // sloppy mode عمدًا: `with` يعطي النص متغيرات القشرة بأسمائها
  new Function('scope', `with (scope) { ${BINDING} }`)(scope);
  return { ...scope, scope, runners, migrations, session: () => changed(['session']), mirror: (s) => mirror(s) };
}

beforeEach(() => { vi.useFakeTimers({ now: 1_800_000_000_000 }); });
afterEach(() => { vi.useRealTimers(); });

it('أول خبر يحدّث الرئيسية فورًا، وأخبار متتابعة لا تؤجل التحديث حتى تسكت كلها', async () => {
  const app = bind();
  app.runners[0].announce([{}]);
  await vi.advanceTimersByTimeAsync(200);
  expect(app.refreshHomeUpdates).toHaveBeenCalledTimes(1);
  for (let i = 0; i < 40; i += 1) { app.runners[0].announce([{}]); await vi.advanceTimersByTimeAsync(250); } // 10 ثوانٍ بلا سكوت
  const calls = app.refreshHomeUpdates.mock.calls.length;
  expect(calls).toBeGreaterThanOrEqual(8);
  expect(calls).toBeLessThanOrEqual(14); // ولا مرة لكل خبر
});

it('لا رسم والإصبع على الشاشة، ويُرسم حين تسكن', async () => {
  const app = bind();
  app.scope.handsDown = 1;
  app.runners[0].announce([{}]);
  await vi.advanceTimersByTimeAsync(3000);
  expect(app.refreshHomeUpdates).not.toHaveBeenCalled();
  app.scope.handsDown = 0;
  await vi.advanceTimersByTimeAsync(1000);
  expect(app.refreshHomeUpdates).toHaveBeenCalledTimes(1);
});

it('فتح القفل يسحب جديد الأعضاء، وتجديد الجلسة لا يسحب', async () => {
  const app = bind({ signedIn: false });
  await vi.advanceTimersByTimeAsync(0);
  const before = app.runners[0].pullNow.mock.calls.length;
  app.sync.signedIn = true;
  app.session();
  expect(app.runners[0].pullNow.mock.calls.length).toBe(before + 1);
  app.session();
  app.session();
  expect(app.runners[0].pullNow.mock.calls.length).toBe(before + 1);
});

it('تبديل الحساب: محرك الأول يقف، وما يبلّغه بعدها لا يحدّث شاشة الثاني', async () => {
  const app = bind();
  app.sync.user = { userId: 'b' };
  app.session();
  expect(app.runners).toHaveLength(2);
  expect(app.runners[0].stop).toHaveBeenCalled();
  app.refreshHomeUpdates.mockClear();
  app.runners[0].announce([{}]);
  await vi.advanceTimersByTimeAsync(2000);
  expect(app.refreshHomeUpdates).not.toHaveBeenCalled();
});

it('جديد الأعضاء قبل نسخ تاريخ الخادم: الهجرة لا تزاحمه على جسر الجهاز', async () => {
  let arrived;
  const app = bind({ pull: () => new Promise((resolve) => { arrived = resolve; }) });
  await vi.advanceTimersByTimeAsync(500);
  expect(app.migrations).toHaveLength(0);
  arrived();
  await vi.advanceTimersByTimeAsync(0);
  expect(app.migrations).toHaveLength(1);
});

it('ما تجلبه مرآة الأنمي والسينما والهجرة يحدّث الشاشة أيضًا', async () => {
  const app = bind();
  await app.mirror('anime');
  await vi.advanceTimersByTimeAsync(200);
  expect(app.refreshHomeUpdates).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(6000);
  app.migrations[0].onEvents([{}]);
  await vi.advanceTimersByTimeAsync(200);
  expect(app.refreshHomeUpdates).toHaveBeenCalledTimes(2);
});

it('قسم «آخر التحديثات» في الرئيسية يعرض الجديد بلا ضغطة، ولا يتبدل لمن لمسه قبل قليل', () => {
  const code = slice(read('./shell/home.js'), '  const homeSnapshots = new Map();', '  async function globalPopular');
  const { homeSnapshot, feedTouchedAt } = new Function('createFeedSnapshot', 'canonicalRefOf', `${code}; return { homeSnapshot, feedTouchedAt };`)(createFeedSnapshot, (x) => x);
  const old = [{ id: 'old-1' }, { id: 'old-2' }], fresh = [{ id: 'new-1' }, ...old];
  expect(homeSnapshot('recent', old).map((x) => x.id)).toEqual(['old-1', 'old-2']);
  expect(homeSnapshot('recent', fresh).map((x) => x.id)).toEqual(['new-1', 'old-1', 'old-2']);
  feedTouchedAt.set('recent', Date.now());
  expect(homeSnapshot('recent', [{ id: 'new-2' }, ...fresh]).map((x) => x.id)).toEqual(['new-1', 'old-1', 'old-2']);
  vi.setSystemTime(Date.now() + 11 * 60_000);
  expect(homeSnapshot('recent', [{ id: 'new-2' }, ...fresh])[0].id).toBe('new-2');
  // بقية الأقسام على حالها: الجديد خلف الزر
  homeSnapshot('trending', old);
  expect(homeSnapshot('trending', fresh).map((x) => x.id)).toEqual(['old-1', 'old-2']);
});
