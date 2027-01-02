import { describe, expect, it } from 'vitest';
import { PERF_LIMIT, clearPerf, formatReport, incompleteReasonTotals, readPerf, recordPerf, stopwatch, summarize } from './translate-perf.js';

const memory = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
};

describe('translation performance log (on the phone)', () => {
  it('keeps the last pages only', () => {
    const storage = memory();
    for (let i = 0; i < PERF_LIMIT + 5; i++) recordPerf({ at: i, total: 1 }, storage);
    const list = readPerf(storage);
    expect(list).toHaveLength(PERF_LIMIT);
    expect(list[0].at).toBe(5);
    clearPerf(storage);
    expect(readPerf(storage)).toEqual([]);
  });

  it('times each stage', async () => {
    let t = 0;
    const clock = stopwatch(() => t);
    t = 5;
    clock.lap('hash');
    await clock.time('luna', async () => {
      await null;
      t = 105;
    });
    expect(clock.stages).toEqual({ hash: 5, luna: 100 });
    expect(clock.total()).toBe(105);
  });

  it('splits textless and text pages, per stage and per chapter, and leaves cached pages out', () => {
    const entries = [
      { at: 1000, chapterKey: 'c1', from: 'model', textless: true, total: 400, stages: { analyze: 380 }, native: { analyze: { stages: { detect: 300 } } } },
      { at: 10000, chapterKey: 'c1', from: 'model', textless: false, translated: 1, total: 9000, stages: { analyze: 5000, luna: 3000 }, native: { render: { stages: { erase: 12, encode: 200 }, counts: { eraseMaskPixels: 100, eraseChangedPixels: 40, fillChangedPixels: 20, reconstructChangedPixels: 10, inpaintMaskPixels: 20, inpaintChangedPixels: 10, eraseRegions: 3, lamaInvocations: 1, eraseE0: 0, eraseE1: 1, eraseE2: 1, eraseE3: 1, outsideMaskChanges: 0 } } } },
      { at: 11000, chapterKey: 'c1', from: 'cache', total: 5 },
      { at: 12000, chapterKey: 'c1', from: 'error', error: 'offline', total: 60000, stages: { analyze: 1000, cacheProbe: 59000 } },
      { at: 13000, chapterKey: 'c1', from: 'repair', error: 'busy', total: 45000, stages: { luna: 45000 } },
    ];
    const s = summarize(entries);
    expect(s).toMatchObject({ pages: 2, cached: 1, errors: 1, repairs: 1, repairErrors: 1 });
    expect(s.errorCodes).toEqual({ offline: 1, busy: 1 });
    expect(s.textless).toMatchObject({ pages: 1, median: 400, stages: { analyze: 380, 'analyze.detect': 300 } });
    expect(s.text.stages).toMatchObject({ luna: 3000, 'render.encode': 200 });
    expect(s.chapters[0]).toMatchObject({ chapterKey: 'c1', pages: 2, wallMs: 10000 - (1000 - 400) });

    const even = summarize([
      { at: 1000, from: 'model', textless: false, total: 1000, stages: {} },
      { at: 3000, from: 'model', textless: false, total: 3000, stages: {} },
    ]);
    expect(even.text.median).toBe(2000);
    const report = formatReport(
      entries,
      { cleanedRegions: 1, perf: { stages: { erase: 12, 'load:lama': 50 }, counts: { eraseMaskPixels: 100, eraseChangedPixels: 45, fillChangedPixels: 25, reconstructChangedPixels: 10, inpaintMaskPixels: 20, inpaintChangedPixels: 10, outsideMaskChanges: 0 } } },
    );
    expect(report).toContain('1 رُسمت');
    expect(report).toContain('1 بلا نص');
    expect(report).toContain('التبييض: قناع 100 بكسل · تغيّر 40% · LaMa 1 نداء على 20% من القناع');
    expect(report).toContain('اختبار التبييض المحلي');
    expect(report).toContain('offline×1');
  });

});

