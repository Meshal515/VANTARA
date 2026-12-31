import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createUnifiedView } from './unified-view.js';
import { createAnimeToday } from './anime-today.js';
import { createCinemaHero } from './cinema/hero.js';

// بنرات الرئيسيات تمشي مع الإصبع (المالك، 22 ديسمبر 2026: شكل البطاقات من الخارج وحركة البنرات)
let document;
let clock;
beforeEach(() => {
  vi.useFakeTimers();
  ({ document } = parseHTML('<html><body><div class="v35"><div id="allHome"></div></div></body></html>'));
  vi.stubGlobal('document', document);
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
  vi.stubGlobal('requestAnimationFrame', (fn) => setTimeout(fn, 0));
  vi.stubGlobal('cancelAnimationFrame', clearTimeout);
  vi.stubGlobal('Image', function () {
    const node = document.createElement('img');
    node.decode = () => Promise.resolve();
    queueMicrotask(() => node.onload?.());
    return node;
  });
  clock = 1000;
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const el = (tag, cls, value) => { const n = document.createElement(tag); if (cls) n.className = cls; if (value != null) n.textContent = value; return n; };
const point = async (node, type, x, wait) => {
  const e = document.createEvent('Event');
  e.initEvent(type, true, true);
  Object.defineProperties(e, { clientX: { value: x }, timeStamp: { value: (clock += wait) } });
  node.dispatchEvent(e);
  await vi.advanceTimersByTimeAsync(1);
};
/** سحبة بطيئة (ليست نفضة) من 200 إلى الموضع، بلا رفع. */
const hold = async (node, to) => {
  await point(node, 'pointerdown', 200, 0);
  await point(node, 'pointermove', (200 + to) / 2, 400);
  await point(node, 'pointermove', to, 400);
};

const unified = () => {
  const work = (id) => ({ id, title: `W${id}`, poster: `${id}.jpg`, score: 8, genres: [] });
  const opened = vi.fn();
  const view = createUnifiedView({ el, glyph: () => '', reducedMotion: () => true,
    data: { continue: () => [], animeHome: () => ({ trending: [work(1), work(2), work(3)], week: [] }), cinema: () => ({ movie: [], series: [] }), mangaPopular: () => [], mangaRecent: () => [], mangaUpdates: () => [], seriesUpdates: () => [], movieUpdates: () => [] },
    open: { browse() {}, anime: opened, manga() {}, cinema() {} } });
  const root = document.getElementById('allHome');
  view.mount(root);
  return { view, opened, reel: root.querySelector('.uv-reel'), cards: () => [...root.querySelectorAll('.uv-rc')] };
};

it('الموحدة: الغلاف يتبع الإصبع والذي يليه يطل من اليسار قبل الإفلات، ثم يصير هو المختار', async () => {
  const { view, reel, cards } = unified();
  await hold(reel, 300);
  const x = (n) => Number(/translate3d\((-?[\d.]+)px/.exec(n.style.transform)[1]);
  expect(x(cards()[0])).toBeGreaterThan(20);
  expect(cards()[1].style.visibility).toBe('visible');
  expect(x(cards()[1])).toBeLessThan(0);
  // كلام واحد يُقرأ في كل لحظة (كان الاثنان فوق بعض في منتصف الطريق: المالك، 31 ديسمبر 2026)، وأزرارهما في مكانها
  const [a, b] = [...document.querySelectorAll('.uv-hi')];
  expect(Math.min(Number(a.children[1].style.opacity), Number(b.children[1].style.opacity))).toBe(0);
  expect([x(a.children[2]), x(b.children[2])]).toEqual([0, 0]);
  await point(reel, 'pointerup', 300, 400);
  expect(cards().map((c) => c.classList.contains('on'))).toEqual([false, true, false]);
  // لا أثر باقٍ على العناصر: الشكل بعد الحركة هو شكل CSS وحده
  expect(cards().map((c) => c.style.transform || '')).toEqual(['', '', '']);
  view.destroy();
});

// ابتلاع ضغطة الماوس بعد السحب يعتمد على مرحلة capture، وlinkedom لا ينفّذها: يُثبت في Chromium لا هنا
it('الموحدة: سحبة قصيرة بطيئة ترجع مكانها، والضغطة تفتح العمل', async () => {
  const { view, opened, reel, cards } = unified();
  await hold(reel, 225);
  await point(cards()[0], 'pointerup', 225, 400);
  expect(cards()[0].classList.contains('on')).toBe(true);
  expect(cards()[1].style.visibility || '').toBe('');
  await vi.advanceTimersByTimeAsync(60);
  await point(cards()[0], 'pointerdown', 200, 10);
  await point(cards()[0], 'pointerup', 201, 60);
  await point(cards()[0], 'click', 201, 1);
  expect(opened).toHaveBeenCalledTimes(1);
  view.destroy();
});

// كشفتها رحلة المحاكي (23 ديسمبر): السحبة البطيئة قلبها المؤقّت تحت الإصبع، فقفزت عملين
it('الموحدة: التقليب التلقائي يقف والإصبع على البنر، والمهلة تبدأ من جديد بعد الرفع', async () => {
  const { view, reel, cards } = unified();
  const on = () => cards().findIndex((c) => c.classList.contains('on'));
  await vi.advanceTimersByTimeAsync(6900);
  await point(reel, 'pointerdown', 200, 0);
  await point(reel, 'pointermove', 250, 400);
  await vi.advanceTimersByTimeAsync(9000);
  expect(on()).toBe(0);
  await point(reel, 'pointermove', 300, 400);
  await point(reel, 'pointerup', 300, 400);
  expect(on()).toBe(1);
  await vi.advanceTimersByTimeAsync(6500);
  expect(on()).toBe(1);
  await vi.advanceTimersByTimeAsync(600);
  expect(on()).toBe(2);
  view.destroy();
});

// كشفتها رحلة المحاكي (23 ديسمبر): سحبة بلا أي حدث حركة عُدّت ضغطة ففتحت العمل
it('جهاز متعثّر يسلّم النزول والرفع فقط: المسافة تكفي ليقلب', async () => {
  const { view, cards } = unified();
  await point(cards()[0], 'pointerdown', 200, 0);
  await point(cards()[0], 'pointerup', 320, 350);
  expect(cards().map((c) => c.classList.contains('on'))).toEqual([false, true, false]);
  view.destroy();
});

it('الضغطة التي تصل متأخرة بعد السحب (خيط مشغول) لا تفتح العمل، واللمسة التالية تُقبل', async () => {
  const { drag } = await import('./motion-system.js');
  const stage = el('div'); document.body.append(stage);
  drag(stage, { end() {} });
  // وقت الضغطة هو وقت اللمسة نفسها (كما يكتبه المتصفح)، لا وقت وصولها إلى الخيط
  const click = (after) => { const e = document.createEvent('Event'); e.initEvent('click', true, true); Object.defineProperty(e, 'timeStamp', { value: clock + after }); stage.dispatchEvent(e); return e.defaultPrevented; };
  await point(stage, 'pointerdown', 200, 0);
  await point(stage, 'pointerup', 320, 350);
  await vi.advanceTimersByTimeAsync(900); // خيط مشغول ثانية: كان المؤقت (300ms) قد صفّرها فتقلب السحبة وتفتح العمل معًا
  expect(click(2)).toBe(true);
  await point(stage, 'pointerdown', 200, 900);
  await point(stage, 'pointerup', 201, 30);
  expect(click(1)).toBe(false);
  // سحبة بلا ضغطة بعدها، ثم زر من لوحة المفاتيح: يعمل
  await point(stage, 'pointerdown', 200, 500);
  await point(stage, 'pointerup', 320, 300);
  expect(click(700)).toBe(false);
});

it('الأنمي: سحب البنر يمينًا يختار التالي في تشكيلة اليوم، وصورته تدخل من جهته', async () => {
  const now = 1_700_000_000_000;
  const show = (id, h) => ({ id, title: `A${id}`, airingAt: now + h * 3600_000, episode: 1, poster: `${id}.jpg`, banner: `${id}w.jpg`, genres: [] });
  const today = createAnimeToday({ el, image: (src) => Object.assign(el('img'), { src }), glyph: () => '', unitLabel: () => 'الحلقة 1', isMovie: () => false, openAnime() {}, loadAnimeArt: async () => null, episodeStill: () => ({}), clock12: () => '1:00', meccaDay: () => 'd', dayLabel: () => '', minutesLeft: () => 0, moreButton: () => el('button'), openContinueMenu() {}, genreAr: (g) => g, centerInStrip() {} });
  const hero = today.todayHero([show(1, 1), show(2, 2), show(3, 3)], now);
  document.body.append(hero);
  await vi.advanceTimersByTimeAsync(50);
  const covers = [...hero.querySelectorAll('.ah-cover')];
  const at = covers.findIndex((c) => c.classList.contains('sel'));
  const step = at + 1 < covers.length ? 1 : -1;
  const stage = hero.querySelector('.ah-stage');
  Object.defineProperty(stage, 'clientWidth', { value: 390 });
  const x = (n) => Number(/translate3d\((-?[\d.]+)px/.exec(n.style.transform)?.[1] ?? 0);
  const body = () => [...hero.querySelectorAll('.ah-body')].find((n) => !n.inert);
  const before = body();
  await hold(stage, 200 + step * 90);
  // العملان موجودان معًا: القديم يمشي مع الإصبع، والجديد يدخل من الجهة الأخرى، وصورته تظهر فوق صورته
  const next = [...hero.querySelectorAll('.ah-body')].find((n) => n !== before && n.firstElementChild.style.opacity !== '');
  expect(Math.sign(x(before.firstElementChild))).toBe(step);
  expect(Math.sign(x(next.firstElementChild))).toBe(-step);
  expect(Math.min(Number(before.firstElementChild.style.opacity), Number(next.firstElementChild.style.opacity))).toBe(0);
  await point(stage, 'pointerup', 200 + step * 90, 400);
  await vi.advanceTimersByTimeAsync(50);
  expect(covers.findIndex((c) => c.classList.contains('sel'))).toBe(at + step);
  expect(body()).toBe(next);
  // لا أثر باقٍ، وصورة واحدة تُرى
  expect(hero.querySelector('.ah-body').style.transform || '').toBe('');
  expect(hero.querySelectorAll('.ah-art-layer:not(.flow-off)')).toHaveLength(1);
});

it('السينما: نفضة قصيرة سريعة تقلب، والضغطة وحدها تفتح العمل', async () => {
  const openWork = vi.fn();
  const state = {};
  const hero = createCinemaHero({
    HERO_FULL_BLEED: true, HERO_SECONDS: 8, deps: { currentPage: () => 'home' }, el, facts: () => el('div'), titleMark: () => el('div'), openWork, state,
    image: (src, cls) => { const n = el('img', cls); Object.defineProperty(n, 'complete', { value: true }); Object.defineProperty(n, 'naturalWidth', { value: 9 }); return n; },
    inList: () => false, opener: (n) => n, q: () => ({ hidden: false, classList: { contains: () => false } }), toast() {}, toggleList: () => false, button: (cls) => el('button', cls), genreAr: (g) => g,
  });
  const box = hero.billboard([{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
  document.body.append(box);
  const stage = box.querySelector('.cn-bill-stage');
  await point(stage, 'pointerdown', 200, 0);
  await point(stage, 'pointermove', 212, 12);
  await point(stage, 'pointermove', 226, 12);
  await point(stage, 'pointerup', 226, 8);
  expect(state.hero.index).toBe(1);
  expect(openWork).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(60);
  await point(stage, 'pointerdown', 200, 10);
  await point(stage, 'pointerup', 200, 40);
  await point(stage, 'click', 200, 1);
  expect(openWork).toHaveBeenCalledTimes(1);
});

const css = (name) => readFileSync(new URL(`./${name}.css`, import.meta.url), 'utf8');
const rule = (source, selector) => { const at = source.indexOf(`\n${selector} {`); expect(at, selector).toBeGreaterThanOrEqual(0); return source.slice(at, source.indexOf('}', at)); };

// قيست على الجوال (Debug 0.0.3841) قبل الإصلاح: الاسم اللاتيني يسار صفّه، وتقييمات الصف الواحد بارتفاعات مختلفة
it('بطاقات الرئيسية: الاسم اللاتيني يمين، والسنة والتقييم على خط واحد، واسم «الأفضل هذا الموسم» كامل', () => {
  expect(css('manga')).not.toMatch(/#mangaHome \.work-title \{[^}]*text-align: start/);
  expect(rule(css('anime'), '.v35 .ah-row-tx > b')).toContain('text-align: right');
  for (const [file, card, meta] of [['anime', '.v35 .an-card', '.v35 .an-card-meta'], ['cinema', '.v35 .cn-poster', '.v35 .cn-poster-meta']]) {
    expect(rule(css(file), card)).toContain('grid-template-rows: auto auto 1fr');
    expect(rule(css(file), meta)).toContain('align-self: end');
  }
  expect(css('manga')).toContain(".work-meta:empty::before { content: '\\a0'; }");
  expect(rule(css('anime'), '.v35 .an-card--ranked .an-card-title')).not.toContain('nowrap');
});

it('الأنمي: بنر من الصف الذي اختاره المستخدم يعرض أعماله وسببه، ولا يقول عن عمل إنه نزل اليوم', async () => {
  const now = 1_700_000_000_000;
  const work = (id) => ({ id, title: `T${id}`, year: 2024, score: 8.7, poster: `${id}.jpg`, banner: `${id}w.jpg`, genres: [], airingAt: now - 3600_000, episode: 4 });
  const today = createAnimeToday({ el, image: (src) => Object.assign(el('img'), { src }), glyph: () => '', unitLabel: () => 'الحلقة 4', isMovie: () => false, openAnime() {}, loadAnimeArt: async () => null, episodeStill: () => ({}), clock12: () => '1:00', meccaDay: () => 'd', dayLabel: () => '', minutesLeft: () => 0, moreButton: () => el('button'), openContinueMenu() {}, genreAr: (g) => g, centerInStrip() {} });
  const week = [{ ...work(9), title: 'حلقة اليوم' }];
  const hero = today.todayHero(week, now, { chosen: [work(1), work(2)], why: 'من الأعلى تقييمًا' });
  document.body.append(hero);
  await vi.advanceTimersByTimeAsync(7000);
  expect([...hero.querySelectorAll('.ah-cover')].map((c) => c.getAttribute('aria-label'))).toEqual(['T1 — 2024 — ★ 8.7', 'T2 — 2024 — ★ 8.7']);
  expect(hero.querySelector('.ah-body').textContent).toContain('من الأعلى تقييمًا');
  expect(hero.textContent).not.toMatch(/نزلت|حلقة اليوم/);
  // لم يصل الصف بعد: بنر اليوم كما صُمّم
  expect(today.todayHero(week, now, { chosen: [] }).textContent).toContain('نزلت');
});

// بلاغ المالك (31 ديسمبر 2026): «في البنر يجي كلام، ويوم أدخل العمل يبدي الشعار… هذا يوم غيرت البنر الجديد من القديم».
// البنر كان يحفظ أول نتيجة للعمل نهائيًا: شعار تأخر عن مهلته يبقى اسمًا طوال الجلسة
it('شعار وصل متأخرًا يحل محل الاسم في مكانه، في العمل الظاهر وفي جاره الذي جُهّز قبل أن تقلب إليه', async () => {
  const { forgetLogoSession } = await import('../lib/work-logos.js');
  forgetLogoSession();
  const now = 1_700_000_000_000, LOGO = (id) => `https://images.metahub.space/logo/medium/tt${id}/img`;
  const show = (id, h) => ({ id, title: `A${id}`, airingAt: now + h * 3600_000, episode: 1, poster: `${id}.jpg`, banner: `${id}w.jpg`, genres: [] });
  const slow = (id) => new Promise((ok) => setTimeout(() => ok({ episodes: {}, imdb: `tt${id}`, logo: LOGO(id) }), 9000));
  const today = createAnimeToday({ el, image: (src) => Object.assign(el('img'), { src }), glyph: () => '', unitLabel: () => 'الحلقة 1', isMovie: () => false, openAnime() {}, loadAnimeArt: slow, episodeStill: () => ({}), clock12: () => '', meccaDay: () => 1, genreAr: (g) => g, centerInStrip() {} });
  const hero = today.todayHero([show(1, 1), show(2, 2), show(3, 3)], now);
  document.body.append(hero);
  const mark = () => [...hero.querySelectorAll('.ah-body')].find((n) => !n.inert && n.querySelector('.ah-mark :is(h2, img)'))?.querySelector('.ah-mark');
  await vi.advanceTimersByTimeAsync(7500);
  expect(mark().querySelector('h2')?.textContent).toMatch(/^A\d$/); // لم يصل بعد: الاسم
  const covers = [...hero.querySelectorAll('.ah-cover')], at = covers.findIndex((c) => c.classList.contains('sel'));
  covers[at + 1 < covers.length ? at + 1 : at - 1].click();
  await vi.advanceTimersByTimeAsync(20_000);
  const name = covers.find((c) => c.classList.contains('sel'))._m;
  expect(mark().querySelector('img')?.getAttribute('src')).toBe(LOGO(name.id));
  expect(mark().querySelector('h2')).toBeNull();
});

it('الموحدة: شعار الأنمي يصل بعد رسم البنر فيظهر بلا إعادة رسم الصفحة، وانقطاع أول محاولة لا يلغيه', async () => {
  const { forgetLogoSession } = await import('../lib/work-logos.js');
  forgetLogoSession();
  let asked = 0;
  const work = { id: 7, title: 'W7', poster: '7.jpg', score: 8, genres: [] };
  const view = createUnifiedView({ el, glyph: () => '', reducedMotion: () => true,
    data: { continue: () => [], animeHome: () => ({ trending: [work], week: [] }), cinema: () => ({ movie: [], series: [] }), mangaPopular: () => [], mangaRecent: () => [], mangaUpdates: () => [], seriesUpdates: () => [], movieUpdates: () => [], animeUpdates: () => [], timeline() {},
      askAnimeLogo: async () => { asked += 1; if (asked === 1) return undefined; return 'https://images.metahub.space/logo/medium/tt7/img'; } },
    open: { browse() {}, anime() {}, manga() {}, cinema() {} } });
  const root = document.getElementById('allHome');
  view.mount(root);
  const box = root.querySelector('.uv-hi.on');
  expect(box.querySelector('.uv-htitle').textContent).toBe('W7');
  await vi.advanceTimersByTimeAsync(6000);
  expect(root.querySelector('.uv-hi.on')).toBe(box);
  expect(box.querySelector('.uv-hlogo')?.getAttribute('src')).toContain('/tt7/');
  expect(box.querySelector('.uv-htitle')).toBeNull();
  view.destroy();
});
