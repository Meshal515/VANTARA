import { beforeEach, describe, expect, it } from 'vitest';
import { RULES } from '../lib/spotless.js';
import { createEnglishOnly } from './english-only.js';

const DAY = 86_400_000;
const work = (title, source = 'x.extension.en.one') => ({ id: `ext:${title}`, title: { english: title }, coverImage: {}, _work: { key: title, title, editions: [{ sourceId: source, label: 'One', manga: { url: `/${title}`, title } }] } });
const media = (id, o = {}) => ({ id, title: { english: null, romaji: null }, genres: ['Action'], tags: [], countryOfOrigin: 'KR', coverImage: { extraLarge: `c${id}` }, ...o });
let world, saved, clock;
const engine = (o = {}) => createEnglishOnly({
  candidates: async (page) => { world.pages.push(page); return { items: (world.list[page - 1] ?? []).map((t) => work(t)), hasNextPage: page < world.list.length, answered: world.answered ?? 1 }; },
  ask: async (titles) => { if (world.busy) throw new Error('anilist_429'); return new Map(titles.filter((t) => !world.mute?.includes(t)).map((t) => [t, world.anilist?.[t] ? { why: world.anilist[t] } : { media: media(1) }])); },
  witness: async (t) => (t in (world.dex ?? {}) ? world.dex[t] : { why: null, arabic: false, names: [] }),
  details: async (w) => { const d = world.details?.[w._work.title]; if (d === 'down') throw new Error('timeout'); return d ?? { title: w._work.title, genre: 'Action' }; },
  arabic: async (w) => world.arabic?.[w._work.title] ?? { found: false, sure: true },
  shelf: async () => world.shelf, store: { read: async () => saved, write: async (v) => { saved = v; } }, rest: async () => !world.stop, now: () => clock, ...o,
});
const names = (list) => list.map((w) => w._work.title);
beforeEach(() => { clock = 1_000 * DAY; saved = null; world = { pages: [], list: [['A', 'B', 'C']], shelf: { english: ['x.extension.en.one'], arabic: ['ar1'] } }; });

