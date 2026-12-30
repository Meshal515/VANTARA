import { describe, expect, it, vi } from 'vitest';
import { LINE_LOOKAHEAD, createJob, createJobRunner, foreignSources, estimateMinutes, finishedText, hasJob, nextWork, pickChapters, progressOf, readJobs } from './translate-jobs.js';

const row = (number, sourceId = 'weeb', ...lang) => ({ number, sourceId, lang: lang.length ? lang[0] : 'en', sourceLabel: 'Weeb Central', chapter: { url: `${sourceId}/${number}` } });
const keyOf = (r) => `ext:x#${r.sourceId}#${r.number}`;

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
}

describe('choosing what to translate', () => {
  it('lists every source that is not Arabic, English first, with their chapter range', () => {
    const rows = [row(1), row(1, 'azora', 'ar'), row(4, 'azora'), row(9, 'raw', 'ko'), row(10, 'raw', 'ko'), row(11, 'raw', 'ko'), row(5, 'latin', 'es'), row(2), row(7, 'plain', undefined)].map((r) => (r.sourceId === 'azora' ? { ...r, lang: 'ar' } : r));
    expect(foreignSources(rows).map(({ sourceId, lang, count, min, max }) => [sourceId, lang, count, min, max])).toEqual([
      ['weeb', 'en', 2, 1, 2], ['raw', 'ko', 3, 9, 11], ['latin', 'es', 1, 5, 5],
    ]);
  });

  it('picks chapters of a Korean source as it does of an English one', () => {
    expect(pickChapters([row(2, 'raw', 'ko'), row(1, 'raw', 'ko'), row(1)], 'raw', 1, 2).map((r) => [r.number, r.lang])).toEqual([[1, 'ko'], [2, 'ko']]);
  });

  it('picks the chapters of one source in a range, in order, without duplicates', () => {
    const rows = [row(3), row(1), row(2), row(2), row(4), row(2, 'other'), row(2.5)];
    expect(pickChapters(rows, 'weeb', 3, 2).map((r) => r.number)).toEqual([2, 2.5, 3]);
  });
});

describe('the saved job: page by page', () => {
  it('walks chapters in order and resumes at the first page not done', () => {
    const job = createJob({ ref: 'ext:x', title: 'X', sourceId: 'weeb', rows: [row(1), row(2)], keyOf, pageCounts: { [keyOf(row(1))]: 3 }, now: 1 });
    expect(nextWork(job)).toEqual({ chapter: 0, page: 0 });
    job.chapters[0].done.push(0, 2);
    expect(nextWork(job)).toEqual({ chapter: 0, page: 1 });
    expect(nextWork(job, new Set(['0:1']))).toEqual({ chapter: 1, page: null });
    expect(progressOf(job)).toMatchObject({ done: 2, total: 3, unknown: 1, chaptersDone: 0 });
  });

  it('estimates time from the measured pace only', () => {
    expect(estimateMinutes(400, null)).toBeNull();
    expect(estimateMinutes(400, 6000)).toBe(40);
    expect(estimateMinutes(3, 1000)).toBe(1);
  });
});

function fakeDeps(over = {}) {
  const calls = [];
  const notes = [];
  const storage = memoryStorage();
  const deps = {
    storage,
    sync: {},
    keyOf,
    engine: {
      pages: async (_s, chapter) => Array.from({ length: over.pagesPer ?? 3 }, (_, i) => ({ i, chapter: chapter.url })),
      pageImage: async (_s, page) => ({ src: `file://${page.chapter}/${page.i}`, path: `/p/${page.chapter}/${page.i}` }),
    },
    // خط بديل بعقد translate-line.js: `translate` يقرر كيف تنتهي كل صفحة
    line: {
      add(page) {
        void (async () => {
          let result;
          try {
            const src = await page.load();
            calls.push({ src, meta: page.meta, via: page.via });
            result = over.translate ? await over.translate(src, page.meta, calls.length) : { translated: 1, from: 'model' };
          } catch { result = { error: 'network_failed' }; }
          if (result.error) page.on.fail(result.error);
          else if (result.incomplete) page.on.text({ hash: result.hash, ready: false });
          else page.on.final(result);
        })();
      },
      drop() {},
    },
    native: {
      jobProgress: async (a) => notes.push(['progress', a]),
      jobFinished: async (a) => notes.push(['finished', a]),
      jobStop: async () => notes.push(['stop']),
    },
  };
  return { deps, calls, notes, storage };
}