describe('whole chapter acceptance', () => {
  const run = (overrides = {}) => ({
    startedAt: 1000, endedAt: 91000, expectedPages: 100,
    device: { model: 'Galaxy S23 Ultra', physical: true },
    environment: { evidence: 'device', models: 'warm', translationCache: 'fresh', images: 'network', runId: 'measured-run-1', buildSha: 'b'.repeat(40) },
    pageResults: Array.from({ length: 100 }, (_, pageIndex) => ({ pageIndex, hash: pageIndex.toString(16).padStart(64,'0'), outputHash: (pageIndex+100).toString(16).padStart(64,'0'), accepted: true, saved: true, from: 'model', at: 2000 + pageIndex * 890, stages: { luna: 1000 } })),
    quality: { evidence: 'annotated-corpus', runId: 'measured-run-1', buildSha: 'b'.repeat(40), pages: Array.from({ length: 100 }, (_, pageIndex) => ({ pageIndex, hash: pageIndex.toString(16).padStart(64,'0'), outputHash: (pageIndex+100).toString(16).padStart(64,'0') })), detectionRecall: .99, untranslatedEnglishRate: 0, mixedArabicEnglish: 0, noOpWhitening: 0, outsideMaskCorruptions: 0 },
    ...overrides,
  });
  it('measures the complete saved set from request to last save, not overlapping work sum', async () => {
    const { chapterBenchmark } = await import('./translate-perf.js');
    const result = chapterBenchmark(run());
    expect(result).toMatchObject({ completed: 100, failed: 0, wallMs: 90000, target: 'met', stages: { luna: { p50: 1000, p95: 1000 } } });
    expect(chapterBenchmark(run({ pageResults: run().pageResults.reverse() }))).toEqual(result);
  });
  it('does not accept failed, duplicate, out of range or unsaved pages', async () => {
    const { chapterBenchmark } = await import('./translate-perf.js');
    const pages = run().pageResults;
    pages[99] = { ...pages[99], accepted: false, error: 'offline' };
    expect(chapterBenchmark(run({ pageResults: pages }))).toMatchObject({ completed: 99, failed: 1, target: 'incomplete' });
    expect(chapterBenchmark(run({ pageResults: [...pages.slice(0, 99), pages[0], { ...pages[99], pageIndex: 100 }] }))).toMatchObject({ completed: 99, target: 'incomplete' });
    expect(chapterBenchmark(run({ pageResults: pages.map(p => ({ ...p, saved: false })) })).completed).toBe(0);
  });
  it('keeps simulation, cache and absent device evidence out of speed claims', async () => {
    const { chapterBenchmark } = await import('./translate-perf.js');
    expect(chapterBenchmark(run({ device: null })).target).toBe('UNVERIFIED');
    expect(chapterBenchmark(run({ environment: { evidence: 'simulation' } })).target).toBe('UNVERIFIED');
    expect(chapterBenchmark(run({ pageResults: run().pageResults.map(p => ({ ...p, from: 'cache' })) })).target).toBe('cache-only');
    expect(chapterBenchmark(run({ endedAt: 150000 })).target).toBe('not-met');
    expect(chapterBenchmark(run({ endedAt: 90000, pageResults: run().pageResults.map(p => ({ ...p, at: 200000 })) })).target).toBe('UNVERIFIED');
  });
  it('never labels fast output as met without matching complete quality evidence', async () => {
    const { chapterBenchmark } = await import('./translate-perf.js');
    expect(chapterBenchmark(run({ quality: undefined })).target).toBe('UNVERIFIED');
    expect(chapterBenchmark(run({ quality: { ...run().quality, pages: [] } })).target).toBe('UNVERIFIED');
    expect(chapterBenchmark(run({ quality: { ...run().quality, detectionRecall: .70, mixedArabicEnglish: 8, outsideMaskCorruptions: 5 } })).target).toBe('quality-failed');
  });
  it('applies explicit light, mixed and heavy budgets without silently changing the 100s default', async () => {
    const { chapterBenchmark } = await import('./translate-perf.js');
    expect(chapterBenchmark(run({ profile: 'mixed', endedAt: 111000 })).target).toBe('met');
    expect(chapterBenchmark(run({ profile: 'light' })).target).toBe('not-met');
    expect(chapterBenchmark(run({ profile: 'heavy', endedAt: 301001 })).target).toBe('not-met');
    expect(chapterBenchmark(run({ profile: 'invalid' })).target).toBe('UNVERIFIED');
  });
  it('rejects absent provenance, invalid hashes and quality from a different output/build/run', async () => {
    const {chapterBenchmark}=await import('./translate-perf.js');
    expect(chapterBenchmark(run({pageResults:run().pageResults.map(p=>({...p,from:undefined}))})).target).toBe('UNVERIFIED');
    expect(chapterBenchmark(run({pageResults:run().pageResults.map(p=>({...p,hash:'not-a-hash'}))})).target).toBe('incomplete');
    for(const patch of [{buildSha:'c'.repeat(40)},{runId:'other'},{pages:[null]}])
      expect(chapterBenchmark(run({quality:{...run().quality,...patch}})).target).toBe('UNVERIFIED');
    expect(chapterBenchmark(run({quality:{...run().quality,pages:run().quality.pages.map(p=>({...p,outputHash:'d'.repeat(64)}))}})).target).toBe('UNVERIFIED');
    expect(chapterBenchmark(run({profile:'constructor'})).target).toBe('UNVERIFIED');
  });
});

