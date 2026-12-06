import { describe, expect, it } from 'vitest';
import { createAnilistGate } from './anilist.js';
import { judgeCopy, readTitle, titleScore } from './cinema-match.js';
import { PROJECTIONS, projectQueue } from './optimistic.js';

describe('Phase 2 RED -> GREEN: AniList Gate (BE-44)', () => {
  it('dedupes concurrent identical AniList requests even when callers pass distinct AbortSignals and priorities', async () => {
    let calls = 0;
    const releases = [];
    const gate = createAnilistGate({
      fetchImpl: async () => {
        calls += 1;
        await new Promise((r) => { releases.push(r); });
        return new Response(JSON.stringify({ data: { ok: true } }), {
          status: 200,
          headers: { 'x-ratelimit-limit': '30', 'x-ratelimit-remaining': '29' },
        });
      },
    });
    const url = 'https://graphql.anilist.co';
    const body = JSON.stringify({ query: '{ Media(id:1){id} }' });
    const c1 = new AbortController();
    const c2 = new AbortController();

    const p1 = gate.anilistFetch(url, { method: 'POST', body, signal: c1.signal }, { priority: 'background' });
    const p2 = gate.anilistFetch(url, { method: 'POST', body, signal: c2.signal }, { priority: 'user' });
    await new Promise((r) => setTimeout(r, 10));
    while (releases.length) releases.shift()();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(calls).toBe(1);
    expect((await r1.json()).data.ok).toBe(true);
    expect((await r2.json()).data.ok).toBe(true);
  });

  it('does not pause gate when x-ratelimit-remaining header is missing (null) and starts with a conservative cold-boot limit', async () => {
    const now = 1_700_000_000_000;
    const gate = createAnilistGate({
      now: () => now,
      fetchImpl: async () =>
        new Response(JSON.stringify({ data: {} }), {
          status: 200,
          headers: { 'x-ratelimit-reset': String(Math.floor((now + 60_000) / 1000)) },
        }),
    });
    expect(gate.state().limit).toBeLessThanOrEqual(30);
    await gate.anilistFetch('https://graphql.anilist.co', { method: 'POST', body: '{"query":"{a}"}' }, { priority: 'user' });
    expect(gate.state().pausedUntil).toBe(0);
  });
});

describe('Phase 2 RED -> GREEN: Cinema Match (BE-55)', () => {
  it('matches movies with a year inside the title (Blade Runner 2049, Wonder Woman 1984)', () => {
    const res1 = judgeCopy(
      { title: 'فيلم Blade Runner 2049 2017 مترجم اون لاين', type: 'movie' },
      { title: 'Blade Runner 2049', year: 2017, type: 'movie' },
    );
    expect(res1.ok).toBe(true);

    const res2 = judgeCopy(
      { title: 'فيلم Wonder Woman 1984 2020 مترجم', type: 'movie' },
      { title: 'Wonder Woman 1984', year: 2020, type: 'movie' },
    );
    expect(res2.ok).toBe(true);
  });

  it('matches works whose entire title is a year (1917, 1899)', () => {
    expect(titleScore('1917', 'فيلم 1917 2019 مترجم')).toBeGreaterThanOrEqual(0.85);
    const res = judgeCopy(
      { title: 'فيلم 1917 2019 مترجم', type: 'movie' },
      { title: '1917', year: 2019, type: 'movie' },
    );
    expect(res.ok).toBe(true);
  });

  it('matches Arabic-only titles when no Latin letters exist', () => {
    const score = titleScore('الفيل الأزرق', 'فيلم الفيل الازرق 2014 كامل');
    expect(score).toBeGreaterThanOrEqual(0.85);
    const res = judgeCopy(
      { title: 'فيلم الفيل الازرق 2014 كامل', type: 'movie' },
      { title: 'الفيل الأزرق', year: 2014, type: 'movie' },
    );
    expect(res.ok).toBe(true);
  });

  it('readTitle picks the release year when multiple years appear', () => {
    expect(readTitle('فيلم Blade Runner 2049 2017 مترجم').year).toBe(2017);
  });
});

