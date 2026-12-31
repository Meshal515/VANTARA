// «التحميلات» كما يراها المستخدم، على المدير الحقيقي ومخزن في الذاكرة: تبويبان لا يختلطان، وبطاقة واحدة لكل عمل تبقى بعقدتها
// من أول الدفعة إلى آخرها، وجملة واحدة عن حالها، ولا حذف بلا تأكيد.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { createDownloadManager } from '../../lib/downloads/manager.js';
import { memoryStore } from '../../lib/downloads/store.js';
import { DownloadError } from '../../lib/downloads/model.js';
import { arrange, failure, mixedCount, nextOf, spaceFacts, tell, unitsText } from './words.js';
import { createDownloadsHost } from './host.js';

const env = vi.hoisted(() => ({ ctx: null }));
vi.mock('../../lib/downloads/index.js', () => ({ downloads: async () => env.ctx, nativeDownloads: () => null }));
const MB = 1024 ** 2;
const item = (o) => ({ id: `${o.work}|${o.n ?? 'm'}`, kind: 'manga', section: 'manga', state: 'queued', order: o.n ?? 0, createdAt: 1000, bytes: 0, total: null, pages: 0, pagesTotal: null, ...o, work: { ref: `ext:${o.work}`, title: o.work }, unit: { key: String(o.n), number: o.n ?? null, season: o.season ?? null } });

