/**
 * يد خطّاط الموقع: ما خطه العادي في هذا العمل، وهل يُؤخذ برأيه؟ (المالك، 2 يناير 2027: «يتعلم من الخط الإنجليزي بنسبة 99%… بس في
 * مترجمين زقان ومحررين سيئين»).
 *
 * كل صفحة تُقرأ تضيف قياسات حروفها. والعادي وسيطها، فنص خالفه بوضوح لحظة قصدها الخطّاط. وخطّاط يخالف نفسه في نصف كلامه لا يقول شيئًا:
 * أحجامه وخطوطه فوضى، فلا يُقلَّد وتقرر القصة. وخطّاط كتب كل شيء بخط واحد لم يقل شيئًا أيضًا.
 */
const KEPT = 240, ENOUGH = 12;
const median = (list) => { const s = [...list].sort((a, b) => a - b); return s[s.length >> 1] ?? 0; };
/** نص يصلح للقياس: كلام قائم بثلاث ضربات على الأقل. المؤثر واللافتة لا يعرّفان خط الحوار. */
const plain = (s) => s && s.heft > 0 && s.beat > 0 && !s.rotate && s.role !== 'sign';

export function createHand(saved = []) {
  let kept = saved.slice(-KEPT), base = null;
  const settle = () => (base ??= kept.length < ENOUGH ? null : { heft: median(kept.map((k) => k[0])), beat: median(kept.map((k) => k[1])), slant: median(kept.map((k) => k[2])) });
  const off = ([heft, beat, slant], b) => heft < b.heft * 0.72 || heft > b.heft * 1.34 || beat < b.beat * 0.74 || beat > b.beat * 1.38 || Math.abs(slant - b.slant) >= 8;
  return {
    add(styles) { const more = styles.filter(plain).map((s) => [s.heft, s.beat, s.slant ?? 0]); if (more.length) { kept = [...kept, ...more].slice(-KEPT); base = null; } },
    /** خالف خطه العادي هنا؟ قبل أن يُعرف العادي يُؤخذ بقياس الصفحة وحدها. */
    odd(style) { const b = settle(); return b && plain(style) ? off([style.heft, style.beat, style.slant ?? 0], b) : Boolean(style?.odd); },
    /** `good` يغيّر خطه بقدر، `poor` يغيّره بلا سبب، `flat` لا يغيّره أو لم نعرفه بعد. */
    get kind() { const b = settle(); if (!b) return 'flat'; const share = kept.filter((k) => off(k, b)).length / kept.length; return share > 0.42 ? 'poor' : share >= 0.03 ? 'good' : 'flat'; },
    get share() { const b = settle(); return b ? kept.filter((k) => off(k, b)).length / kept.length : null; },
    saved: () => kept,
  };
}
