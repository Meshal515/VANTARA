import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseHTML } from 'linkedom';
import { letterBubble, letterSvg, polish, kashidaAt, packs, packFor, packId, roomFor, MOODS, lookOf, recipeOf, contrast, heardIn, voiceOf } from './lettering.js';
import { FACES, PACKS, GENRES, CALM, FALLBACK, DIALOGUE_FACES } from './lettering-packs.js';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
/** عرض حتمي بلا متصفح: كل حرف بعرض ثابت من رمزه، والكشيدة بعرضها في الوجه. النظير نفسه في TypesetterParityTest. */
export const fake = (word, face) => {
  let w = 0;
  for (const c of word) w += c === 'ـ' ? FACES[face].tatweel : /[\u064b-\u0652\u0670]/.test(c) ? 0 : 0.28 + (c.codePointAt(0) % 7) * 0.05;
  const marks = /[\u064b-\u0652\u0670]/.test(word); const tall = /[أإآؤئ]/.test(word);
  return word === '\u00a0' ? { w, up: 0, down: 0 } : { w, up: marks ? 1.25 : tall ? 0.95 : /[ابتثدذرزسشصضطظعغفقكلمنهويىةء]/.test(word) ? 0.72 : 0.4, down: /[جحخعغيرزنسشصضقلم]/.test(word) ? 0.48 : 0.1 };
};
const area = (cx, cy, w, h, shape = 'ellipse', step = 4) => {
  const n = Math.floor(h / step);
  return { cx, cy, top: Math.round(cy - h / 2), step, half: Array.from({ length: n }, (_, i) => { const t = Math.abs(((i + 0.5) / n) * 2 - 1); return Math.round((w / 2) * (shape === 'ellipse' ? Math.sqrt(1 - t * t) : 1)); }) };
};
const style = (over = {}) => ({ role: 'speech', size: 44, fill: '#111111', stroke: null, glow: null, slant: 0, rotate: 0, weight: 700, paper: '#ffffff', flat: true, align: 'center', rows: area(540, 600, 420, 280), ...over });
const set = (text, over = {}, opts = {}) => letterBubble({ style: style(over) }, text, { pageWidth: 1080, pack: 'hunter', ...opts }, fake);
const texts = {
  short: 'أعلم.',
  talk: 'لكن لا يمكنني السماح لكم بالمجيء معي هذه المرة.',
  long: 'ربما آل منصب زعيم التحالف إلى كانغسونغ، لكن صعود غومونريونغ أقوى أسياد الموريم يعني أن سلطة أي أحد سواه لن تُقبل بسهولة.',
  shout: 'هذا هراءٌ مقيت!!',
  vocal: 'أُقسِمُ أنّي سأُحطِّمُ كلَّ ما تُحبُّه أيُّها المغرورُ.',
  mixed: 'مستواك الآن 42، والهدف HP 100.',
};

describe('النص العربي قبل أن يُنضّد', () => {
  it('علامات عربية ملتصقة بما قبلها، ونقاط ثلاث حرف واحد، ولا كشيدة من خارجنا', () => {
    expect(polish('مرحبا , كيف حالك ?')).toBe('مرحبا، كيف حالك؟');
    expect(polish('أبي ... عد')).toBe('أبي… عد');
    expect(polish('ماذا !?')).toBe('ماذا؟!');
    expect(polish('السـلام عليـــكم')).toBe('السلام عليكم');
    expect(polish('عشرة آلاف 10,000')).toBe('عشرة آلاف 10,000');
    expect(polish('« نعم »')).toBe('«نعم»');
    expect(polish('لقب \n اسم')).toBe('لقب\nاسم');
  });
});

describe('الكشيدة: أين تُمد الكلمة وأين لا', () => {
  const put = (w) => { const k = kashidaAt(w); return k && w.slice(0, k.at) + 'ـ' + w.slice(k.at); };
  it('قبل آخر حرف متصل، وبعد السين والصاد أولى', () => {
    expect(put('الفريسة')).toBe('الفريسـة');
    expect(put('الفتيين')).toBe('الفتييـن');
    expect(put('الشياطين')).toBe('الشياطيـن');
  });
  it('لا تكسر لام ألف ولا اللفظ ولا القصير ولا ما لا يتصل', () => {
    for (const w of ['في', 'لا', 'كلا', 'قفصه.', 'لدينا؟', 'الله', 'لله', 'هو', 'دار', 'أورد', 'HP', '42', 'إلا']) expect(put(w), w).toBeNull();
  });
  it('لا تسبق حركةً لحرفها', () => { expect(put('القصَر')).toBe('القصَـر'); });
});