describe('كلام التحميلات', () => {
  it('أرقام عمل واحد بأقصر كلام صادق', () => {
    const ch = (...n) => n.map((k) => item({ work: 'a', n: k }));
    expect(unitsText(ch(21))).toBe('الفصل 21');
    expect(unitsText(ch(4, 5))).toBe('الفصلان 4، 5');
    expect(unitsText(ch(13, 4, 5, 6, 7, 8, 9, 10, 11, 12))).toBe('الفصول 4 إلى 13');
    expect(unitsText(ch(1, 3, 7, 9))).toBe('4 فصول');
    expect(unitsText([item({ work: 'b', kind: 'movie', section: 'cinema' })])).toBe('فيلم');
    expect(unitsText([2, 3, 4].map((n) => item({ work: 'b', kind: 'episode', section: 'cinema', n, season: 1 })))).toBe('الموسم 1 · الحلقات 2 إلى 4');
  });
  it('المختلط يُعدّ كل نوع بكلمته', () => {
    expect(mixedCount([...[1, 2, 3].map((n) => item({ work: 'a', kind: 'episode', n })), item({ work: 'b', kind: 'movie' }), item({ work: 'c', kind: 'movie' }), ...Array.from({ length: 14 }, (_, n) => item({ work: 'd', n }))])).toBe('3 حلقات وفيلمان و14 فصلًا');
  });
  it('ما يعمل أولًا، ثم المنتظر، ثم المتوقف، ثم ما فشل. وعشرة فصول بطاقة واحدة', () => {
    const list = [item({ work: 'bad', n: 1, state: 'failed', error: { code: 'SOURCE', message: 'HTTP 404' } }), item({ work: 'held', n: 1, state: 'paused' }), item({ work: 'next', n: 1 }), ...Array.from({ length: 10 }, (_, k) => item({ work: 'now', n: k + 1, state: k ? 'queued' : 'downloading', pages: k ? 0 : 5, pagesTotal: k ? null : 10 }))];
    const cards = arrange(list);
    expect(cards.map((c) => [c.work.title, c.state, c.items.length])).toEqual([['now', 'now', 10], ['next', 'wait', 1], ['held', 'paused', 1], ['bad', 'failed', 1]]);
    expect(tell(cards[0]).percent).toBe(5);
  });
  it('نسبة الدفعة لا ترجع إلى الوراء حين ينتهي فصل ويبدأ الذي بعده', () => {
    const at = (a, b) => tell(arrange([item({ work: 'w', n: 1, ...a }), item({ work: 'w', n: 2, ...b })])[0]);
    const seen = [at({ state: 'downloading', pages: 9, pagesTotal: 10 }, {}), at({ state: 'verifying', pages: 10, pagesTotal: 10 }, {}), at({ state: 'ready' }, { state: 'resolving' }), at({ state: 'ready' }, { state: 'downloading', pages: 1, pagesTotal: 10 })].map((t) => t.percent);
    expect(seen).toEqual([45, 50, 50, 55]);
  });
  it('جملة واحدة: لا 100% قبل أن يصير على الجهاز، ولا «يتأكد» مع «اكتمل»', () => {
    const last = tell(arrange([item({ work: 'w', n: 1, state: 'verifying', pages: 20, pagesTotal: 20 })])[0]);
    expect([last.percent, last.text]).toEqual([99, 'يتأكد من الملف']);
    const batch = tell(arrange([item({ work: 'w', n: 1, state: 'ready' }), item({ work: 'w', n: 2, state: 'verifying', pages: 20, pagesTotal: 20 })])[0]);
    expect([batch.percent, batch.text]).toEqual([99, 'اكتمل 1 من 2']);
  });
  it('الفيديو يقول متى ينتهي كله، لا الحلقة التي تعمل وحدها', () => {
    const ep = (n, o) => item({ work: 'a', kind: 'episode', section: 'anime', n, total: 100 * MB, ...o });
    expect(tell(arrange([ep(1, { state: 'downloading', bytes: 50 * MB, speed: 5 * MB, stable: true }), ep(2, { total: null })])[0]).eta).toBe(30);
  });
  it('كل سبب معه ما يحله: إعادة المحاولة لا توسّع القرص ولا تعيد ملفًا حُذف', () => {
    const fix = (o) => failure({ state: 'failed', ...o }).fix.label;
    expect(fix({ error: { code: 'NETWORK' } })).toBe('أعد المحاولة');
    expect(fix({ state: 'no_space' })).toBe('حرّر مساحة');
    expect(fix({ error: { code: 'VERIFICATION' } })).toBe('افتح الإضافات');
    expect(fix({ error: { code: 'SOURCE', message: 'HTTP 404' } })).toBe('اختر مصدرًا آخر');
    expect(failure({ state: 'failed', error: { code: 'SOURCE', message: 'HTTP 404' } }).why).toBe('لم يعد موجودًا عند المصدر');
  });
  it('المساحة ضيقة حين تقل عن 2 GB، أو حين يحتاج الباقي أكثر من المتاح', () => {
    const big = [item({ work: 'a', n: 1, kind: 'movie', state: 'downloading', bytes: 0, total: 9000 * MB })];
    expect(spaceFacts(big, 5000 * MB).low).toBe(true);
    expect(spaceFacts(big, 20000 * MB).low).toBe(false);
    expect(spaceFacts([], 900 * MB).low).toBe(true);
    expect(spaceFacts([], null).low).toBe(false);
  });
  it('السينما تعرف ما شوهد وأين وقف كالأنمي: كانت خارج «احذف ما شاهدته» كلها', () => {
    const cinema = { tt1: { episodes: { '1:1': { done: true, position: 9 }, '1:2': { done: false, position: 60_000 } } }, tt2: { episodes: { '0:1': { done: false, position: 5000 } } } };
    const host = createDownloadsHost({ anime: () => ({ watchOf: () => null }), cinema: () => ({ watchOf: (id) => cinema[id] ?? null }), chapterRead: () => false, episodeSeen: () => false, shelves: () => ({}), openWork() {} });
    const ep = (n) => ({ kind: 'episode', section: 'cinema', work: { ref: 'cinema:tt1' }, unit: { number: n, season: 1 }, order: n });
    expect([host.consumed(ep(1)), host.consumed(ep(2)), host.resumeAt(ep(1)), host.resumeAt(ep(2))]).toEqual([true, false, 0, 60_000]);
    expect(host.resumeAt({ kind: 'movie', section: 'cinema', work: { ref: 'cinema:tt2' }, unit: {} })).toBe(5000);
    const next = nextOf([ep(3), ep(1), ep(2)], host.consumed, host.resumeAt);
    expect([next.item.unit.number, next.begun]).toEqual([2, true]); // وقف في وسطها: «تابع الحلقة 2»
    expect(nextOf([ep(1)], host.consumed, host.resumeAt)).toMatchObject({ begun: false });
  });
});