const until = async (check) => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 5));
};

describe('the runner', () => {
  it('translates every page of every chapter, saves after each page, and announces completion', async () => {
    const { deps, calls, notes, storage } = fakeDeps();
    const runner = createJobRunner(deps);
    const job = runner.add(createJob({ ref: 'ext:x', title: 'The Breaker', sourceId: 'weeb', rows: [row(10), row(11)], keyOf, mode: 'fast' }));
    await until(() => runner.jobs()[0]?.status === 'done');
    expect(calls).toHaveLength(6);
    expect(calls[0].meta).toMatchObject({ seriesRef: 'ext:x', chapterNumber: 10, speed: 'fast', sourceLang: 'en' });
    expect(new Set(calls.map((c) => c.via))).toEqual(new Set(['job'])); // صفحات القارئ تسبقها في الخط
    expect(readJobs(storage)[0]).toMatchObject({ id: job.id, status: 'done' });
    expect(notes.find(([k]) => k === 'finished')[1].text).toContain('فصلين');
    expect(notes.at(-1)).toEqual(['stop']);
  });

  it('TJ1: the whole queue is not rewritten after every page; the final state is saved at once', async () => {
    const { deps, storage } = fakeDeps({ pagesPer: 10 });
    let writes = 0;
    const set = storage.setItem.bind(storage);
    storage.setItem = (k, v) => { if (k === 'vantara.translate.jobs.v1' || /jobs/.test(k)) writes++; return set(k, v); };
    const runner = createJobRunner(deps);
    const job = runner.add(createJob({ ref: 'ext:y', title: 'Y', sourceId: 'weeb', rows: [row(1), row(2), row(3)], keyOf, mode: 'fast' }));
    await until(() => runner.jobs()[0]?.status === 'done');
    // 30 صفحة: كانت 30 كتابة كاملة على الأقل
    expect(writes).toBeLessThan(10);
    expect(readJobs(storage)[0]).toMatchObject({ id: job.id, status: 'done' });
  });

  // JS1 (تدقيق §17): إيقاف الخدمة بين عملين ثم بدؤها للتالي والتطبيق في الخلفية يُسقط التطبيق على Android 12+.
  // والعملان يترجمان الفصل نفسه (keyOf واحد): كان الثاني يدور بلا نهاية على «عدد الصفحات» فيجمّد خيط JS (أحمر قبل).
  it('two queued works keep the foreground service between them: only the last finish stops it', async () => {
    const { deps, notes } = fakeDeps({ pagesPer: 1 });
    const runner = createJobRunner(deps);
    runner.add(createJob({ ref: 'ext:a', title: 'A', sourceId: 'weeb', rows: [row(1)], keyOf }));
    runner.add(createJob({ ref: 'ext:b', title: 'B', sourceId: 'weeb', rows: [row(1)], keyOf }));
    await until(() => runner.jobs().every((j) => j.status === 'done'));
    const finished = notes.filter(([k]) => k === 'finished').map(([, a]) => a.keepRunning);
    expect(finished).toEqual([true, false]);
    expect(notes.filter(([k]) => k === 'stop')).toHaveLength(1);
    expect(notes.at(-1)).toEqual(['stop']);
  });

  it('the server is told the real language, and one it does not know by name is left for Luna to detect', async () => {
    for (const [lang, asked] of [['ko', 'ko'], ['pt-br', 'auto'], ['en', 'en']]) {
      const { deps, calls } = fakeDeps({ pagesPer: 1 });
      const runner = createJobRunner(deps);
      runner.add(createJob({ ref: `ext:${lang}`, sourceId: 'raw', rows: [row(1, 'raw', lang)], keyOf }));
      await until(() => runner.jobs()[0]?.status === 'done');
      expect(calls[0].meta.sourceLang).toBe(asked);
    }
  });

  it('a quality job never asks for the fast engine', async () => {
    const { deps, calls } = fakeDeps({ pagesPer: 1 });
    const runner = createJobRunner(deps);
    runner.add(createJob({ ref: 'ext:x', sourceId: 'weeb', rows: [row(1)], keyOf }));
    await until(() => runner.jobs()[0]?.status === 'done');
    expect(calls[0].meta.speed).toBeUndefined();
  });

  it('stops on a blocking error, keeps what was done, and resumes from the next page after restart', async () => {
    const { deps, calls, notes, storage } = fakeDeps({
      translate: (_src, meta) => (meta.chapterNumber === 11 && meta.pageIndex === 1 ? { error: 'weekly_limit' } : { translated: 1, from: 'model' }),
    });
    const runner = createJobRunner(deps);
    runner.add(createJob({ ref: 'ext:x', title: 'X', sourceId: 'weeb', rows: [row(10), row(11)], keyOf }));
    await until(() => runner.jobs()[0]?.status === 'paused');
    const saved = readJobs(storage)[0];
    expect(saved.reason).toBe('weekly_limit');
    expect(saved.chapters[0].done.sort()).toEqual([0, 1, 2]);
    expect(notes.some(([k, a]) => k === 'finished' && a.text.includes('الخميس'))).toBe(true);

    // جلسة جديدة (التطبيق أُعيد فتحه) والأسبوع تجدد
    const before = calls.length;
    const { deps: fresh, calls: freshCalls } = fakeDeps();
    fresh.storage = storage;
    const again = createJobRunner(fresh);
    again.resume(saved.id);
    await until(() => again.jobs()[0]?.status === 'done');
    const redone = freshCalls.map((c) => `${c.meta.chapterNumber}:${c.meta.pageIndex}`);
    expect(redone).not.toContain('10:0');
    expect(redone).toContain('11:1');
    expect(before).toBeGreaterThan(0);
  });

  it('pause stops taking new pages; resumeAll continues only running jobs', async () => {
    let release;
    const gate = new Promise((r) => (release = r));
    const { deps, calls, storage } = fakeDeps({ pagesPer: 40, translate: async () => (await gate, { translated: 1, from: 'model' }) });
    const runner = createJobRunner(deps);
    const job = runner.add(createJob({ ref: 'ext:x', sourceId: 'weeb', rows: [row(1), row(2)], keyOf }));
    await until(() => calls.length === LINE_LOOKAHEAD);
    runner.pause(job.id);
    release();
    await new Promise((r) => setTimeout(r, 60));
    expect(calls).toHaveLength(LINE_LOOKAHEAD);
    expect(readJobs(storage)[0].status).toBe('paused');

    const { deps: fresh, calls: freshCalls } = fakeDeps();
    fresh.storage = storage;
    createJobRunner(fresh).resumeAll();
    await new Promise((r) => setTimeout(r, 30));
    expect(freshCalls).toHaveLength(0);
  });

  it('a page that keeps failing is skipped, retried once at the end, and never counted as translated', async () => {
    const { deps, storage, calls, notes } = fakeDeps({ pagesPer: 2, translate: (src) => (src.endsWith('/1') ? { error: 'refused' } : { translated: 1, from: 'model' }) });
    const runner = createJobRunner(deps);
    runner.add(createJob({ ref: 'ext:x', sourceId: 'weeb', rows: [row(1)], keyOf }));
    await until(() => runner.jobs()[0]?.status === 'done');
    const saved = readJobs(storage)[0];
    expect(saved.chapters[0]).toMatchObject({ done: [0], failed: [1] });
    expect(calls.filter((c) => c.src.endsWith('/1'))).toHaveLength(2);
    expect(progressOf(saved)).toMatchObject({ done: 1, failed: 1, total: 2, chaptersDone: 0 });
    const [, finished] = notes.find(([k]) => k === 'finished');
    expect(finished.title).toContain('بنقص');
    expect(finished.text).toContain('1 صفحة ما تُرجمت');
    expect(finished.text).not.toContain('تمت ترجمة');
  });

  it('a chapter whose pages never arrive is reported, not counted complete', () => {
    const job = createJob({ ref: 'ext:x', sourceId: 'weeb', rows: [row(1), row(2)], keyOf, pageCounts: { [keyOf(row(1))]: 2 } });
    job.chapters[0].done.push(0, 1);
    job.chapters[1].unreachable = true;
    expect(nextWork(job)).toBeNull();
    expect(progressOf(job)).toMatchObject({ chaptersDone: 1, unreachable: 1 });
    expect(finishedText(job)).toContain('ما وصلت صفحاته');
  });

  it('cancel removes the job and stops the service', async () => {
    const { deps, notes } = fakeDeps({ translate: () => new Promise(() => {}) });
    const runner = createJobRunner(deps);
    const job = runner.add(createJob({ ref: 'ext:x', sourceId: 'weeb', rows: [row(1)], keyOf }));
    runner.cancel(job.id);
    expect(runner.jobs()).toHaveLength(0);
    expect(notes.some(([k]) => k === 'stop')).toBe(true);
  });
});