describe('التنضيد داخل الفقاعة', () => {
  /** حبر كل كلمة (صعود حروفها وحركاتها ونزولها، لا طول الألف) داخل المساحة وهامش أمانها. */
  const inside = (plan, rows) => plan.lines.every((l) => l.words.every((w) => {
    const m = fake(w.text, w.family.slice(3)); const ease = plan.size * 0.1 + 1; const top = w.y - m.up * w.size; const low = w.y + m.down * w.size; const end = rows.top + rows.half.length * rows.step;
    if (top < rows.top - ease || low > end + ease) return false;
    for (let y = Math.max(rows.top, top); y < Math.min(end, low); y += 2) if (Math.abs(w.x - rows.cx) + (m.w * w.size) / 2 > rows.half[Math.floor((y - rows.top) / rows.step)] + ease) return false;
    return true;
  }));
  it('كل سطر داخل حدود الفقاعة في البيضاوي والمستطيل، بكل نبرة وحزمة', () => {
    for (const shape of ['ellipse', 'rect']) for (const { id } of packs) for (const mood of [...MOODS, 'مجهول']) for (const text of Object.values(texts)) {
      const rows = area(540, 600, 440, 320, shape);
      const plan = set(text, { rows }, { pack: id, mood, emphasis: [text.split(' ')[1] ?? text] });
      expect(plan, `${id} ${mood} ${text}`).not.toBeNull();
      expect(inside(plan, rows), `${id} ${mood} ${text}`).toBe(true);
    }
  });
  it('عرض كل كلمة هو عرضها بخطها هي، ولو مُدّت كلمة مشدودة وجهها غير وجه السطر', () => {
    const pulled = new Set();
    for (const { id } of packs) for (const mood of [null, 'calm', 'angry', 'vow', 'shout', 'inhuman', 'epic', 'lord', 'memory']) for (const shape of ['ellipse', 'rect']) for (const w of [260, 280, 300, 320, 340, 360, 380, 400, 420, 440, 460, 500]) for (const [text, n] of [['لا يمكنني السماح لكم بالمجيء معي هذه المرة.', 1], ['لا يمكنني السماح لكم بالمجيء معي هذه المرة.', 4], ['لن أسامحكم أبدًا يا رجال التحالف.', 1], ['سأنتقم منكم جميعًا ولو بعد حين.', 0], [texts.long, 1], [texts.long, 4]]) {
      const p = set(text, { rows: area(300, 200, w, 320, shape) }, { pack: id, mood, emphasis: [text.split(' ')[n]] });
      for (const l of p?.lines ?? []) { let sum = 0; for (const w of l.words) { sum += fake(w.text, w.family.slice(3)).w * w.size; if (w.text.includes('ـ') && w.family !== l.family) pulled.add(id); } const face = l.family.slice(3); expect(Math.abs(sum + (l.words.length - 1) * fake('\u00a0', face).w * FACES[face].gap * l.size - l.width), `${id} ${mood} ${l.text}`).toBeLessThan(0.01); }
    }
    // حزمة لا يتساوى وزناها في عرض المدّة هي التي تكشف الخلط
    const uneven = packs.filter(({ id }) => { const f = FACES[PACKS[id].speech]; return f.bold && FACES[f.bold].tatweel !== f.tatweel; }).map((p) => p.id);
    expect(uneven.some((id) => pulled.has(id)), [...pulled].join()).toBe(true);
  });
  it('سطر لا يلمس حبره ما تحته ولو صعدت الكلمة أو كثرت حركاتها', () => {
    for (const { id } of packs) for (const text of [texts.vocal, texts.long]) for (const p of [set(text, { rows: area(540, 600, 460, 420) }, { pack: id })]) for (let i = 1; i < p.lines.length; i++) for (const a of p.lines[i - 1].words) for (const b of p.lines[i].words) {
      const m = fake(a.text, a.family.slice(3)); const n = fake(b.text, b.family.slice(3)); if (Math.abs(a.x - b.x) >= (m.w * a.size + n.w * b.size) / 2) continue;
      expect(b.y - a.y, `${id} ${a.text} / ${b.text}`).toBeGreaterThanOrEqual((m.down * a.size + n.up * b.size) * 0.85 - 0.01);
    }
  });
  it('الأسطر متوازنة بلا كلمة يتيمة ولا سطر ينتهي بحرف جر حين يوجد بديل', () => {
    const plan = set(texts.talk);
    const words = plan.lines.map((l) => l.text.split(' ').length);
    expect(Math.min(...words)).toBeGreaterThan(1);
    expect(plan.lines.some((l) => /(^| )(لا|في|من|على|هذه)$/.test(l.text))).toBe(false);
  });
  // المراجع الـ13: القصيرة تأخذ راحتها، والأحجام تبقى متقاربة. كان الحجم واحدًا حرفيًا فبدت القصيرة ضائعة في فقاعتها
  // كان السقف ثلثًا، وفوق الرسم لا تكبر. عمل الفريق المحترف على الصفحة نفسها أكبر من عملنا مرة ونصفًا (المالك، 2 يناير 2027)
  it('الجملة القصيرة تكبر في فقاعة واسعة حتى النصف، ولا يصغر الحوار عن متن الصفحة ما دام يدخل', () => {
    const base = set(texts.talk, { rows: area(540, 600, 360, 220) }); const body = 40 * FACES.marhey.scale;
    for (const { id } of packs) { const p = set('والآن ماذا؟', { size: 40, rows: area(300, 900, 400, 280) }, { pack: id }); const own = 40 * FACES[PACKS[id].speech].scale;
      expect(p.size / own, id).toBeGreaterThan(1.2); expect(p.size / own, id).toBeLessThanOrEqual(1.5 + 1e-9);
      expect((p.box[2] - p.box[0]) / 400, id).toBeLessThan(0.84); }
    expect(base.size).toBeGreaterThan(body * 0.7);
    // همس الأصل لا يكبر، وفقاعة منقوشة تتسع كالبيضاء
    expect(set('والآن ماذا؟', { size: 40, rows: area(300, 900, 400, 280), flat: false }).size).toBeGreaterThan(body * 1.2);
    for (const over of [{ role: 'whisper' }]) expect(set('والآن ماذا؟', { size: 40, rows: area(300, 900, 400, 280), ...over }).size).toBeCloseTo(body, 6);
  });
  // المالك (العقد 7): «خطوط صغيرة جدًا». الحد المريح 10.5 بكسل على شاشة 360، ودونه الجملة ضيقة وتُعلَّم لتُصاغ أقصر
  it('الحوار الذي يدخل لا ينزل عن 10.5 بكسل على شاشة 360، والذي لا يدخل يُعلَّم', () => {
    const dp = (p) => (p.size / FACES[p.family.slice(3)].scale / 1080) * 360;
    for (const { id } of packs) { const p = set(texts.long, { rows: area(540, 600, 520, 420) }, { pack: id }); expect(p.cramped, id).toBe(false); expect(dp(p), id).toBeGreaterThanOrEqual(10.4); }
    const tight = set(texts.long, { rows: area(540, 600, 260, 200) });
    expect(tight.cramped).toBe(true); expect(dp(tight)).toBeLessThan(10.5);
  });
  // لقطة المالك (1 يناير 2027): حجم مقترح أكبر من الفقاعة بكثير قفز من آخر درجة إلى أصغر حجم، فصغر الكلام في فقاعة واسعة
  it('حجم مقترح مبالغ فيه ينزل إلى ما يملأ الفقاعة، لا إلى أصغر حجم', () => {
    const rows = area(540, 600, 420, 280); const fair = set(texts.talk, { rows, flat: false });
    for (const size of [160, 300, 600, 1000]) { const p = set(texts.talk, { rows, size, flat: false }); expect(p.size, String(size)).toBeGreaterThanOrEqual(fair.size * 0.9); expect(p.cramped, String(size)).toBe(false); }
  });
  it('الطول الذي تعطيه roomFor يدخل مقروءًا، وضعفه لا يدخل', () => {
    const word = 'كلام '; const say = (n) => word.repeat(Math.ceil(n / 5)).slice(0, n).trim();
    for (const { id } of packs) for (const [w, h] of [[200, 160], [260, 220], [150, 300], [420, 180], [520, 420]]) for (const shape of ['ellipse', 'rect']) {
      const s = style({ rows: area(540, 600, w, h, shape) }); const room = roomFor({ style: s }, { pageWidth: 1080, pack: id });
      expect(Number.isInteger(room), `${id} ${w}`).toBe(true);
      const over = letterBubble({ style: s }, say(room * 2), { pageWidth: 1080, pack: id }, (t, f) => ({ ...fake(t, f), w: [...t].length * FACES[f].avg }));
      expect(!over || over.cramped, `${id} ${w}×${h} ${room}`).toBe(true);
      const fit = letterBubble({ style: s }, say(Math.floor(room * 0.8)), { pageWidth: 1080, pack: id }, (t, f) => ({ ...fake(t, f), w: [...t].length * FACES[f].avg }));
      expect(fit && !fit.cramped, `${id} ${w}×${h} ${room} يدخل`).toBe(true);
    }
    expect(roomFor({}, { pageWidth: 1080 })).toBeNull();
  });
  it('صوت خطه أعرض من مكانه يعود إلى خط الحوار بدل أن يصغر', () => {
const p = letterBubble({ style: style({ rows: area(540, 600, 84, 90) }) }, 'تا-دا!', { pageWidth: 1080, pack: 'hunter', mood: 'playful' }, (t, f) => ({ ...fake(t, f), w: [...t].length * FACES[f].avg }));
    expect(p.family).toBe('VT-marhey'); expect(p.cramped).toBe(false);
  });
  it('النص الطويل يصغر حتى حد مقروء، ثم يبقى الأصل ولا يُرسم ما لا يُقرأ', () => {
    const rows = area(540, 600, 260, 200);
    expect(set(texts.long, { rows: area(540, 600, 380, 330) }).size).toBeLessThan(set(texts.short).size);
    expect(set(texts.long, { rows: area(540, 600, 130, 90) })).toBeNull();
    const small = set(texts.talk, { rows });
    expect(small.size / FACES['marhey'].scale).toBeGreaterThanOrEqual(1080 * 0.0138 - 1e-6);
  });
  it('هامش كتبه الأصل بحرف أصغر من حدّنا لا يُحجب عنه العربي', () => {
    const tiny = { role: 'whisper', size: 24.78, weight: 500, rows: area(379, 566, 100, 100, 'rect', 2) };
    expect(set('ومن يحضر الجعة عند زيارة مريض في المستشفى؟', tiny)).not.toBeNull();
  });
  it('الكشيدة واحدة في الفقاعة على الأكثر، وولا تدخل الهمس ولا النظام', () => {
    for (const text of Object.values(texts)) for (const mood of MOODS) {
      const n = (set(text, {}, { mood })?.lines.map((l) => l.text).join(' ').match(/ـ+/g) ?? []).length;
      expect(n).toBeLessThanOrEqual(['angry', 'rage', 'vow', 'shout', 'epic', 'lord', 'playful'].includes(mood) ? 1 : 0);
    }
  });
});