// ───── الصفحة على المدير الحقيقي ─────
let doc, manager, store, runs, sheet, ui, frames, toast, removed;
const flush = async () => { for (let i = 0; i < 6; i += 1) await new Promise((r) => { setTimeout(r, 0); }); for (const f of frames.splice(0)) f(); await Promise.resolve(); };
const $ = (sel) => doc.querySelector(sel);
const $$ = (sel) => [...doc.querySelectorAll(sel)];
const shown = (n) => { for (let p = n; p; p = p.parentElement) if (p.hasAttribute?.('hidden')) return false; return true; };
const spec = (section, title, number, extra = {}) => ({ section, kind: section === 'manga' ? 'manga' : extra.kind ?? 'episode', work: { ref: `${section === 'manga' ? 'ext' : section}:${title}`, title, cover: null }, unit: { key: extra.kind === 'movie' ? 'movie' : String(number), number, season: extra.season ?? null } });
beforeEach(async () => {
  const { window, document } = parseHTML('<html><body><section class="page" id="downloads"><div class="page-top"><div class="page-top-left"></div></div><div class="page-body" id="downloadsBody"></div></section></body></html>');
  doc = document; frames = []; runs = new Map(); removed = []; toast = vi.fn();
  vi.stubGlobal('document', document); vi.stubGlobal('window', window);
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('matchMedia', () => ({ matches: true })); // تقليل الحركة: ما يُرى في النهاية هو المقيس
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('requestAnimationFrame', (f) => frames.push(f)); vi.stubGlobal('cancelAnimationFrame', () => {});
  store = memoryStore();
  const driver = { run: (i, ctl) => new Promise((ok, no) => { runs.set(`${i.work.title} ${i.unit.number}`, { ctl, ok, no }); ctl.signal.addEventListener('abort', () => ok(null)); }), remove: async (i) => { removed.push(i.id); } };
  manager = createDownloadManager({ store, drivers: { manga: driver, video: driver }, settings: { parallel: 2 } });
  await manager.ready;
  env.ctx = { manager, store, caps: { manga: true, video: true } };
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const closeSheet = () => { sheet?.off?.(); sheet = null; };
  const { createDownloadsUI } = await import('../downloads.js');
  ui = createDownloadsUI({ root: document.body, q: (id) => document.getElementById(id), el, toast, showPage() {}, currentPage: () => 'downloads', closeSheet,
    openSheet: (build) => { closeSheet(); const body = el('div', 'sheet'); document.body.append(body); sheet = { body, off: null }; sheet.off = build(body) ?? null; }, openAddons: vi.fn(), openOnline: vi.fn() });
});
afterEach(() => { ui.destroy(); manager.destroy(); vi.unstubAllGlobals(); });
const card = (title) => $$('.dl-row').find((n) => n.querySelector('.dl-title').textContent === title);
const tap = (n) => n.dispatchEvent(new doc.defaultView.Event('click', { bubbles: true, cancelable: true }));
const finish = async (name) => { runs.get(name).ok({ storage: { bytes: 5 * MB } }); await flush(); };