it('uses the independent 100-second target without counting a 110-second chapter as met',async()=> {
 const {chapterBenchmark}=await import('./translate-perf.js');
 const results=Array.from({length:100},(_,pageIndex)=>({pageIndex,hash:pageIndex.toString(16).padStart(64,'0'),accepted:true,saved:true,from:'model',at:110000}));
 expect(chapterBenchmark({startedAt:0,endedAt:110000,expectedPages:100,pageResults:results,device:{physical:true,model:'S23 Ultra'},environment:{evidence:'device',models:'warm',translationCache:'fresh',images:'local'}}).target).toBe('not-met');
});


it('reports only the latest run, dedupes retries, and never calls partial pages successful', () => {
  const entries = [
    { at: 1000, runId: 'old-run', chapterKey: 'c', pageIndex: 0, from: 'model', incomplete: false, textless: false, total: 100, stages: {} },
    { at: 5000, runId: 'new-run', chapterKey: 'c', pageIndex: 0, from: 'model', incomplete: true, textless: false, total: 500, stages: {} },
    { at: 6000, runId: 'new-run', chapterKey: 'c', pageIndex: 0, from: 'model', incomplete: false, textless: false, total: 100, stages: {} },
    { at: 7000, runId: 'new-run', chapterKey: 'c', pageIndex: 1, from: 'model', incomplete: true, textless: false, total: 200, stages: {} },
    { at: 7100, runId: 'new-run', chapterKey: 'c', pageIndex: 1, from: 'repair', accepted: true, incomplete: false, textless: false, total: 80, stages: {} },
    { at: 7200, runId: 'new-run', chapterKey: 'c', pageIndex: 9, from: 'error', error: 'timeout', total: 20, stages: {} },
    { at: 7250, runId: 'new-run', chapterKey: 'c', pageIndex: 9, from: 'error', error: 'timeout', total: 20, stages: {} },
  ];
  const s = summarize(entries);
  expect(s).toMatchObject({ pages: 2, complete: 2, partial: 0, errors: 1, repairs: 1 });
  expect(s.chapters).toEqual([{ chapterKey: 'c', pages: 2, wallMs: 1200, workMs: 180 }]);
  const report = formatReport(entries);
  expect(report).not.toContain('ناقصة');
  expect(report).toContain('صفحات فشلت: 1 · timeout×1');
});

describe('partial pages', () => {
  const page = (i, extra = {}) => ({
    at: 1000 * (i + 1), runId: 'v3', chapterKey: 'c', pageIndex: i, from: 'model', textless: false, total: 1000,
    stages: { cacheProbe: 300 }, ...extra,
  });

  it('explains why pages are partial instead of only counting them', () => {
    const entries = [
      page(0, { incomplete: true, incompleteReasons: { residualLatin: 2, unanswered: 1 } }),
      page(1, { incomplete: true, incompleteReasons: { residualLatin: 1 } }),
      page(2, { incomplete: false }),
    ];
    expect(incompleteReasonTotals(entries)).toEqual({ residualLatin: 3, unanswered: 1 });
    expect(formatReport(entries)).toContain('أسباب الناقصة: residualLatin×3 · unanswered×1');
  });
});

it('the log of old pages keeps its timings without the per-page traces, so it never fills the phone storage', () => {
  const m = new Map();
  const storage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  const trace = Array.from({ length: 16 }, (_, i) => ({ at: 1_760_000_000_000 + i, event: 'native-granted', page: { chapterKey: 'ext:manga|some-work#n:12', pageIndex: i, via: 'reader' }, stage: 'aheadAnalyze', lane: 'analyze' }));
  for (let i = 0; i < PERF_LIMIT; i++) recordPerf({ at: i, from: 'model', chapterKey: 'c', pageIndex: i, total: 1000 + i, stages: { hash: 3 }, native: { render: { counts: {} } }, queueTrace: { events: trace }, nativeTrace: trace, capacity: { grade: 0 } }, storage);
  const list = readPerf(storage);
  expect(list).toHaveLength(PERF_LIMIT);
  expect(list[0]).toMatchObject({ total: 1000, stages: { hash: 3 } });
  expect(list.at(-1).nativeTrace).toHaveLength(16);
  expect([...m.values()][0].length).toBeLessThan(420_000);
});