it('partial pages never announce complete and retries preserve successful pages', async () => {
  const { deps, notes, calls } = fakeDeps({ pagesPer: 2, translate: (_src, meta) => ({ translated: 1, incomplete: meta.pageIndex === 1, from: 'model', hash: `h${meta.pageIndex}` }) });
  const runner = createJobRunner(deps);
  runner.add(createJob({ ref: 'ext:x', sourceId: 'weeb', rows: [row(1)], keyOf }));
  await until(() => runner.jobs()[0]?.status === 'done');
  expect(progressOf(runner.jobs()[0])).toMatchObject({ done: 1, failed: 1, chaptersDone: 0 });
  expect(calls.filter(c => c.meta.pageIndex === 0)).toHaveLength(1);
  expect(notes.find(([kind]) => kind === 'finished')[1].title).toContain('بنقص');
  expect(runner.jobs()[0].chapters[0].benchmark.target).toBe('incomplete');
});

it('a runner whose shell was torn down stops, and never writes over the queue the next shell continues', async () => {
  const gates = [];
  const { deps, storage, calls } = fakeDeps({ pagesPer: 1, translate: () => new Promise((r) => gates.push(() => r({ translated: 1, from: 'model', saved: true }))) });
  const old = createJobRunner(deps);
  const job = old.add(createJob({ ref: 'ext:x', sourceId: 'weeb', rows: [row(1)], keyOf }));
  await until(() => calls.length === 1);
  old.dispose();
  // القشرة الجديدة تكمل الطابور نفسه، ويحذف المستخدم العمل
  const next = createJobRunner(deps);
  next.cancel(job.id);
  expect(readJobs(storage)).toEqual([]);
  gates[0]();
  await new Promise((r) => setTimeout(r, 30));
  expect(calls).toHaveLength(1);
  expect(readJobs(storage)).toEqual([]);
});

