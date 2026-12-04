/**
 * اختبارات التكامل والانحدار الذرّية لنظام «آخر التحديثات» الموحّد:
 * source → ingest → SQLite → unify → selectors → UI
 */
import { readFileSync } from 'node:fs';
import { featureSource } from '../test-support/feature-source.js';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLatestEngine } from './latest-engine.js';
import { mergeEvent, normalizeEvent } from './latest-store.js';
import { mangaProviders } from '../addons/latest-providers.js';
import { _resetSourceTiers, noteSourceTiers } from './source-policy.js';
import { SOURCE_STATES, mountMangaSourceSections, orderUserSources, resolveSourceState } from '../v35/latest-hub.js';
import { agoAr, groupEvents, mountTimeline, unitLabel } from '../v35/updates-view.js';
import { connectLocalTimeline } from './update-engine.js';

const ROOT = resolve(import.meta.dirname, '../../..');

function createMemoryStore() {
  const snapshots = new Map();
  const marks = new Map();
  const sourceMarks = new Map();
  const events = new Map();
  const meta = new Map();
  return {
    snapshots,
    marks,
    sourceMarks,
    events,
    meta,
    async getSnapshot(id) { return snapshots.get(id) ?? null; },
    async putSnapshots(rows) { for (const r of rows) snapshots.set(r.sourceId, r); },
    async getMarks(works) { return works.map((w) => marks.get(w)).filter(Boolean); },
    async putMarks(rows) { for (const r of rows) marks.set(r.work, r); },
    async getSourceMarks(work) { return [...(sourceMarks.get(work)?.values() ?? [])]; },
    async putSourceMarks(rows) {
      for (const r of rows) {
        let m = sourceMarks.get(r.work);
        if (!m) { m = new Map(); sourceMarks.set(r.work, m); }
        m.set(r.sourceId, r);
      }
    },
    async putEvents(rows, opts) {
      for (const raw of rows) {
        const norm = normalizeEvent(raw, opts);
        if (!norm) continue;
        events.set(norm.id, mergeEvent(events.get(norm.id), norm));
      }
    },
    async timeline(section, { limit = 80 } = {}) {
      const list = [...events.values()]
        .filter((e) => !section || e.section === section)
        .sort((a, b) => (b.at - a.at) || (b.number - a.number))
        .slice(0, limit);
      return { events: list, next: null, snapshotAt: Date.now() };
    },
    async getMeta(k) { return meta.get(k) ?? null; },
    async setMeta(k, v) { meta.set(k, v); },
  };
}

function createMemoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    clear: () => { m.clear(); },
  };
}

let doc;
let storage;
function makeEl(tag, cls, text) {
  const node = doc.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = String(text);
  return node;
}