it('the report says how soon Arabic was over the page, and how long the text of the whole chapter took', async () => {
  const { quickText } = await import('./translate-perf.js');
  const at = 1_000_000;
  const entries = Array.from({ length: 10 }, (_, i) => ({ at: at + (i + 1) * 700, from: 'quick', runId: 'r', chapterKey: 'c1', pageIndex: i, regions: 7, bubbles: 6, waitForFinal: 1, firstBubbleMs: 1500 + i, allBubblesMs: (i + 1) * 700, stages: { quick: 500, luna: 900 } }));
  expect(quickText(entries)).toMatchObject({ pages: 10, regions: 70, bubbles: 60, waitForFinal: 10, deviceMs: 500, chapterPages: 10, chapterMs: 7000 });
  expect(quickText([])).toBe(null);
  const text = formatReport(entries);
  expect(text).toContain('أول فقاعة 1.5');
  expect(text).toContain('نص الفصل كله: 7.00 ث لـ10 صفحة');
});

it('says what the owner needs from one copy: how long it ran, where the time went, and what became of every final image', () => {
  const at = 1_000_000;
  const quick = (i, over = {}) => ({ at: at + 5000 + i * 700, from: 'quick', runId: 'r', chapterKey: 'c', pageIndex: i, regions: 5, bubbles: 5, waitForFinal: 0, firstBubbleMs: 3000, allBubblesMs: 4000, firstAt: at + 3200 + i * 700, stages: { image: 800, turn: 400, quick: 1000, luna: 11_000 }, native: { quick: { thermal: 2, heapMb: 80 }, luna: { clientBatchWaitMs: 1300, firstRegionMs: 900, roundTripMs: 9700, inFlight: 4, pagesPerBatch: 5 } }, ...over });
  const page = (i, over = {}) => ({ at: at + 20_000 + i, from: 'model', runId: 'r', chapterKey: 'c', pageIndex: i, textless: false, incomplete: false, translated: 5, regions: 5, total: 2000, stages: { quick: 1000, render: 900 }, native: { render: { thermal: 2, counts: {} } }, ...over });
  const report = formatReport([
    { at, from: 'open', runId: 'r', chapterKey: 'c', pageIndex: 0, pages: 200 },
    ...[0, 1, 2, 3].map((i) => quick(i)), page(0), page(1),
    { ...page(7, { textless: true, translated: 0, stages: { quick: 700 } }) },
    { ...page(8, { translated: 0, unread: 2, stages: { quick: 900, analyze: 1500 } }) },
    { at: at + 21_000, from: 'draw', step: 'render', error: 'timeout', runId: 'r', chapterKey: 'c', pageIndex: 2 },
  ], null, { version: '0.0.3898', key: 'device', now: at + 62_700 });
  for (const line of ['النسخة 0.0.3898 · المفتاح: هذا الجهاز', 'نُسخ بعد 62.7 ث من فتح الفصل (200 صفحة، بدأت من 1)', 'الصفحة التي فتحت عليها: أول عربي بعد 3.20 ث', 'منها: قبل أن تُطلب 0.20 ث · تنزيل 0.80 ث · دور الجهاز 0.40 ث · كشف وقراءة 1.00 ث · طابورنا إلى Luna 1.30 ث · OpenAI حتى أول فقاعة 0.90 ث',
    'طابورنا إلى Luna 1.30 ث · OpenAI حتى أول فقاعة 0.90 ث · وحتى اكتمال الرد 9.70 ث', 'الصورة النهائية: 2 رُسمت · 2 تُقرأ من طبقتها', 'محاولات رسم فشلت: render:timeout×1',
    'نص لم يقرأه الجهاز وبقي أصله: 2 في صفحات 9', 'عمل الجهاز: كشف وقراءة 5.60 ث · قراءة ثانية 1.50 ث · رسم 1.80 ث', 'الجوال: دافئ (2)', 'صفحة 3: تُقرأ من طبقتها', 'صفحة 9: بقيت بأصلها']) expect(report).toContain(line);
  for (const old of ['RT-DETR', 'أطلس', '/فقاعة', 'fullRes', 'Fast']) expect(report).not.toContain(old);
});