describe('النبرة والحزمة', () => {
  it('كل حزمة وكل طابع يشير إلى وجوه موجودة', () => {
    for (const p of Object.values(PACKS)) for (const [k, face] of Object.entries(p)) if (!['name', 'hint', 'note'].includes(k)) expect(FACES[face], face).toBeTruthy();
    for (const p of [...Object.values(GENRES).flat(), ...CALM]) expect(PACKS[p], p).toBeTruthy();
    expect(packFor('murim')).toBe('murim'); expect(packFor(null)).toBe(FALLBACK); expect(packFor('__proto__')).toBe(FALLBACK);
  });
  it('كل وسم يُرسم مختلفًا عن العادي، والمجهول عادي', () => {
    const key = (mood) => { const p = set(texts.talk, {}, { mood }); return JSON.stringify([p.family, Math.round(p.size), p.slant, !!p.gradient, !!p.shadow]); };
    // قرار المالك 2 يناير 2027 («اكتب عادية، الدموية، الغضب كذا، النظام كذا، الكتاب كذا، على حسب») نسخ قراره الأقدم (p06) في الغضب والتهديد
    // والانكسار: لكل منها حرفه. ومتى تأتي يقرره `voiceOf`، فلا يتقلب خط الشخص من ظن المترجم وحده
    const same = ['tender', 'epic'];
    for (const mood of same) { const p = set(texts.talk, {}, { mood }); const calm = set(texts.talk, {}, { mood: 'calm' }); expect([p.family, p.slant, p.gradient], mood).toEqual([calm.family, calm.slant, calm.gradient]); expect(p.size, mood).toBeGreaterThanOrEqual(calm.size - 1e-6); }
    for (const mood of MOODS.filter((m) => m !== 'calm' && m !== 'title' && !same.includes(m))) expect(key(mood), mood).not.toBe(key('calm'));
    expect(key('مجهول')).toBe(key('calm'));
  });
  it('وزن حبر الأصل في فقاعة وحدها لا يبدّل خط الحوار ولا وزنه', () => {
    for (const { id } of packs) for (const role of ['speech', 'narration', 'whisper', 'sign']) for (const mood of [null, 'calm', 'tender'])
      expect(new Set([400, 500, 700, 900].map((weight) => lookOf(style({ role, weight }), mood, id).face)), `${id} ${role} ${mood}`).toEqual(new Set([PACKS[id].speech]));
  });
  it('مكتبة الحوار: 15 خطًا فأكثر، كل حزمة بعائلتها، ولكل خط وصف للمترجم', () => {
    const { faces, sources } = JSON.parse(readFileSync(here('../../../tools/translation/fonts/packs.json'), 'utf8'));
    expect(DIALOGUE_FACES.length).toBeGreaterThanOrEqual(15);
    expect(new Set(DIALOGUE_FACES.map((d) => sources[faces[PACKS[d.id].speech].source].family)).size).toBe(DIALOGUE_FACES.length);
    for (const d of DIALOGUE_FACES) expect(d.note.length, d.id).toBeGreaterThan(40);
  });
  it('العمل يأخذ خط المترجم له، وعمل مجاور من الطابع نفسه يأخذ غيره', () => {
    expect(packFor('murim', { face: 'novel' })).toBe('novel'); expect(packFor('murim', { face: 'مجهول' })).toBe('murim'); expect(packFor('murim', { face: 'constructor' })).toBe('murim');
    expect(packFor('murim', { taken: ['murim'] })).toBe('legend'); expect(packFor('murim', { taken: GENRES.murim })).toBe('murim');
    expect(packFor('crime', { quiet: true })).toBe('quiet'); expect(packFor('crime', { quiet: true, face: 'diary' })).toBe('diary~'); expect(packId('diary~')).toBe('diary');
  });
  it('عمل هادئ: خط واحد لكل أصواته، وصراخه من عائلته', () => {
    for (const mood of MOODS.filter((m) => m !== 'title')) for (const kind of ['speech', 'thought']) {
      const face = lookOf(style(), mood, 'legend~', kind).face;
      expect(face, mood).toBe(['shout', 'scream', 'rage', 'angry', 'blood', 'vow'].includes(mood) ? 'alyamama-heavy' : 'alyamama');
    }
  });
  it('علامة تعجب في مشهد هادئ ليست صراخًا إلا إن ثقّلها الأصل', () => {
    expect(lookOf(style({ role: 'shout', weight: 700 }), 'calm', 'hunter').face).toBe(PACKS.hunter.speech);
    expect(lookOf(style({ role: 'shout', weight: 900 }), 'calm', 'hunter').face).toBe(PACKS.hunter.shout);
  });
  it('تدرّج الانتقام لا يلوّن حرفًا لوّنه الأصل، ولا أبيض بهالة حمراء', () => {
    expect(set(texts.talk, { fill: '#ffffff', paper: '#000000', glow: { color: '#6c0603', size: 0.2 } }, { mood: 'vow' })).toMatchObject({ gradient: null, fill: '#ffffff' });
    expect(set(texts.talk, {}, { mood: 'vow' }).gradient).toBeTruthy();
    expect(set(texts.talk, { fill: '#2146c8' }, { mood: 'vow' }).gradient).toBeNull();
  });
  // «ONE THOUSAND CAVALRYMEN!»: أحمر داكن ينزل ذهبيًا (المالك، 31 ديسمبر 2026)
  it('تدرّج الأصل ينزل على العربي كما هو، ولا يغلبه لون نبرة ولا وصفة', () => {
    const p = set(texts.shout, { fill: '#111111', fade: ['#140505', '#4e3b14'] }, { mood: 'vow', recipe: { ink: ['#2146c8'], flow: 'across', edge: 'clean', fx: [] } });
    expect(p.gradient).toEqual({ from: '#140505', to: '#4e3b14', flow: 'down' });
  });
  it('فقاعة واحدة لا تحمل عائلتي خط، مهما كان الصوت والكلمة المشدودة؛ إلا بطاقة التعريف', () => {
    const { faces, sources } = JSON.parse(readFileSync(here('../../../tools/translation/fonts/packs.json'), 'utf8'));
    const familyOf = (f) => sources[faces[f.slice(3)].source].family;
    for (const { id } of packs) for (const mood of [null, ...MOODS]) for (const kind of ['speech', 'thought']) for (const role of ['speech', 'thought', 'narration', 'shout', 'whisper', 'sign']) for (const weight of [500, 700, 900]) for (const size of [42, 22]) {
      const p = set('لا يمكنني السماح لكم بالمجيء معي هذه المرة.', { role, weight, size, rows: area(540, 600, 500, 320, 'rect') }, { pack: id, mood, kind, emphasis: ['يمكنني'], recipe: { hit: 'السماح' } });
      const words = p.lines.flatMap((l) => l.words); const at = `${id} ${mood} ${kind} ${role} ${weight} ${size}`;
      expect([...new Set(words.map((w) => familyOf(w.family)))], at).toHaveLength(1);
      // والشدّ يبقى مرئيًا: أثقل أو أكبر
      const pulled = words.find((w) => w.text.replace(/ـ/g, '') === 'يمكنني'); const plain = words.find((w) => w.text === 'لكم');
      expect(pulled.size / FACES[pulled.family.slice(3)].scale, at).toBeGreaterThan((plain.size / FACES[plain.family.slice(3)].scale) * (pulled.family === plain.family ? 1.15 : 1.1));
    }
  });
  // «كلها لها معنى، بس ما أبيها متكررة» (المالك، 31 ديسمبر 2026)
  it('خطوط الذروة: لكل لحظة خطها، ولا تأتي إلا لأصل ممزّق أو لحظة المخرج، والصراخ العادي نظيف', () => {
    const face = (over, opts) => set(texts.shout, over, opts).lines[0].family;
    const torn = Object.fromEntries(['scream', 'shout', 'rage', 'vow', 'inhuman', 'lord', 'calm'].map((mood) => [mood, face({ torn: true }, { mood })]));
    expect(torn).toEqual({ scream: 'VT-slash', shout: 'VT-clash', rage: 'VT-wrath', vow: 'VT-wrath', inhuman: 'VT-claw', lord: 'VT-claw', calm: 'VT-slash' });
    for (const mood of ['scream', 'shout', 'rage', 'vow', 'inhuman']) expect(face({}, { mood }), mood).not.toMatch(/slash|clash|wrath|claw|bleed/);
    expect(face({}, { mood: 'vow', recipe: { peak: true, ink: ['#d40c12'], fx: [{ k: 'drip', amt: 0.6 }] } })).toBe('VT-bleed');
    expect(face({}, { mood: 'inhuman', recipe: { peak: true, ink: ['#7bd13a'] } })).toBe('VT-claw');
    // لون الشخصية في مشهد عادي، ولحظة سبقتها ذروة الفصل: خطهما النظيف بلونه. وخادم لم يُحدَّث يُعرف من وزنه
    for (const recipe of [{ ink: ['#7bd13a'], weight: 6 }, { ink: ['#7bd13a'], weight: 9, peak: false }]) expect(face({}, { mood: 'rage', recipe })).toBe('VT-rage');
    expect(face({}, { mood: 'rage', recipe: { ink: ['#7bd13a'], weight: 9 } })).toBe('VT-wrath');
    // حروف تسيل بنفسها لا تُضغط قطراتها ثانية؛ والنار يرسمها الحبر على حرف نظيف
    expect(set(texts.shout, {}, { mood: 'vow', recipe: { peak: true, ink: ['#d40c12'], fx: [{ k: 'drip', amt: 0.6 }] } }).art).toBe(false);
    expect(face({}, { mood: 'shout', recipe: { peak: true, fx: [{ k: 'flame', amt: 0.6 }] } })).not.toMatch(/clash/);
    // عمل هادئ، وخط اختاره الشخص
    expect(face({ torn: true }, { mood: 'shout', pack: 'drama~' })).not.toMatch(/clash|slash/); expect(face({ torn: true }, { mood: 'shout', pack: 'murim!shout=rubik,110,b' })).toMatch(/rubik/);
  });
  it('كلمة تتكرر في خط الذروة لا تتمزّق بالشكل نفسه: قصّتان تتناوبان بالعرض نفسه', () => {
    const words = set('الدم بالدم الدم بالدم', { torn: true, rows: area(540, 600, 900, 300, 'rect') }, { mood: 'vow' }).lines.flatMap((l) => l.words);
    expect(words.map((w) => w.family)).toEqual(['VT-wrath', 'VT-wrath-b', 'VT-wrath', 'VT-wrath-b']);
    for (const f of ['slash', 'wrath', 'claw', 'clash', 'bleed']) { const { cut, ...own } = FACES[f]; expect(FACES[cut]).toEqual(own); }
  });
  it('لا طبقات مكررة خلف الصرخة: حرفها وحده وما رسمه الأصل', () => {
    const p = set(texts.shout, {}, { mood: 'scream' });
    expect(p.motion ?? null).toBeNull(); expect(p.shadow).toBeNull(); expect(p.glow).toBeNull(); expect(p.stroke).toBeNull(); expect(p.slant).toBe(9);
    expect(set(texts.shout, { stroke: { color: '#ffffff', width: 0.1 } }, { mood: 'scream' }).stroke).toBeTruthy();
  });
  it('الكلمة التي تشد وحدها أثقل، والباقي كما هو', () => {
    const words = set(texts.talk, {}, { emphasis: ['السماح'] }).lines.flatMap((l) => l.words);
    expect(words.filter((w) => w.family === 'VT-marhey-heavy').map((w) => w.text)).toEqual(['السماح']);
  });
  it('البطاقة ثلاث طبقات والاسم بخطه', () => {
    const p = set('سيف ماحق الشياطين\nوي سانهو\nأخو وي يونهو', { rows: area(540, 600, 440, 330, 'rect') }, { mood: 'title', emphasis: ['وي سانهو'] });
    expect(p.lines.map((l) => l.family)).toEqual(['VT-system', 'VT-honor', 'VT-system']);
    expect(p.lines[1].size).toBeGreaterThan(p.lines[0].size); expect(p.lines[2].size).toBeLessThan(p.lines[0].size);
  });
  it('لون الأصل وحدّه وتوهجه تُنقل كما قيست', () => {
    const p = set(texts.talk, { fill: '#ffffff', stroke: { color: '#111111', width: 0.1 }, glow: { color: '#bdbebd', size: 0.3 } });
    expect(p.fill).toBe('#ffffff'); expect(p.stroke).toEqual({ color: '#111111', width: 0.2 * p.size }); expect(p.glow.color).toBe('#bdbebd');
  });
});