it('a page whose picture did not arrive is tried again by itself, without stopping the others or marking it failed', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    let bad = 2;
    const { deps, calls } = fakeDeps({ pagesPer: 4, translate: (_src, meta) => (meta.pageIndex === 1 && bad-- > 0 ? { error: 'image_fetch_failed' } : { translated: 1, from: 'model' }) });
    const runner = createJobRunner(deps);
    runner.add(createJob({ ref: 'ext:x', sourceId: 'weeb', rows: [row(1)], keyOf }));
    await vi.advanceTimersByTimeAsync(100);
    expect(progressOf(runner.jobs()[0])).toMatchObject({ done: 3, failed: 0 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(runner.jobs()[0].status).toBe('done');
    expect(progressOf(runner.jobs()[0])).toMatchObject({ done: 4, failed: 0, chaptersDone: 1 });
    expect(calls.map((c) => c.meta.pageIndex).sort()).toEqual([0, 1, 1, 1, 2, 3]);
  } finally { vi.useRealTimers(); }
});

describe('a long queue on a real phone', () => {
  it('hours without a connection do not turn pages into failed ones; it continues from the same page', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let online = false;
    vi.stubGlobal('navigator', { get onLine() { return online; } });
    try {
      let asked = 0;
      const { deps } = fakeDeps({ pagesPer: 2, translate: () => (online ? { translated: 1, from: 'model' } : { error: 'offline' }) });
      const image = deps.engine.pageImage;
      deps.engine.pageImage = async (...a) => { asked += 1; if (!online) throw new Error('Failed to fetch'); return image(...a); };
      const runner = createJobRunner(deps);
      runner.add(createJob({ ref: 'ext:x', sourceId: 'weeb', rows: [row(1), row(2)], keyOf }));
      await vi.advanceTimersByTimeAsync(3 * 3_600_000);
      const job = runner.jobs()[0];
      expect(job.status).toBe('running');
      expect(progressOf(job)).toMatchObject({ failed: 0, unreachable: 0 });
      expect(asked).toBe(0);
      online = true;
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      expect(runner.jobs()[0].status).toBe('done');
      expect(progressOf(runner.jobs()[0])).toMatchObject({ done: 4, total: 4, chaptersDone: 2 });
    } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
  });

  it('finished chapters keep their progress and their measurement, not a record for every page', async () => {
    const stages = Object.fromEntries(Array.from({ length: 14 }, (_, i) => [`stage.number.${i}`, 1234 + i]));
    const { deps, storage } = fakeDeps({ pagesPer: 40, translate: () => ({ translated: 1, from: 'model', hash: 'a'.repeat(64), stages }) });
    const runner = createJobRunner(deps);
    runner.add(createJob({ ref: 'ext:x', sourceId: 'weeb', rows: Array.from({ length: 5 }, (_, i) => row(i + 1)), keyOf }));
    await until(() => runner.jobs()[0]?.status === 'done');
    const text = storage.getItem('vantara.translate.jobs');
    expect(text.length).toBeLessThan(200 * 60);
    expect(runner.jobs()[0].chapters[0].benchmark.completed).toBe(40);
  });
});

