// يُشغَّل داخل WebView الحقيقي (page.evaluate): خط الترجمة الحقيقي بجهاز ومترجم بديلين، والفقاعة مقطوعة بين صورتين.

/** رد الصفحة السفلى أبطأ من مهلة انتظارها. هل بقي التطبيق حيًا (نبض، ولمسة، وإطارات) ووصلت الجملة للصفحتين؟ */
export async function slowSeam() {
  const { createPageLine } = await import('/lib/translate-line.js');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), at = (path) => Number(/(\d+)\.jpg/.exec(path)[1]);
  const region = (id, over = {}) => ({ id, source: `TEXT ${id}`, kind: 'speech', status: 'pending', box: [10, 10, 90, 40], area: [5, 5, 95, 45], shape: 'rect', flat: true, fill: '#ffffff', ink: '#000000', glyphHeight: 12, ...over });
  const whole = region('whole', { shared: true, source: 'THIS WAS NEVER ABOUT JUSTICE.', lines: [[10, 0, 90, 20]] });
  const line = createPageLine({
    engine: {
      quickPage: async ({ path, pageHash }) => ({ pageHash, width: 100, height: 200, textless: false, perf: {}, edges: at(path) ? { top: true, bottom: false } : { top: false, bottom: true },
        regions: at(path) ? [region('half-2', { edge: 'top' }), region('b')] : [region('a'), region('half-1', { edge: 'bottom' })] }),
      quickSeam: async () => { await wait(700); return { changed: true, shared: ['whole'], above: { regions: [region('a'), whole] }, below: { regions: [whole, region('b')] } }; },
      quickEyes: async () => ({ regions: [] }), analyzePage: () => new Promise(() => {}), renderPage: () => new Promise(() => {}), eyes: false,
    },
    ask: async (_sync, page) => { if (page.pageIndex === 1) await wait(700); return { status: 200, body: { engine: 'fixture', regions: page.regions.map((r) => ({ id: r.id, source: r.source, kind: 'speech', arabic: `عربي ${r.id}` })) } }; },
    hashOf: async (src) => `journey-${Date.now()}-${at(src)}`, capacity: null, seamWait: 150, reviewing: () => false, record: () => {}, note: () => {},
  });
  const seen = [null, null];
  line.focus('journey-seam', 0);
  const began = performance.now();
  let beats = 0, frames = 0, longest = 0, last = began;
  const beat = setInterval(() => { const t = performance.now(); longest = Math.max(longest, t - last); last = t; beats += 1; }, 20);
  const paint = () => { frames += 1; if (performance.now() - began < 5000) requestAnimationFrame(paint); };
  requestAnimationFrame(paint);
  for (const i of [0, 1]) line.add({ key: `journey-seam#${i}`, chapterKey: 'journey-seam', index: i, sync: {}, meta: { seriesRef: 'ext:journey', sourceId: 'journey', chapterKey: 'journey-seam', pageIndex: i, pageCount: 9, sourceLang: 'en' },
    load: async () => `${location.origin}/_capacitor_file_/journey/${i}.jpg`, on: { bubbles: (s) => { seen[i] = s; }, final: () => {}, text: () => {}, fail: (c) => { seen[i] = { fail: c }; } } });
  const both = () => seen.every((s) => s?.arabic?.whole?.arabic);
  while (!both() && performance.now() - began < 5000) await wait(50);
  clearInterval(beat);
  line.drop(() => true);
  return { both: both(), ms: Math.round(performance.now() - began), beats, frames, longest: Math.round(longest), fail: seen.map((s) => s?.fail ?? null) };
}