describe('English only: what enters, and what waits outside', () => {
  it('a work enters after every door, and one closed door is enough to keep it out', async () => {
    Object.assign(world, { list: [['ok', 'ecchi', 'suggestive', 'no-witness', 'dirty-page', 'has-arabic', 'dead-sources', 'page-down']], anilist: { ecchi: 'genre:ecchi' }, dex: { suggestive: { why: 'dex:suggestive' }, 'no-witness': null },
      details: { 'dirty-page': { genre: 'Smut' }, 'page-down': 'down' }, arabic: { 'has-arabic': { found: true, sure: true }, 'dead-sources': { found: false, sure: false } } });
    const e = engine(); await e.wake(24);
    expect(names(e.items())).toEqual(['ok']);
  });

  it('a work never shows before its last door: every list the screen receives is clean', async () => {
    world.list = [['A', 'bad', 'C']]; world.dex = { bad: { why: 'dex:erotica' } };
    const seen = []; await engine({ onChange: (l) => seen.push(names(l)) }).wake();
    expect(seen).toEqual([['A'], ['A', 'C']]);
  });

  it('what was found shows at once next time, and the dirty is never asked about again', async () => {
    world.list = [['A', 'bad']]; world.anilist = { bad: 'tag:nudity' };
    await engine().wake();
    const asked = []; clock += 400 * DAY; saved.page = 0; saved.more = true;
    const e = engine({ ask: async (t) => { asked.push(...t); return new Map(t.map((x) => [x, { media: media(2) }])); } });
    expect(names(await e.load())).toEqual(['A']);
    await e.wake(); expect(asked).not.toContain('bad'); expect(names(e.items())).toEqual(['A']);
  });

  it('new rules: nothing judged by the old ones is shown', async () => {
    await engine().wake(); saved = { ...saved, v: RULES - 1 };
    expect(await engine().load()).toEqual([]);
  });

  it('an Arabic edition that appears later takes the work out', async () => {
    const e = engine(); await e.wake(); expect(names(e.items())).toEqual(['A', 'B', 'C']);
    clock += 15 * DAY; world.arabic = { B: { found: true, sure: true } };
    await e.wake(); expect(names(e.items())).toEqual(['A', 'C']);
  });

  it('a new Arabic source is asked about what is already on the shelf', async () => {
    await engine().wake(); world.shelf = { ...world.shelf, arabic: ['ar1', 'ar2'] }; world.arabic = { A: { found: true, sure: true } };
    const e = engine(); await e.wake(); expect(names(e.items())).toEqual(['B', 'C']);
  });

  it('removing the English source removes its works, and no source means no section', async () => {
    await engine().wake(); world.shelf = { english: [], arabic: ['ar1'] };
    const e = engine(); await e.wake(); expect(e.items()).toEqual([]);
  });

  it('AniList busy or no source answering: the same works are tried next time, none is lost', async () => {
    world.busy = true; const waits = [], e = engine({ rest: async (ms) => { waits.push(ms); return true; } }); await e.wake(); expect(e.items()).toEqual([]); expect(waits.filter((ms) => ms >= 60_000)).toHaveLength(3);
    world.busy = false; await e.wake(); expect(names(e.items())).toEqual(['A', 'B', 'C']);
    saved = null; world.pages = []; world.answered = 0; await engine().wake(); expect(world.pages).toEqual([1]); expect(saved.page).toBe(0);
  });

  it('the app is closed halfway through a page: the rest of that page is still asked about', async () => {
    world.list = [Array.from({ length: 14 }, (_, i) => `W${i}`)]; let calls = 0;
    await engine({ ask: async (t) => { calls += 1; if (calls > 1) throw new Error('offline'); return new Map(t.map((x) => [x, { media: media(1) }])); } }).wake();
    expect(saved.shown).toHaveLength(10);
    const e = engine(); await e.wake(); expect(e.items()).toHaveLength(14);
  });

  it('three works are judged together, one shut door holds nobody, and the page is told how far it got', async () => {
    world.list = [['A', 'B', 'C', 'D', 'E', 'F']]; world.arabic = { D: { found: false, sure: false } };
    let now = 0, most = 0; const told = [];
    const e = engine({ details: async (w) => { now += 1; most = Math.max(most, now); await new Promise((r) => { setTimeout(r, 5); }); now -= 1; return { title: w._work.title, genre: 'Action' }; }, onProgress: () => told.push(e.tally) });
    await e.wake();
    expect(most).toBe(3); expect(names(e.items()).sort()).toEqual(['A', 'B', 'C', 'E', 'F']); expect(told.at(-1)).toEqual({ checked: 6, unsure: 1 });
  });

  it('while its page is open the next ten are asked about in half the time', async () => {
    world.list = [Array.from({ length: 14 }, (_, i) => `W${i}`)];
    const gap = async (hurry) => { saved = null; const waits = []; await engine({ hurry: () => hurry, rest: async (ms) => { waits.push(ms); return true; } }).wake(); return Math.max(...waits); };
    expect(await gap(true)).toBe((await gap(false)) / 2);
  });

  it('stops when the hand needs the phone, and goes on from there', async () => {
    world.stop = true; const e = engine(); await e.wake(); expect(e.items()).toEqual([]);
    world.stop = false; await e.wake(); expect(e.items()).toHaveLength(3);
  });

  it('the screen gate is asked every time: a work blocked after it was shown is gone', async () => {
    const blocked = new Set(), e = engine({ allowed: (w) => !blocked.has(w._work.title) }); await e.wake();
    blocked.add('A'); expect(names(e.items())).toEqual(['B', 'C']);
  });
});

it('a work opened from the shelf whose Arabic edition turns up leaves it at once, and the next visit too', async () => {
  const e = engine(); await e.wake();
  e.drop(e.items()[1]);
  expect(names(e.items())).toEqual(['A', 'C']);
  expect(names(await engine().load())).toEqual(['A', 'C']);
});