describe('الأصوات', () => {
  it('الحروف كما صممها مصمم الخط: كلمات السطر بحجم واحد على خط مستقيم ومحور الفقاعة', () => {
    for (const { id } of packs) for (const text of Object.values(texts)) for (const l of set(text, {}, { pack: id }).lines) { for (const w of l.words) expect(w).toMatchObject({ y: l.y, size: l.size }); expect(l.words.map((w) => w.text).join(' ')).toBe(l.text); }
  });
  it('لكل صوت خطه في كل حزمة، والتأمل بخطه حين أماله الخطّاط ووافقه المترجم، وتغلبه نبرة أقوى', () => {
    const face = (mood, role = 'speech', pack = 'murim') => set(texts.talk, { role }, { mood, pack }).family.slice(3);
    for (const { id } of packs.filter((p) => p.id !== 'quiet')) expect(new Set(['calm', 'shout', 'rage', 'lord', 'memory', 'inhuman', 'system'].map((m) => face(m, 'speech', id)).concat(face('calm', 'thought', id))).size, id).toBe(8);
    expect(face('tender', 'thought')).toBe(face('calm', 'thought')); expect(face('shout', 'thought')).toBe(face('shout'));
    expect(packFor('murim', { quiet: true })).toBe('quiet');
    const told = (mood, slant = 8) => set(texts.talk, { slant }, { mood, kind: 'thought', pack: 'murim' }).family.slice(3);
    expect(told('calm')).toBe(PACKS.murim.thought); expect(told(undefined)).toBe(PACKS.murim.thought); expect(told('shout')).toBe(PACKS.murim.shout);
    // «FROM THIS MOMENT ON, MY RESURRECTION / IS A SECRET» (المالك، 2 يناير 2027): حرف الأصل واحد في الفقاعتين، وظن المترجم وحده بدّل خطهما
    expect(told('calm', 0)).toBe(PACKS.murim.speech); expect(told(undefined, 0)).toBe(PACKS.murim.speech);
  });
  it('كلمة تفتتح الجملة تُمد طويلًا حين يقصر سطرها، ومرة واحدة', () => {
    const p = set('لقد سئمتُ هذا الهراء المتكرر اغرب عن وجهي في الحال', { rows: area(540, 600, 430, 330) }, { mood: 'shout' });
    expect((p.lines.map((l) => l.text).join(' ').match(/ـ+/g) ?? []).length).toBeLessThanOrEqual(1);
  });
});