describe('Atomic Latest Updates Pipeline — source → ingest → SQLite → unify → selectors → UI', () => {
  beforeEach(() => {
    ({ document: doc } = parseHTML('<html><body><div id="root"></div></body></html>'));
    storage = createMemoryStorage();
    vi.stubGlobal('document', doc);
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('IntersectionObserver', undefined);
    _resetSourceTiers();
  });

  afterEach(() => {
    connectLocalTimeline(null);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('seedOnEmpty bootstraps topK=3 immediately with real chapters & honest timestamps, while keeping remaining works in engine.carry (not a permanent discovery cap)', async () => {
    const store = createMemoryStore();
    const t0 = 1_760_000_000_000;
    const realPub = t0 - 3_600_000;
    const fetchedWorks = [];
    const items = Array.from({ length: 12 }, (_, i) => ({
      ref: { id: `m-${i + 1}` },
      title: `Work Alpha ${i + 1}`,
      url: `https://3asq.org/manga/work-${i + 1}/`,
      cover: `https://3asq.org/covers/${i + 1}.jpg`,
    }));

    const engine = createLatestEngine({
      store,
      now: () => t0,
      topK: 3,
      unitBudget: 3,
      seedOnEmpty: true,
      providers: async () => [{
        key: 'ar.3asq',
        host: '3asq.org',
        section: 'manga',
        latest: async () => ({ items }),
        units: async (ref) => {
          fetchedWorks.push(ref.id);
          if (ref.id === 'm-1') return [{ number: 120, publishedAt: realPub }];
          if (ref.id === 'm-2') return [{ number: 45 }];
          return [{ number: 18, publishedAt: realPub - 10_000 }];
        },
      }],
      identify: async (_p, item) => `ext:${item.title.toLowerCase()}`,
    });

    const stats = await engine.runCycle({ mode: 'boot' });

    // 1) All 12 items preserved in snapshot (never truncated to topK=3)
    const snap = await store.getSnapshot('latest:ar.3asq');
    expect(snap.payload.items).toHaveLength(12);

    // 2) First batch prioritized topK=3 immediately so Latest Updates is populated on first run
    expect(fetchedWorks).toEqual(['m-1', 'm-2', 'm-3']);
    expect(stats.events).toBe(3);

    // 3) Remaining 9 works were queued into engine.carry for gradual enrichment (NOT dropped!)
    const carry = await store.getMeta('engine.carry');
    expect(Array.isArray(carry)).toBe(true);
    expect(carry.length).toBe(9);
    expect(carry.map((c) => c.url)).toContain('https://3asq.org/manga/work-4/');
    expect(carry.map((c) => c.url)).toContain('https://3asq.org/manga/work-12/');

    // 4) Real chapter numbers & honest dates in timeline UI (NEVER source name "3asq" instead of chapter, NEVER fabricated publish date)
    const { events } = await store.timeline('manga', { limit: 20 });
    noteSourceTiers([{ id: 'ar.3asq', lang: 'ar', warning: 'SAFE' }]);
    const groups = groupEvents(events);
    expect(groups).toHaveLength(3);

    const g1 = groups.find((g) => g.title === 'Work Alpha 1');
    const g2 = groups.find((g) => g.title === 'Work Alpha 2');
    expect(unitLabel(g1)).toBe('الفصل 120');
    expect(unitLabel(g1)).not.toContain('3asq');
    expect(g1.publishedAt).toBe(realPub);
    expect(agoAr(g1.publishedAt, t0)).toBe('قبل ساعة');

    expect(unitLabel(g2)).toBe('الفصل 45');
    expect(g2.publishedAt).toBeNull();
    expect(g2.at).toBe(t0);
  });

  it('unifies identical works across two SAFE sources with zero duplicates and does not re-bump timestamp on mirror repost', async () => {
    const store = createMemoryStore();
    let clock = 1_760_000_000_000;
    const pub1 = clock - 1_800_000;

    noteSourceTiers([
      { id: 'ar.teamx', lang: 'ar', warning: 'SAFE' },
      { id: 'ar.3asq', lang: 'ar', warning: 'SAFE' },
    ]);

    const engine = createLatestEngine({
      store,
      now: () => clock,
      seedOnEmpty: true,
      providers: async () => [
        {
          key: 'ar.teamx',
          host: 'teamx.test',
          section: 'manga',
          latest: async () => ({ items: [{ ref: { id: 'sl-1' }, title: 'Solo Leveling', url: 'https://teamx.test/sl', cover: 'https://teamx.test/sl.jpg' }] }),
          units: async () => [{ number: 200, publishedAt: pub1 }],
        },
        {
          key: 'ar.3asq',
          host: '3asq.test',
          section: 'manga',
          latest: async () => ({ items: [{ ref: { id: 'sl-2' }, title: 'Solo Leveling', url: 'https://3asq.test/sl', cover: 'https://3asq.test/sl.jpg' }] }),
          units: async () => [{ number: 200, publishedAt: pub1 + 600_000 }],
        },
      ],
      identify: async () => 'ext:solo leveling',
    });

    await engine.runCycle({ mode: 'boot' });
    clock += 600_000;
    const { events } = await store.timeline('manga', { limit: 20 });
    expect(events).toHaveLength(1);
    expect(events[0].number).toBe(200);
    expect(events[0].at).toBe(pub1);
    expect(events[0].sources.map((s) => s.s).sort()).toEqual(['ar.3asq', 'ar.teamx']);

    const groups = groupEvents(events);
    expect(groups).toHaveLength(1);
    expect(unitLabel(groups[0])).toBe('الفصل 200');
  });

  it('mangaProviders accepts Arabic SAFE and English SAFE (even with Android/Desktop filler:true + user:true + label/domain) and rejects MIXED & NSFW', () => {
    const sources = [
      { id: 'ar.teamx', label: 'TeamX', domain: 'https://teamx.test', lang: 'ar', warning: 'SAFE', user: true, filler: false, iconUrl: 'https://teamx.test/ico.png' },
      { id: 'en.mangaplus', label: 'MangaPlus', domain: 'https://mangaplus.test', lang: 'en', warning: 'SAFE', user: true, filler: true, iconUrl: 'https://mangaplus.test/ico.png' },
      { id: 'en.mangadex', label: 'MangaDex', domain: 'https://mangadex.test', lang: 'en', warning: 'MIXED', user: true, filler: true },
      { id: 'en.hentai', label: 'NSFW Site', domain: 'https://nsfw.test', lang: 'en', nsfw: true, warning: 'BLOCKED', user: true, filler: true },
    ];
    const nativeEngine = {
      latest: async () => ({ mangas: [] }),
      chapters: async () => [],
    };
    const providers = mangaProviders({ engine: nativeEngine, sources });
    expect(providers.map((p) => p.key)).toEqual(['ar.teamx', 'en.mangaplus']);
    expect(providers[0].name).toBe('TeamX');
    expect(providers[1].name).toBe('MangaPlus');
    expect(providers[1].host).toBe('mangaplus.test');
  });

  it('orderUserSources strictly follows Addons Manager order (pinned -> user order -> Arabic SAFE then English SAFE) and excludes MIXED/NSFW', () => {
    storage.setItem('vantara.addons.hub.v1:u1', JSON.stringify({
      pins: { mihon: ['en.asura'] },
      order: { mihon: ['en.asura', 'ar.olympus', 'ar.teamx', 'en.mangaplus'] },
    }));
    const ordered = orderUserSources([
      { id: 'en.mangaplus', name: 'MangaPlus', lang: 'en', warning: 'SAFE' },
      { id: 'ar.teamx', name: 'TeamX', lang: 'ar', warning: 'SAFE' },
      { id: 'en.mixed', name: 'MangaDex', lang: 'en', warning: 'MIXED' },
      { id: 'ar.olympus', name: 'Olympus', lang: 'ar', warning: 'SAFE' },
      { id: 'en.asura', name: 'Asura', lang: 'en', warning: 'SAFE' },
      { id: 'en.blocked', name: 'Blocked18', lang: 'en', nsfw: true },
    ], { profile: 'u1', provider: 'mihon', storage, filterSafe: true });

    expect(ordered.map((s) => s.id)).toEqual(['en.asura', 'ar.olympus', 'ar.teamx', 'en.mangaplus']);
  });

  it('mountMangaSourceSections cleanly separates all 7 states, renders exact 4 covers, top 10 + Show All, and wires Verify Now & All button', async () => {
    expect(resolveSourceState(null, { hydrated: false })).toBe(SOURCE_STATES.LOADING);
    expect(resolveSourceState({ status: 'loading' }, { hydrated: true })).toBe(SOURCE_STATES.LOADING);
    expect(resolveSourceState({ status: 'success', items: [{ title: 'A' }] }, { hydrated: true })).toBe(SOURCE_STATES.SUCCESS);
    expect(resolveSourceState({ status: 'empty', items: [] }, { hydrated: true })).toBe(SOURCE_STATES.EMPTY);
    expect(resolveSourceState({ status: 'verification_required', items: [] }, { hydrated: true })).toBe(SOURCE_STATES.VERIFICATION_REQUIRED);
    expect(resolveSourceState({ status: 'error', items: [] }, { hydrated: true })).toBe(SOURCE_STATES.ERROR);
    expect(resolveSourceState({ status: 'cached_stale', items: [{ title: 'A' }] }, { hydrated: true })).toBe(SOURCE_STATES.CACHED_STALE);
    expect(resolveSourceState({ status: 'revalidating', items: [{ title: 'A' }] }, { hydrated: true })).toBe(SOURCE_STATES.REVALIDATING);

    const sources = Array.from({ length: 12 }, (_, i) => ({
      id: `ar.src${i + 1}`,
      name: `Source ${i + 1}`,
      lang: 'ar',
      warning: 'SAFE',
      domain: `https://src${i + 1}.test`,
      host: `src${i + 1}.test`,
    }));

    const sourceUpdateListeners = new Set();
    const progressListeners = new Set();
    const refreshSource = vi.fn(async () => ({ ok: true }));
    const runner = {
      running: false,
      getCachedSourceFeeds: async () => new Map([
        ['ar.src1', {
          status: 'success',
          items: Array.from({ length: 6 }, (_, i) => ({ title: `Work ${i + 1}`, url: `/w/${i + 1}`, cover: `https://img.test/${i + 1}.jpg` })),
        }],
        ['ar.src2', { status: 'verification_required', items: [], verificationHost: 'src2.test' }],
        ['ar.src3', { status: 'empty', items: [] }],
        ['ar.src4', { status: 'error', items: [] }],
      ]),
      onSourceUpdate: (fn) => { sourceUpdateListeners.add(fn); return () => sourceUpdateListeners.delete(fn); },
      onProgress: (fn) => { progressListeners.add(fn); return () => progressListeners.delete(fn); },
      refreshSource,
    };

    const beginSource = vi.fn(async () => ({ ok: true, state: 'verified' }));
    const openSource = vi.fn();
    const host = doc.getElementById('root');

    const ctrl = mountMangaSourceSections(host, {
      el: makeEl,
      runner,
      getSources: async () => sources,
      openSource,
      sourceVerification: { beginSource, pending: () => [] },
      mountCover: (art, item) => { art.dataset.mounted = item.title; },
    });

    await vi.waitFor(() => {
      expect(host.querySelectorAll('.mg-src').length).toBe(10);
    });

    const showAllBtn = host.querySelector('.mg-sources__all');
    expect(showAllBtn.hidden).toBe(false);
    expect(showAllBtn.textContent).toContain('12');

    const s1 = host.querySelector('[data-source-id="ar.src1"]');
    expect(s1.dataset.state).toBe('success');
    expect(s1.querySelector('.mg-src__rank').textContent).toBe('1');
    expect(s1.querySelectorAll('.mg-src__cover')).toHaveLength(4);
    expect(s1.querySelectorAll('.mg-src__skel')).toHaveLength(0);

    s1.querySelector('.link').click();
    expect(openSource).toHaveBeenCalledWith(expect.objectContaining({ id: 'ar.src1' }));

    const s2 = host.querySelector('[data-source-id="ar.src2"]');
    expect(s2.dataset.state).toBe('verification_required');
    expect(s2.textContent).toContain('يتطلب التحقق');
    const verifyBtn = s2.querySelector('.mg-src__state-btn');
    expect(verifyBtn.textContent).toBe('تحقق الآن');
    verifyBtn.click();
    await vi.waitFor(() => {
      expect(beginSource).toHaveBeenCalledWith(expect.objectContaining({ host: 'src2.test', sourceId: 'ar.src2' }));
      expect(refreshSource).toHaveBeenCalledWith('ar.src2');
    });

    const s3 = host.querySelector('[data-source-id="ar.src3"]');
    expect(s3.dataset.state).toBe('empty');
    expect(s3.querySelectorAll('.mg-src__skel')).toHaveLength(0);

    const s4 = host.querySelector('[data-source-id="ar.src4"]');
    expect(s4.dataset.state).toBe('error');
    expect(s4.querySelectorAll('.mg-src__skel')).toHaveLength(0);

    showAllBtn.click();
    expect(host.querySelectorAll('.mg-src')).toHaveLength(12);
    expect(host.querySelectorAll('.mg-src')[11].querySelector('.mg-src__rank').textContent).toBe('12');

    ctrl.destroy();
  });

  it('mountTimeline reads directly from SQLite store and updates live via subscribe hook without altering Stable timeline markup', async () => {
    const store = createMemoryStore();
    noteSourceTiers([{ id: 'ar.teamx', lang: 'ar', warning: 'SAFE' }]);
    const t0 = Date.now() - 120_000;
    await store.putEvents([{
      id: 'ev1', work: 'ext:one piece', title: 'One Piece', section: 'manga', kind: 'chapter',
      number: 1120, at: t0, publishedAt: t0, sources: [{ s: 'ar.teamx', u: '/op' }],
    }]);
    connectLocalTimeline({ store, ready: () => true });

    let listener = null;
    const onRefresh = vi.fn(async () => {});
    const host = doc.getElementById('root');

    const view = mountTimeline(host, {
      section: 'manga',
      el: makeEl,
      image: () => {},
      open: () => {},
      empty: () => makeEl('p', '', 'empty'),
      onRefresh,
      subscribe: (fn) => { listener = fn; return () => { listener = null; }; },
    });

    await vi.waitFor(() => {
      expect(host.querySelectorAll('.up-card')).toHaveLength(1);
      expect(host.textContent).toContain('فصل 1120');
    });

    await store.putEvents([{
      id: 'ev2', work: 'ext:one piece', title: 'One Piece', section: 'manga', kind: 'chapter',
      number: 1121, at: t0 + 60_000, publishedAt: t0 + 60_000, sources: [{ s: 'ar.teamx', u: '/op' }],
    }]);
    listener();
    await vi.waitFor(() => {
      expect(host.textContent).toContain('1121');
    });

    view.dispose();
  });

  it('shell.js and CSS strictly preserve Manga Home (5 latest works, native mountTimeline, no invented Latest Hub, locked 2:3 covers)', () => {
    const shell = featureSource(resolve(ROOT, 'apps/web/v35/shell.js'));
    const coreCss = readFileSync(resolve(ROOT, 'apps/web/v35/core.css'), 'utf8');
    const cardsCss = readFileSync(resolve(ROOT, 'apps/web/v35/cards.css'), 'utf8');

    expect(shell).toMatch(/recent:\s*\{[^}]*limit:\s*5\b/);
    expect(shell).not.toContain('mountLatestHub');
    expect(shell).toContain('mountMangaSourceSections');
    expect(shell).not.toContain('VANTARA يراقب المصادر');
    expect(shell).toContain("openNativeAddonSource(record, src.id, { tab: 'home' })");
    expect(shell).toMatch(/async function openNativeAddonSource\(record,\s*sourceId,\s*initialState\s*=\s*\{\}\)/);
    expect(coreCss).toContain('.up-art > img');
    expect(cardsCss).toContain('.mg-src__cover');
    expect(cardsCss).not.toContain('.lh-head');
  });
});