describe('a whole work, prepared ahead through the same line as the reader', () => {
  /** خط بديل بعقد translate-line.js: كل صفحة تنتهي بعد مهلة، والاختبار يرى كم صفحة في الطريق معًا. */
  const fakeLine = (over = {}) => {
    const seen = { added: [], dropped: [], most: 0 };
    let open = 0;
    const live = new Map();
    return { seen, add(page) {
      seen.added.push(page.key); open += 1; seen.most = Math.max(seen.most, open); live.set(page.key, page);
      setTimeout(async () => {
        await page.load();
        if (!live.has(page.key)) return;
        live.delete(page.key); open -= 1;
        (over.finish ?? ((p) => p.on.text({ hash: 'h', ready: true })))(page);
      }, over.ms ?? 2);
    }, drop(only) { for (const k of [...live.keys()]) if (only(k)) { live.delete(k); open -= 1; seen.dropped.push(k); } } };
  };

  it('many pages are on their way together, in reading order, and bubbles that cover the text finish a page', async () => {
    const { deps } = fakeDeps({ pagesPer: 10 });
    const line = fakeLine();
    const runner = createJobRunner({ ...deps, line });
    runner.add(createJob({ ref: 'ext:x', title: 'X', sourceId: 'weeb', rows: [row(1), row(2), row(3)], keyOf }));
    await until(() => runner.jobs()[0]?.status === 'done');
    expect(progressOf(runner.jobs()[0])).toMatchObject({ done: 30, total: 30, chaptersDone: 3 });
    expect(line.seen.most).toBeGreaterThan(8);
    expect(line.seen.added.slice(0, 10).every((k) => k.includes('#1:'))).toBe(true);
  });

  it('pausing takes its pages out of the line at once, and resuming does not repeat finished ones', async () => {
    const { deps } = fakeDeps({ pagesPer: 40 });
    const line = fakeLine({ ms: 15 });
    const runner = createJobRunner({ ...deps, line });
    const job = runner.add(createJob({ ref: 'ext:x', title: 'X', sourceId: 'weeb', rows: [row(1)], keyOf }));
    await until(() => (runner.jobs()[0].chapters[0].done.length ?? 0) > 5);
    runner.pause(job.id);
    const done = runner.jobs()[0].chapters[0].done.length;
    expect(line.seen.dropped.length).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 60));
    expect(runner.jobs()[0].chapters[0].done.length).toBe(done);
    line.seen.added.length = 0;
    runner.resume(job.id);
    await until(() => runner.jobs()[0]?.status === 'done');
    expect(line.seen.added).toHaveLength(40 - done);
  });

  it('a page whose text could not all be translated is not counted as translated', async () => {
    const { deps } = fakeDeps({ pagesPer: 2 });
    const runner = createJobRunner({ ...deps, line: fakeLine({ finish: (p) => p.on.text({ hash: 'h', ready: p.index === 0 }) }) });
    runner.add(createJob({ ref: 'ext:x', title: 'X', sourceId: 'weeb', rows: [row(1)], keyOf }));
    await until(() => runner.jobs()[0]?.status === 'done');
    expect(progressOf(runner.jobs()[0])).toMatchObject({ done: 1, failed: 1, chaptersDone: 0 });
  });

  it('three thousand chapters: the phone storage holds the queue, a page writes little, and a restart continues', async () => {
    const storage = memoryStorage();
    const written = [];
    const set = storage.setItem;
    storage.setItem = (k, v) => { written.push([k, v.length]); return set(k, v); };
    const rows = Array.from({ length: 3000 }, (_, i) => ({ ...row(i + 1), chapter: { url: `/manga/some-long-work-name/chapter-${i + 1}`, name: `Chapter ${i + 1}`, chapterNumber: i + 1, dateUpload: 1_700_000_000_000, scanlator: '' }, manga: { description: 'x'.repeat(900) } }));
    let clock = 0;
    const { deps } = fakeDeps({ pagesPer: 20 });
    const runner = createJobRunner({ ...deps, storage, line: fakeLine(), now: () => (clock += 400) });
    const job = runner.add(createJob({ ref: 'ext:x', title: 'X', sourceId: 'weeb', rows, keyOf, now: 1 }));
    expect(storage.getItem('vantara.translate.jobs').length).toBeLessThan(900_000);
    written.length = 0;
    await until(() => progressOf(runner.jobs()[0]).done > 60);
    const pages = written.filter(([k]) => k.endsWith('.progress'));
    expect(pages.length).toBeGreaterThan(3);
    expect(written.filter(([k, n]) => k === 'vantara.translate.jobs' && n > 1000).length).toBeLessThan(2);
    expect(Math.max(...pages.map(([, n]) => n))).toBeLessThan(4000);
    runner.dispose();
    const saved = readJobs(storage)[0];
    expect(saved.id).toBe(job.id);
    expect(progressOf(saved).done).toBeGreaterThan(55);
    expect(nextWork(saved).chapter).toBeGreaterThan(0);
    expect(hasJob('ext:x', storage)).toBe(true);
    expect(hasJob('ext:y', storage)).toBe(false);
  });
});
