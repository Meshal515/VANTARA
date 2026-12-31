// مقطع المالك من جواله (31 ديسمبر 2026): فتح عملًا من «كل الأعمال» والمصادر ما زالت ترد، فلم يرد السهم على عشرين ضغطة. كل مصدر يرد كان
// يدمج القائمة كلها من جديد ويسأل عن كل اسم «من يملكه؟»، على خيط الواجهة، والقائمة ليست على الشاشة.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { joinWorks, loadListingPage } = await import('./live-listing.js');
const { mergeWorkPages, toV35Work } = await import('./works.js');
const { awayFrom, pageBack } = await import('./arrival.js');
const store = await import('../lib/manga-alias-store.js');
const { canonicalIndex } = await import('../lib/catalog.js');

const work = (title, source, extra = {}) => toV35Work({ key: title.toLowerCase(), keys: [title.toLowerCase()], title, thumbnailUrl: null, aliases: [], editions: [{ sourceId: source, label: source, manga: { url: `/${source}/${title}`, title, ...extra } }] });

describe('a source that answers late costs what it brings, not the whole list again', () => {
  const shown = Array.from({ length: 300 }, (_, i) => work(`Work Number ${i} Shown`, 'ar.a'));
  it('cards already on screen stay the very same object unless they gained an edition; new ones join at the end', () => {
    const merge = vi.fn(mergeWorkPages);
    const next = joinWorks(shown, [...shown.filter((_, i) => i !== 7), work('Work Number 7 Shown', 'ar.b'), work('Brand New Work', 'ar.b')], merge);
    expect(next).toHaveLength(301);
    expect(next.at(-1).title.english ?? next.at(-1)._work.title).toBe('Brand New Work');
    expect(next.filter((w, i) => w === shown[i])).toHaveLength(299);
    expect(next[7]._work.editions.map((e) => e.sourceId).sort()).toEqual(['ar.a', 'ar.b']);
    // عمل واحد كسب نسخة: يُدمج وحده، لا الثلاثمئة
    expect(merge.mock.calls.map(([list]) => list.length)).toEqual([2]);
  });
  it('gives exactly the cards the full merge gives, whatever order the sources answer in', () => {
    const pages = [0, 1, 2, 3].map((s) => Array.from({ length: 30 }, (_, i) => work(i % 3 ? `Only At ${s} Number ${i}` : `Shared Work Number ${i}`, `ar.${s}`)));
    for (const order of [[0, 1, 2, 3], [3, 1, 0, 2]]) {
      let list = []; for (const s of order) list = joinWorks(list, pages[s], mergeWorkPages);
      const whole = mergeWorkPages(order.flatMap((s) => pages[s])), seen = (l) => l.map((w) => `${w.id} ${w._work.editions.map((e) => e.sourceId).sort()}`);
      expect(seen(list)).toEqual(seen(whole));
    }
  });
});

describe('a list the user has left rests until they are back', () => {
  let page, other;
  const pageOf = (active) => { const on = new Set(active ? ['page', 'active'] : ['page']); return { isConnected: true, classList: { contains: (c) => on.has(c), toggle: (c, yes) => (yes ? on.add(c) : on.delete(c)) } }; };
  beforeEach(() => { page = pageOf(true); other = pageOf(false); });
  const go = (to) => { for (const p of [page, other]) p.classList.toggle('active', p === to); pageBack(to); };

  it('in front of the user it works now; inside a work it waits, and coming back wakes it once', async () => {
    expect(awayFrom(page)).toBe(null);
    go(other);
    const woke = vi.fn(); void awayFrom(page).then(woke); void awayFrom(page).then(woke);
    await new Promise((r) => setTimeout(r, 30));
    expect(woke).not.toHaveBeenCalled();
    go(page);
    await vi.waitFor(() => expect(woke).toHaveBeenCalledTimes(2));
    expect(awayFrom(page)).toBe(null);
  });
  it('sources that answer while a work is open do no merging at all; all of it is there on return', async () => {
    const merge = vi.fn(mergeWorkPages), list = { items: [] }, painted = [];
    // المصادر كما يجمعها browseLive: ترد واحدًا بعد الآخر، ومن ينتظر يُسأل `resting`
    const live = async (_spec, onUpdate, { resting }) => {
      const all = [];
      for (let s = 0; s < 6; s += 1) { all.push(work(`From Source ${s} Alone`, `ar.${s}`)); if (s === 1) go(other); if (!resting()) onUpdate({ items: [...all] }); await new Promise((r) => setTimeout(r, 5)); }
      await resting(); return { items: all, okSources: 6, failedSources: 0, hasNextPage: false };
    };
    void loadListingPage(list, { kind: 'catalogue', page: 1 }, { live, merge, paint: () => painted.push(list.items.length), resting: () => awayFrom(page) });
    await new Promise((r) => setTimeout(r, 90));
    const during = merge.mock.calls.length;
    expect([during, painted]).toEqual([1, [1]]);
    go(page);
    await vi.waitFor(() => expect(list.items).toHaveLength(6));
  });
});

describe('what the device learns from a list is written once, and changes only what it is about', () => {
  let writes;
  beforeEach(() => { vi.useFakeTimers(); writes = []; const data = new Map(); vi.stubGlobal('localStorage', { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { writes.push(k); data.set(k, v); }, removeItem: (k) => data.delete(k), key: () => null, length: 0 }); store._reset(); writes = []; });
  afterEach(() => { store.flushLearned(); vi.unstubAllGlobals(); vi.useRealTimers(); });
  it('twenty cards matched together: one save of the names and one of the numbers, after things calm down', () => {
    store.learnAliasesOf(Array.from({ length: 20 }, (_, i) => [`card ${i} of the page`, [`Name ${i} Romaji`, `اسم ${i} العربي`]]));
    store.noteOfficialIds(Array.from({ length: 20 }, (_, i) => [`card ${i} of the page`, 500 + i]));
    expect(writes).toEqual([]);
    vi.advanceTimersByTime(2000);
    expect(writes.filter((k) => k.includes('aliases')).length).toBe(1);
    expect(writes.filter((k) => k.includes('officialIds')).length).toBe(1);
  });
  it('leaving the app writes what is left right away', () => {
    store.learnAliasesOf([['kept work name', ['Its Other Name Here']]]);
    store.flushLearned();
    expect(JSON.parse(localStorage.getItem('vantara.manga.aliases.v1'))['kept work name']).toEqual(['Its Other Name Here']);
  });
  it('a name learned now joins the two cards in the next look, without asking again who owns the other thousands', () => {
    const build = () => { const index = canonicalIndex({ aliases: store.aliasMap() }); index.add({ sourceId: 'ar.a', manga: { url: '/1', title: 'Demonic Emperor Rising' } }); index.add({ sourceId: 'ar.b', manga: { url: '/2', title: 'Magic Emperor Returns' } }); return index.list().length; };
    store.learnAliasesOf(Array.from({ length: 50 }, (_, i) => [`some other work ${i}`, [`its name number ${i}`]]));
    const map = store.aliasMap();
    expect(build()).toBe(2);
    store.learnAliases('magic emperor returns', ['Demonic Emperor Rising']);
    expect(store.aliasMap()).toBe(map); // الخريطة نفسها: ما جُهّز لبقية الأعمال باقٍ
    expect(build()).toBe(1);
  });
});