describe('Phase 2 RED -> GREEN: Local Mode Projections (BE-71)', () => {
  it('projects usage.add, usage.watch, chapter.complete, and episode.complete into mirror tables', () => {
    expect(PROJECTIONS['usage.add']).toBeTypeOf('function');
    expect(PROJECTIONS['usage.watch']).toBeTypeOf('function');
    expect(PROJECTIONS['chapter.complete']).toBeTypeOf('function');
    expect(PROJECTIONS['episode.complete']).toBeTypeOf('function');

    const mirror = { usage_daily: {}, usage_sections: {}, chapter_marks: {}, chapter_reads: {} };
    const day = '2026-12-06';
    const changes = projectQueue(
      [
        { opId: 'u1', kind: 'usage.add', payload: { day, activeMs: 120_000, section: 'manga' } },
        { opId: 'u2', kind: 'usage.watch', payload: { day, activeMs: 300_000, section: 'anime' } },
        { opId: 'c1', kind: 'chapter.complete', payload: { seriesRef: 'manga:one-piece', chapterKey: 'ch-1', number: 1 } },
        { opId: 'e1', kind: 'episode.complete', payload: { seriesRef: 'anime:21', chapterKey: 'ep-1', number: 1 } },
      ],
      mirror,
      'local-user-1',
    );
    expect(changes.usage_daily?.['local-user-1/2026-12-06']?.active_ms).toBe(420_000);
    expect(changes.usage_sections?.['local-user-1/2026-12-06/manga']?.active_ms).toBe(120_000);
    expect(changes.usage_sections?.['local-user-1/2026-12-06/anime']?.active_ms).toBe(300_000);
    expect(changes.chapter_marks?.['local-user-1/ch-1']?.read).toBe(1);
    expect(changes.chapter_marks?.['local-user-1/ep-1']?.read).toBe(1);
  });
});

describe('Phase 2 RED -> GREEN: GIF Animated Sniffing (BE-72)', () => {
  it('recognizes multi-frame GIF87a/89a without GCE (21 F9 04) blocks as image/gif', async () => {
    const { sniffAnimated } = await import('../v35/media-encode.js');
    // Minimal GIF87a header (13 bytes) + 2 Image Descriptors (0x2C) without GCE
    const gifBytes = new Uint8Array([
      0x47, 0x49, 0x46, 0x38, 0x37, 0x61, // GIF87a
      0x01, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, // LSD (no GCT)
      0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x02, 0x02, 0x4c, 0x01, 0x00, // Frame 1
      0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0x02, 0x02, 0x4c, 0x01, 0x00, // Frame 2
      0x3b, // Trailer
    ]);
    const file = new Blob([gifBytes], { type: 'image/gif' });
    expect(await sniffAnimated(file)).toBe('image/gif');
  });
});

describe('Phase 2 RED -> GREEN: Local Reader Sorting & Cover Source (BE-38, BE-19)', () => {
  it('BE-38: localRows places prologue chapter 0 above unnumbered/NaN chapters', async () => {
    const { localRows } = await import('./downloads/local-reader.js');
    const items = [
      { id: 'unnumbered', unit: { key: 'u', number: null, title: 'Extra' }, request: {} },
      { id: 'nan', unit: { key: 'n', number: 'abc', title: 'Special' }, request: {} },
      { id: 'ch0', unit: { key: 'c0', number: 0, title: 'Prologue' }, request: {} },
      { id: 'ch1', unit: { key: 'c1', number: 1, title: 'Ch 1' }, request: {} },
    ];
    const rows = localRows(items);
    expect(rows.slice(0, 2).map((r) => r.sourceId)).toEqual(['local:ch1', 'local:ch0']);
    expect(new Set(rows.slice(2).map((r) => r.sourceId))).toEqual(new Set(['local:unnumbered', 'local:nan']));
  });

  it('BE-19: coverCandidates preserves _coverSource for event-derived works without editions', async () => {
    const { coverCandidates } = await import('../v35/covers.js');
    const work = {
      id: 'ext:test',
      coverImage: { large: 'https://protected.example/cover.jpg' },
      _coverSource: 'src-arab-1',
    };
    const candidates = coverCandidates(work);
    expect(candidates).toEqual([{ url: 'https://protected.example/cover.jpg', sourceId: 'src-arab-1' }]);
  });

  it('BE-55: readTitle does not misread title-embedded years (2001, 2049) as release year without explicit release year', async () => {
    const { readTitle } = await import('./cinema-match.js');
    expect(readTitle('2001: A Space Odyssey').year).toBeNull();
    expect(readTitle('Blade Runner 2049').year).toBeNull();
    expect(readTitle('Blade Runner 2049 (2017)').year).toBe(2017);
  });

  it('BE-44: aborting all deduped callers aborts the underlying fetch signal without leaking', async () => {
    const { createAnilistGate } = await import('./anilist.js');
    let innerAborted = false;
    const gate = createAnilistGate({
      fetchImpl: (_url, init) => new Promise((_res, rej) => {
        init.signal?.addEventListener('abort', () => {
          innerAborted = true;
          rej(new DOMException('Aborted', 'AbortError'));
        });
      }),
    });
    const c1 = new AbortController();
    const c2 = new AbortController();
    const p1 = gate.anilistFetch('https://graphql.anilist.co', { method: 'POST', body: '{"q":"abort-test"}', signal: c1.signal });
    const p2 = gate.anilistFetch('https://graphql.anilist.co', { method: 'POST', body: '{"q":"abort-test"}', signal: c2.signal });
    c1.abort();
    await expect(p1).rejects.toThrow();
    expect(innerAborted).toBe(false);
    c2.abort();
    await expect(p2).rejects.toThrow();
    expect(innerAborted).toBe(true);
  });
});