describe('الصفحة', () => {
  it('«جاري التحميل» و«على الجهاز» تبويبان: لا يظهر شيء من هذا في ذاك، ويفتح على ما فيه شيء', async () => {
    await manager.enqueue([spec('manga', 'A', 1), spec('manga', 'B', 1), spec('manga', 'C', 1)]);
    await flush(); await finish('A 1');
    await ui.open(); await flush();
    expect($$('.library-tab').map((t) => t.textContent)).toEqual(['جاري التحميل2', 'على الجهاز1']);
    expect($('.library-tab.active').textContent).toMatch(/جاري التحميل/);
    expect($$('.dl-row').filter(shown).length).toBe(2);
    expect($$('.dl-card').filter(shown).length).toBe(0);
    tap($$('.library-tab')[1]); await flush();
    expect($$('.dl-row').filter(shown).length).toBe(0);
    expect($$('.dl-card').filter(shown).map((n) => n.querySelector('.work-title').textContent)).toEqual(['A']);
    await manager.cancelMany(manager.list().filter((i) => i.state !== 'ready').map((i) => i.id));
    ui.leave(); await ui.open(); await flush();
    expect($('.library-tab.active').textContent).toMatch(/على الجهاز/);
  });

  it('الأنمي والمانجا والسينما بالبطاقة نفسها حرفيًا', async () => {
    await manager.enqueue([spec('anime', 'Anime', 3), spec('manga', 'Manga', 21), spec('cinema', 'Film', null, { kind: 'movie' })]);
    await ui.open(); await flush();
    const shape = (n) => [...n.querySelectorAll('*')].map((x) => `${x.localName}.${String(x.className).replace(/ ?is-\S+/g, '')}`).filter((x) => !/svg|path|^b\.dl-initial/.test(x)).join(' ');
    const [a, b, c] = ['Anime', 'Manga', 'Film'].map((t) => shape(card(t)));
    expect(b).toBe(a); expect(c).toBe(a);
    expect(card('Film').querySelector('.dl-unit').textContent).toBe('فيلم');
  });

  it('فصل ينتهي ويبدأ الذي بعده: البطاقة نفسها، ولا عقدة تدخل أو تخرج، والنسبة تزيد', async () => {
    await manager.enqueue([1, 2, 3, 4].map((n) => spec('manga', 'Vagabond', n)));
    await ui.open(); await flush();
    const before = card('Vagabond'), kids = [...before.querySelectorAll('*')].filter((n) => !n.closest('svg')), pct = [];
    const page = (n, k) => runs.get(`Vagabond ${n}`).ctl.progress({ pages: k, pagesTotal: 10, bytes: k * MB });
    for (const n of [1, 2]) runs.get(`Vagabond ${n}`).ctl.update({ pagesTotal: 10 });
    for (let k = 1; k <= 10; k += 3) { page(1, k); await flush(); pct.push(parseInt(before.querySelector('.dl-pct').textContent, 10)); }
    await finish('Vagabond 1'); page(3, 1); await flush();
    pct.push(parseInt(before.querySelector('.dl-pct').textContent, 10));
    expect(card('Vagabond')).toBe(before);
    expect([...before.querySelectorAll('*')].filter((n) => !n.closest('svg'))).toEqual(kids);
    expect(pct).toEqual([...pct].sort((a, b) => a - b));
    expect(before.querySelector('.dl-state').textContent).toBe('اكتمل 1 من 4');
  });

  it('إيقاف البطاقة يوقف دفعتها كلها، وتبقى في مكانها ويصير زرها «استأنف»', async () => {
    await manager.enqueue([spec('manga', 'First', 1), spec('manga', 'First', 2), spec('manga', 'Second', 1)]);
    await ui.open(); await flush();
    tap(card('First').querySelector('.dl-ctl')); await flush(); await flush();
    expect(manager.list().filter((i) => i.work.title === 'First').map((i) => i.state)).toEqual(['paused', 'paused']);
    expect($$('.dl-title').map((n) => n.textContent)).toEqual(['First', 'Second']);
    expect(card('First').querySelector('.dl-ctl').textContent).toBe('استأنف');
    tap(card('First').querySelector('.dl-ctl')); await flush();
    expect(manager.list().some((i) => i.work.title === 'First' && i.state === 'paused')).toBe(false);
  });

  it('ما فشل يقول سببه وزره يحله', async () => {
    await manager.enqueue([spec('cinema', 'Show', 4, { season: 1 }), spec('manga', 'Locked', 5)]);
    await ui.open(); await flush();
    runs.get('Show 4').no(new DownloadError('NO_SPACE', '')); runs.get('Locked 5').no(new DownloadError('VERIFICATION', 'cf')); await flush(); await flush();
    const say = (t) => [card(t).dataset.state, card(t).querySelector('.dl-state').textContent, card(t).querySelector('.dl-ctl').textContent];
    expect(say('Show')).toEqual(['failed', 'المساحة على الجهاز لا تكفي', 'حرّر مساحة']);
    expect(say('Locked')).toEqual(['failed', 'الموقع يطلب تحققًا', 'افتح الإضافات']);
  });

  it('الحذف والإلغاء يطلبان تأكيدًا، ومن ⋮ نفسها في كل قسم', async () => {
    await manager.enqueue([spec('anime', 'Kept', 1), spec('manga', 'Going', 1)]);
    await flush(); await finish('Kept 1');
    await ui.open('device'); await flush();
    tap($('.dl-card .cw-more')); await flush();
    tap(sheet.body.querySelector('.dl-unit-row .icon-btn')); await flush();
    expect(manager.list().some((i) => i.work.title === 'Kept')).toBe(true);
    expect(sheet.body.textContent).toMatch(/حلقة واحدة تُحذف من هذا الجهاز، ويتحرّر/);
    tap(sheet.body.querySelector('.btn-danger')); await flush(); await flush();
    expect(manager.list().some((i) => i.work.title === 'Kept')).toBe(false);
    tap($$('.library-tab')[0]); await flush();
    tap(card('Going').querySelector('.cw-more')); await flush();
    tap([...sheet.body.querySelectorAll('.sheet-item--danger')].at(-1)); await flush();
    expect(manager.list().length).toBe(1);
    tap(sheet.body.querySelector('.btn-danger')); await flush(); await flush();
    expect(manager.list().length).toBe(0);
  });

  it('عدد ما على الجهاز لكل عمل يُحسب مرة: 300 بطاقة لا تمر بالتحميلات 300 مرة، ويتبع ما يكتمل ويُحذف', async () => {
    await manager.enqueue([spec('manga', 'Z', 1), spec('manga', 'Z', 2)]); await flush();
    const list = vi.spyOn(manager, 'list');
    for (let i = 0; i < 300; i += 1) ui.count('ext:Z');
    expect(list.mock.calls.length).toBeLessThan(3);
    list.mockRestore();
    expect(ui.count('ext:Z')).toBe(0);
    await finish('Z 1'); expect(ui.count('ext:Z')).toBe(1);
    await manager.remove([manager.list().find((i) => i.state === 'ready').id]); expect(ui.count('ext:Z')).toBe(0);
  });

  it('مكتبة من مئات: يُبنى ما يُرى وحده', async () => {
    for (let i = 0; i < 120; i += 1) await store.putItem({ ...item({ work: `W${i}`, n: 1, state: 'ready' }), storage: { bytes: MB } });
    manager = createDownloadManager({ store, drivers: {}, settings: { parallel: 1 } }); await manager.ready;
    env.ctx = { ...env.ctx, manager };
    ui.destroy();
    const { createDownloadsUI } = await import('../downloads.js');
    ui = createDownloadsUI({ root: doc.body, q: (id) => doc.getElementById(id), el: (t, c, x) => { const n = doc.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; }, toast, showPage() {}, currentPage: () => 'downloads', openSheet() {}, closeSheet() {} });
    await ui.open(); await flush();
    expect($$('.library-tab')[1].textContent).toBe('على الجهاز120');
    expect($$('.dl-card').length).toBeLessThan(30);
  });
});
