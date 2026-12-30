import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';

// الغطاء نفسه في reader-cover.test.js وعلى صفحة حقيقية في translate-view.mjs: هنا يصل فورًا، ومنطقة بلا أسطر داخلها غير معروف
vi.mock('./reader-cover.js', async (original) => ({ ...await original(), coverPath: ({ lines }) => ({ then: (fn) => fn(lines ? 'M0 0H9V9H0Z' : null) }) }));
const { hiddenIn, layerOf, paintLayer } = await import('./reader-bubbles.js');
const { PACKS } = await import('../lib/lettering-packs.js');
/** عرض ثابت لكل حرف: الشكل الحقيقي في tools/ui-qa/translate-view.mjs، والتنضيد نفسه عند صاحبه (lettering.js). */
const measure = (word) => word.length * 50;
const until = async (check, ms = 2500) => { const end = Date.now() + ms; while (!check() && Date.now() < end) await new Promise((r) => setTimeout(r, 5)); return check(); };

describe('the layer over the page', () => {
  let frame;
  let img;
  beforeEach(async () => {
    const { document } = parseHTML('<html><body><div class="rd-page"><img></div></body></html>');
    vi.stubGlobal('document', document);
    document.fonts = { add() {} };
    vi.stubGlobal('FontFace', class { load() { return Promise.resolve(this); } });
    const make = document.createElement.bind(document);
    document.createElement = (tag) => (tag === 'canvas' ? { getContext: () => ({ measureText: (w) => ({ width: measure(w) }) }) } : make(tag));
    frame = document.querySelector('.rd-page');
    img = frame.querySelector('img');
    Object.assign(img, { naturalWidth: 800, naturalHeight: 1200 });
    // الخطوط تصل مرة: ما بعدها يرسم فورًا
    let ready = false;
    if (!paintLayer(frame, img, state({ a: say('خط') }), () => { ready = true; })) await until(() => ready);
    layerOf(frame)?.remove();
  });
  afterEach(() => vi.unstubAllGlobals());
  const region = (id, over = {}) => ({ id, box: [100, 100, 300, 160], lines: [[100, 100, 300, 160]], area: [80, 80, 320, 180], shape: 'rect', flat: true, fill: '#fafafa', ink: '#101010', glyphHeight: 20, ...over });
  const state = (arabic, over = {}) => ({ hash: 'page-a', pack: 'murim', width: 800, height: 1200, regions: [region('a'), region('b', { box: [400, 600, 600, 660], area: [380, 580, 620, 680] }), region('art', { flat: false })], arabic, ...over });
  const say = (arabic, kind = 'speech') => ({ arabic, kind });
  const said = (g) => g.getAttribute('aria-label');
  const texts = () => [...layerOf(frame).querySelectorAll('.rd-tl-texts > g')];

  it('a bubble covers its English only together with its Arabic; the others keep their original', () => {
    expect(paintLayer(frame, img, state({ a: say('أهلًا بك') }))).toBe(1);
    expect(layerOf(frame).querySelectorAll('.rd-tl-covers > *')).toHaveLength(1);
    expect(texts().map(said)).toEqual(['أهلًا بك']);
    expect(layerOf(frame).getAttribute('viewBox')).toBe('0 0 800 1200');
  });

  it('a bubble whose inside is not known keeps its English, and the page says it still waits for its final image', () => {
    expect(paintLayer(frame, img, state({ a: say('أهلًا'), b: say('الثاني') }, { regions: [region('a', { lines: undefined }), region('b')] }))).toBe(1);
    expect(texts().map(said)).toEqual(['الثاني']);
    expect(layerOf(frame).querySelectorAll('.rd-tl-covers > *')).toHaveLength(1);
    expect(hiddenIn(frame)).toBe(1);
  });

  it('a see-through bubble is covered with what lies under its letters, clipped to its lines, never with a flat patch', () => {
    const glass = region('a', { cover: { box: [90, 90, 310, 170], image: 'data:image/jpeg;base64,AA' } });
    expect(paintLayer(frame, img, state({ a: say('أهلًا') }, { regions: [glass] }))).toBe(1);
    const covers = layerOf(frame).querySelector('.rd-tl-covers');
    const picture = covers.querySelector('image');
    expect(['href', 'x', 'y', 'width', 'height', 'preserveAspectRatio'].map((k) => picture.getAttribute(k))).toEqual(['data:image/jpeg;base64,AA', '90', '90', '220', '80', 'none']);
    const clip = covers.querySelector('clipPath');
    expect(picture.getAttribute('clip-path')).toBe(`url(#${clip.getAttribute('id')})`);
    expect(clip.querySelector('path').getAttribute('d')).toBe('M96 96H304V164H96Z');
    expect(covers.querySelectorAll('path[fill]')).toHaveLength(0);
  });

  it('two halves of a cut bubble leave together when the whole one replaces them: never both', () => {
    paintLayer(frame, img, state({ a: say('نصف الجملة'), b: say('الثاني') }));
    paintLayer(frame, img, state({ whole: say('الجملة كاملة'), b: say('الثاني') }, { regions: [region('whole'), region('b')] }));
    expect(texts().map(said).sort()).toEqual(['الثاني', 'الجملة كاملة'].sort());
    expect(layerOf(frame).querySelectorAll('.rd-tl-covers > *')).toHaveLength(2);
  });

  it('text over art, sound effects and credits stay as drawn', () => {
    expect(paintLayer(frame, img, state({ a: say('بوم', 'sfx'), b: say(null, 'sign'), art: say('فوق الرسم') }))).toBe(0);
  });

  it('a corrected translation replaces its own bubble and nothing else', () => {
    paintLayer(frame, img, state({ a: say('الأول'), b: say('الثاني') }));
    const second = texts().find((g) => g.dataset.id === 'b');
    paintLayer(frame, img, state({ a: say('المصحح'), b: say('الثاني') }));
    expect(texts().map(said).sort()).toEqual(['الثاني', 'المصحح']);
    expect(texts().find((g) => g.dataset.id === 'b')).toBe(second);
  });

  it('the same words come back with a recipe for a rare moment: the bubble takes it, the others are not touched', () => {
    paintLayer(frame, img, state({ a: say('سأكسر عائلتك'), b: say('الثاني') }));
    const [plain, other] = [texts().find((g) => g.dataset.id === 'a'), texts().find((g) => g.dataset.id === 'b')];
    paintLayer(frame, img, state({ a: { ...say('سأكسر عائلتك'), recipe: { why: 'تحدي', ink: ['#c1121f'], fx: [], edge: 'clean' } }, b: say('الثاني') }));
    const now = texts().find((g) => g.dataset.id === 'a');
    expect(now).not.toBe(plain);
    expect(now.outerHTML.toLowerCase()).toContain('#c1121f');
    expect(texts().find((g) => g.dataset.id === 'b')).toBe(other);
  });

  it('the voice of the bubble arrives with its Arabic: a thought waits for its own face, then takes it alone', async () => {
    paintLayer(frame, img, state({ a: say('لماذا أنا؟'), b: say('الثاني') }));
    const [a, b] = ['a', 'b'].map((id) => texts().find((g) => g.dataset.id === id));
    let again = 0;
    const thinking = state({ a: say('لماذا أنا؟', 'thought'), b: say('الثاني') });
    expect(paintLayer(frame, img, thinking, () => { again += 1; })).toBe(2); // تُقرأ بمتن الحزمة وهي تنتظر
    expect(texts().find((g) => g.dataset.id === 'a')).not.toBe(a);
    expect(await until(() => again > 0)).toBe(true);
    const waiting = texts().find((g) => g.dataset.id === 'a');
    paintLayer(frame, img, thinking);
    expect(texts().find((g) => g.dataset.id === 'a')).not.toBe(waiting);
    expect(texts().find((g) => g.dataset.id === 'b')).toBe(b);
  });

  it('ink is pressed on the phone only for a rare effect, with the bubble already readable; colour alone asks for nothing', async () => {
    const asked = [];
    let answer;
    vi.stubGlobal('Capacitor', { convertFileSrc: (p) => `file:${p}`, Plugins: { Translation: { letterArt: (input) => { asked.push(input); return new Promise((r) => { answer = r; }); } } } });
    const recipe = (over) => ({ why: 'تحدي', weight: 'heavy', ink: ['#c1121f'], flow: 'down', edge: 'clean', fx: [], grow: null, hit: null, lean: 0, rise: 0, ...over });
    paintLayer(frame, img, state({ a: { ...say('سأكسر عائلتك'), recipe: recipe() } }));
    await new Promise((r) => setTimeout(r, 5));
    expect(asked).toHaveLength(0);
    const drip = recipe({ fx: [{ k: 'drip', amt: 0.4 }] });
    paintLayer(frame, img, state({ a: { ...say('سأكسر عائلتك'), mood: 'calm', recipe: drip } }));
    expect(texts().map(said)).toEqual(['سأكسر عائلتك']);
    await until(() => asked.length > 0);
    expect(asked).toEqual([expect.objectContaining({ arabic: 'سأكسر عائلتك', recipe: drip, pack: 'murim', pageWidth: 800 })]);
    answer({ image: '/ink.webp', x: 90, y: 90, width: 220, height: 80 });
    expect(await until(() => layerOf(frame).querySelector('image')?.getAttribute('href') === 'file:/ink.webp')).toBe(true);
  });

  it('nothing is covered before the lettering of the pack arrives; a mood face is swapped in when it comes', async () => {
    let again = 0;
    const angry = state({ a: { ...say('سأقتلك'), mood: 'rage' } }, { pack: 'horror' });
    expect(paintLayer(frame, img, angry, () => { again += 1; })).toBe(0);
    expect(layerOf(frame).querySelectorAll('.rd-tl-covers > *')).toHaveLength(0); // لا تبييض بلا عربي
    expect(await until(() => again > 0)).toBe(true);
    again = 0;
    expect(paintLayer(frame, img, angry, () => { again += 1; })).toBe(1);
    const plain = texts()[0];
    expect(await until(() => again > 0)).toBe(true);
    expect(paintLayer(frame, img, angry)).toBe(1);
    expect(texts()[0]).not.toBe(plain);
    expect(texts()[0].outerHTML).toContain(`VT-${PACKS.horror.rage}`);
  });

  it('never over another page: a different picture in the frame, or another page of the same size', () => {
    paintLayer(frame, img, state({ a: say('أهلًا') }));
    Object.assign(img, { naturalWidth: 800, naturalHeight: 3000 });
    expect(paintLayer(frame, img, state({ a: say('أهلًا') }))).toBe(0);
    expect(layerOf(frame)).toBe(null);
    Object.assign(img, { naturalHeight: 1200 });
    paintLayer(frame, img, state({ a: say('أهلًا') }));
    paintLayer(frame, img, state({ b: say('غيرها') }, { hash: 'page-b' }));
    expect(texts().map(said)).toEqual(['غيرها']);
  });
});