// المالك، 2 يناير 2027: «يتعلم من الخط الإنجليزي بنسبة 99%… بس في مترجمين زقان ومحررين سيئين… نظام مريح، أهم شي جودة الترجمة والإحساس»
describe('الأصل والقصة شاهدان على الصوت', () => {
  const shaken = { shake: { upright: true, reach: 0.12 }, heft: 0.19 };
  it('شكل الأصل يتكلم وحده: مهزوز غضب، ولوحة ملوّنة نظام، وورق قديم كتاب، وأحمر ثقيل دم، والعادي لا يقول شيئًا', () => {
    expect(heardIn(style(shaken), { said: 'أتتجاهلونني؟!' })).toBe('angry'); expect(heardIn(style(shaken), { said: 'من هناك…' })).toBe('fear');
    expect(heardIn(style({ paper: '#1a98cc', fill: '#ffffff' }))).toBe('system'); expect(heardIn(style({ paper: '#edd185' }), { kind: 'narration' })).toBe('page'); expect(heardIn(style({ paper: '#edd185' }), { kind: 'speech' })).toBeNull();
    expect(heardIn(style({ fill: '#912424', heft: 0.3 }))).toBe('blood'); expect(heardIn(style({ fill: '#7d2241' }))).toBeNull(); expect(heardIn(style(), { said: 'حسنًا!' })).toBeNull();
  });
  it('خطّاط يُؤخذ برأيه: ما كتبه عاديًا يبقى عاديًا ولو ظنته القصة همسًا أو خوفًا، وما غيّر خطه فيه يأخذ صوت القصة كاملًا', () => {
    for (const mood of ['whisper', 'broken', 'menace', 'fear']) { expect(voiceOf(style(), { mood, hand: 'good' })).toEqual({ mood: 'calm', force: 1 }); expect(voiceOf(style({ odd: true }), { mood, hand: 'good' })).toEqual({ mood, force: 1 }); }
    expect(voiceOf(style(), { mood: 'angry', hand: 'good' }).force).toBeLessThan(0.5); expect(voiceOf(style(shaken), { mood: 'angry', said: '!', hand: 'good' })).toEqual({ mood: 'angry', force: 1 });
  });
  it('محرر فوضى لا يُقلَّد: لا شكله يُسمع ولا تغييره، والقصة تقرر', () => {
    expect(voiceOf(style({ ...shaken, odd: true }), { said: '!', hand: 'poor' })).toEqual({ mood: 'calm', force: 1 }); expect(voiceOf(style({ odd: true }), { mood: 'fear', hand: 'poor' })).toEqual({ mood: 'fear', force: 0.7 });
  });
  it('الاهتزاز يُلمح ولا يُتعب: نسخ باهتة في اتجاه الأصل، والحرف الواضح فوقها، ولا شيء منه في الكلام العادي', () => {
    const plan = set('أتتجاهلونني عمدًا؟!', shaken, { mood: 'angry' }); expect(plan.shake.upright).toBe(true); expect(plan.shake.reach / plan.size).toBeCloseTo(0.12, 5);
    expect(set(texts.talk).shake).toBeNull(); expect(set(texts.talk, {}, { mood: 'angry', pack: 'drama~' }).shake).toBeNull();
    const { document } = parseHTML('<html><body></body></html>'), real = globalThis.document; globalThis.document = document;
    try { const layers = [...letterSvg(plan, 't').children], ghosts = layers.filter((n) => n.getAttribute('opacity')); expect(ghosts).toHaveLength(6); for (const g of ghosts) { expect(Number(g.getAttribute('opacity'))).toBeLessThan(0.2); expect(g.getAttribute('transform')).toMatch(/^translate\(0 /); } expect(layers.at(-1).getAttribute('opacity')).toBeNull(); }
    finally { globalThis.document = real; }
  });
  it('العربي لا يكبر عن كتلة الأصل، ولحظة كبّرها الخطّاط تملأ مكانها', () => {
    const rows = area(540, 600, 800, 700), wide = (p) => Math.max(...p.lines.map((l) => l.width)), tall = (p) => p.box[3] - p.box[1];
    const small = set('هيا بنا', { rows, block: [150, 60] }, { mood: 'calm' }); expect(wide(small)).toBeLessThanOrEqual(150 * 1.25); expect(tall(small)).toBeLessThan(60 * 1.2 + small.size);
    const big = { rows, block: [420, 300] }; expect(set('لقد خدعتني', { ...big, odd: true }, { mood: 'menace' }).size).toBeGreaterThan(set('لقد خدعتني', big, { mood: 'menace' }).size * 1.3);
  });
});

describe('وصفة المخرج', () => {
  it('لون العائلة يُقرأ على ورقه، ولون الرسام يسبقه', () => {
    for (const ink of ['#c1121f', '#1d4ed8', '#ffd84a', '#0a0a0a', '#f5f5f5']) for (const paper of ['#ffffff', '#101014', '#7a2d2d']) expect(contrast(set(texts.talk, { paper, fill: contrast('#ffffff', paper) > 4.5 ? '#ffffff' : '#111111' }, { recipe: { ink: [ink] } }).fill, paper)).toBeGreaterThanOrEqual(4.4);
    expect(set(texts.talk, { fill: '#2146c8' }, { recipe: { ink: ['#c1121f'] } }).fill).toBe('#2146c8');
  });
  it('ما لا نعرفه يسقط وحده، والفارغة كأنها لم تكن', () => {
    expect(recipeOf({ why: 'x' })).toBeNull(); expect(recipeOf('drop table')).toBeNull(); expect(recipeOf({ fx: 'drip', ink: 'red', grow: [1] })).toBeNull();
    expect(recipeOf({ ink: ['#c1121f', 'url(x)'], fx: [{ k: 'confetti' }, { k: 'drip', amt: 5 }, { k: 'frost' }], edge: 'worn', lean: 90 })).toMatchObject({ ink: ['#c1121f'], fx: [{ k: 'drip', amt: 1 }], edge: 'clean', lean: 12 });
    expect(set(texts.talk, {}, { recipe: { why: 'x' } })).toEqual(set(texts.talk));
  });
  it('كلمة الضربة أكبر، والجملة تكبر إلى آخرها، وكلها داخل الفقاعة', () => {
    const rows = area(540, 600, 640, 420); const p = set(texts.talk, { rows }, { recipe: { hit: 'السماح', grow: [0.85, 1.3] } }); const words = p.lines.flatMap((l) => l.words);
    const hit = words.find((w) => w.text === 'السماح'); const near = words[words.indexOf(hit) + 1]; expect(hit.size).toBeGreaterThan(near.size * 1.1); expect(words.at(-1).size).toBeGreaterThan(words[0].size * 1.35);
    for (const l of p.lines) expect(l.width / 2).toBeLessThanOrEqual(Math.max(...rows.half));
  });
  it('البرق على ورق فاتح توهج نظيف، وعلى السواد صاعقة', () => {
    const p = (paper, fill) => set(texts.talk, { paper, fill }, { recipe: { fx: [{ k: 'lightning', amt: 0.5, color: '#4aa3ff' }] } });
    expect(p('#ffffff', '#111111')).toMatchObject({ art: false, glow: { color: '#4aa3ff' } }); expect(p('#0a0a12', '#ffffff')).toMatchObject({ art: true, glow: null });
  });
  it('اللون وحده لا يطلب رسمًا أصليًا، والحافة والأثر يطلبانه', () => {
    expect(set(texts.talk, {}, { recipe: { ink: ['#c1121f'], fx: [{ k: 'glow', amt: 0.4 }] } }).art).toBe(false);
    expect(set(texts.talk, {}, { recipe: { ink: ['#c1121f'], edge: 'worn' } }).art).toBe(true); expect(set(texts.talk, {}, { recipe: { fx: [{ k: 'splatter', amt: 0.4 }] } }).art).toBe(true);
    // في ذروة الفصل القطرات من الحرف نفسه (خط `bleed`)، فتظهر مع النص بلا انتظار الجهاز (31 ديسمبر 2026)
    expect(set(texts.talk, {}, { recipe: { fx: [{ k: 'drip', amt: 0.4 }] } }).art).toBe(true);
    expect(set(texts.talk, {}, { recipe: { peak: true, fx: [{ k: 'drip', amt: 0.4 }] } }).art).toBe(false);
  });
});

describe('الطبقة والصورة النهائية رسم واحد', () => {
  // الطبقة قاست عند 100 وأندرويد عند 1000: فرق جزء من مئة قلب درجة حجم كاملة، فقفز النص عند وصول الصورة (p1 من الصفحات الـ11)
  it('المتصفح يقيس بمسطرة أندرويد نفسها', () => {
    const kt = readFileSync(here('../../../android/app/src/main/kotlin/com/vantara/plugins/translation/FontCatalog.kt'), 'utf8'); const js = readFileSync(here('./lettering.js'), 'utf8');
    expect(js.match(/context\.font = `(\d+)px/)[1]).toBe(kt.match(/textSize = (\d+)f/)[1]);
    // وتجبر مثله إلى أعلى بكسل: 12.3 بكسل عند 1000 تصير 13
    const real = globalThis.document; globalThis.document = { createElement: () => ({ getContext: () => ({ measureText: () => ({ width: 1412.3, actualBoundingBoxAscent: 700.2, actualBoundingBoxDescent: -3 }) }) }) };
    try { const p = letterBubble({ style: style({ rows: area(540, 600, 900, 700, 'rect') }) }, 'سؤال', { pageWidth: 1080, pack: 'murim' }); expect(p.lines[0].width / p.size).toBeCloseTo(1.413, 9); expect((p.lines[0].y - p.box[1]) / p.size).toBeCloseTo(0.701, 9); }
    finally { globalThis.document = real; }
  });
  it('الحزم المولّدة هي نفسها عند أندرويد', () => {
    const m = JSON.parse(readFileSync(here('../../../android/app/src/main/assets/fonts/translation-v2/manifest.json'), 'utf8'));
    expect(m.packs).toEqual(PACKS); expect(m.genres).toEqual(GENRES); expect(m.calm).toEqual(CALM); expect(m.fallback).toBe(FALLBACK);
    for (const [id, f] of Object.entries(m.faces)) { expect(FACES[id]).toEqual({ scale: f.scale, asc: f.asc, desc: f.desc, lead: f.lead, tatweel: f.tatweel, gap: f.gap, avg: f.avg, ...(f.bold ? { bold: f.bold } : {}), ...(f.cut ? { cut: f.cut } : {}) }); expect(existsSync(here(`../fonts/lettering/${id}.woff2`))).toBe(true); }
  });
  it('الحالات المشتركة مع Typesetter.kt', () => {
    const cases = [];
    const add = (name, text, over, opts) => {
      const s = style(over); const p = letterBubble({ style: s }, text, { pageWidth: 1080, ...opts }, fake); const r = (v) => Math.round(v * 1000) / 1000;
      cases.push({ name, text, style: s, ...opts, plan: p && { cramped: p.cramped, size: r(p.size), slant: p.slant, gradient: p.gradient, fill: p.fill, rotate: r(p.rotate), art: p.art, shake: p.shake && { upright: p.shake.upright, reach: r(p.shake.reach) }, stroke: p.stroke && r(p.stroke.width), glow: p.glow && r(p.glow.size), strength: p.glow?.strength ?? 1, shadow: !!p.shadow, box: p.box.map(r), lines: p.lines.map((l) => ({ text: l.text, face: l.family.slice(3), x: r(l.x), y: r(l.y), width: r(l.width), size: r(l.size), words: l.words.map((w) => ({ text: w.text, face: w.family.slice(3), x: r(w.x), y: r(w.y), size: r(w.size) })) })) } });
    };
    for (const { id } of packs) for (const [k, t] of Object.entries(texts)) add(`${id}/${k}`, t, {}, { pack: id });
    for (const mood of MOODS) { add(`mood/${mood}`, texts.talk, {}, { pack: 'murim', mood, emphasis: ['السماح'] }); add(`mood/${mood}/long`, texts.long, { rows: area(500.5, 610.25, 400, 420) }, { pack: 'royal', mood }); }
    for (const role of ['speech', 'thought', 'narration', 'shout', 'whisper', 'sign']) for (const weight of [500, 700, 900]) add(`role/${role}/${weight}`, texts.talk, { role, weight, slant: weight === 900 ? 8 : 0, rows: area(540, 600, 520, 180, 'rect') }, { pack: 'drama', mood: 'calm' });
    add('kind/thought', texts.talk, {}, { pack: 'murim', mood: 'calm', kind: 'thought' }); add('kind/thought/leaning', texts.talk, { slant: 8 }, { pack: 'murim', mood: 'calm', kind: 'thought' });
    add('card', 'سيف ماحق الشياطين\nوي سانهو\nأخو وي يونهو', { rows: area(540, 600, 440, 330, 'rect') }, { pack: 'murim', mood: 'title', emphasis: ['وي سانهو'] });
    add('ink', texts.talk, { fill: '#ffffff', stroke: { color: '#111111', width: 0.1 }, glow: { color: '#bdbebd', size: 0.3 } }, { pack: 'hunter' });
    const recipes = [{ why: 'x', ink: ['#c1121f'] }, { ink: ['#1d4ed8', '#0b1020'], flow: 'down', lean: 6, rise: 4 }, { ink: ['#d80a12', '#1c0204'], edge: 'worn', fx: [{ k: 'drip', amt: 0.5 }, { k: 'glow', amt: 0.3, color: '#ffd0d0' }], grow: [0.85, 1.35], hit: 'السماح', lean: -7 }, { ink: ['rainbow'], edge: 'laser', fx: [{ k: 'confetti' }, { k: 'frost', amt: 9 }], grow: [0, 99], lean: 400 }, { why: 'لا شيء' }];
    recipes.forEach((recipe, i) => { add(`recipe/${i}`, texts.talk, { rows: area(540, 600, 640, 420) }, { pack: 'murim', mood: 'angry', recipe }); add(`recipe/${i}/dark`, texts.talk, { fill: '#ffffff', paper: '#101014', rows: area(540, 600, 640, 420, 'rect') }, { pack: 'royal', recipe }); });
    for (const mood of ['calm', 'shout', 'memory']) add(`plain/${mood}`, texts.talk, {}, { pack: 'legend~', mood });
    // اختيار الشخص لصوت بعينه، من معرّف الحزمة نفسه: خطه وحجمه وثقله، وما لا نعرفه يسقط وحده
    for (const [i, voices] of ['shout=rubik,120,b', 'speech=alexandria,110,;rage=lalezar,100,', 'whisper=,85,;thought=mirza,100,b', 'narration=plex,90,', 'nope=zain,100,;shout=../x,100,;rage=zain,999,', ''].entries()) for (const mood of [undefined, 'calm', 'shout', 'rage', 'whisper', 'memory']) for (const role of ['speech', 'narration']) add(`voices/${i}/${mood}/${role}`, texts.talk, { role }, { pack: `${i % 2 ? 'legend~' : 'murim'}!${voices}`, ...(mood && { mood }) });
    // خطوط الذروة: الأصل الممزّق، ولحظة المخرج، وما يُبقي الخط النظيف
    for (const mood of ['calm', 'shout', 'scream', 'rage', 'vow', 'inhuman', 'lord', 'angry', 'whisper']) add(`torn/${mood}`, texts.talk, { torn: true, rows: area(540, 600, 640, 420) }, { pack: 'murim', mood });
    add('torn/quiet', texts.shout, { torn: true }, { pack: 'drama~', mood: 'shout' }); add('torn/mine', texts.shout, { torn: true }, { pack: 'murim!shout=rubik,110,b', mood: 'shout' });
    for (const [i, recipe] of [{ peak: true, ink: ['#7bd13a', '#12501a'], flow: 'down' }, { weight: 9, ink: ['#d40c12'], fx: [{ k: 'drip', amt: 0.6 }] }, { peak: true, fx: [{ k: 'flame', amt: 0.6 }] }, { weight: 9, peak: false, ink: ['#d40c12'] }].entries()) for (const mood of ['inhuman', 'vow', 'shout']) add(`peak/${i}/${mood}`, texts.talk, { rows: area(540, 600, 640, 420) }, { pack: 'hunter', mood, recipe });
    // الاهتزاز والكتلة والقوة واللحظة التي غيّر الخطّاط خطه فيها
    for (const force of [1, 0.7, 0.4]) for (const mood of ['angry', 'rage', 'scream', 'fear', 'page', 'whisper']) add(`force/${mood}/${force}`, texts.talk, { rows: area(540, 600, 640, 420) }, { pack: 'murim', mood, force });
    add('shaken', texts.shout, { shake: { upright: false, reach: 0.3 }, heft: 0.2, beat: 2.1, jag: 0.1 }, { pack: 'hunter', mood: 'angry' });
    for (const block of [[150, 60], [420, 300], [90, 240]]) for (const odd of [false, true]) for (const mood of ['calm', 'menace', 'shout']) add(`block/${block}/${odd}/${mood}`, texts.shout, { block, odd, rows: area(540, 600, 700, 560), paper: odd ? '#0a0a12' : '#ffffff', fill: odd ? '#ffffff' : '#111111' }, { pack: 'hunter', mood });
    add('cramped', texts.long, { rows: area(540, 600, 260, 200) }, { pack: 'street' }); for (const w of [150, 180]) add(`narrow voice/${w}`, 'ابتعدوا عنه الآن!', { rows: area(540, 600, w, 130) }, { pack: 'hunter', mood: 'shout' });
    for (const size of [160, 600]) add(`oversized/${size}`, texts.talk, { size }, { pack: 'hunter' });
    add('null', texts.long, { rows: area(540, 600, 130, 90) }, { pack: 'hunter' });
    add('tiny', 'ومن يحضر الجعة عند زيارة مريض في المستشفى؟', { role: 'whisper', size: 24.78, weight: 500, rows: area(379, 566, 100, 100, 'rect', 2) }, { pack: 'hunter' });
    add('raw', 'ماذا , فعلت !? أيـــها ... الحقير « نعم »', {}, { pack: 'school', mood: 'angry' });
    const file = here('./lettering.fixtures.json'); const now = JSON.stringify(cases, null, 0).replace(/\},\{"name"/g, '},\n{"name"') + '\n';
    if (process.env.UPDATE_LETTERING) writeFileSync(file, now);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(JSON.parse(now));
  });
});
