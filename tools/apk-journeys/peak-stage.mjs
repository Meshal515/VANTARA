/**
 * خطوط الذروة داخل WebView الحقيقي (المالك، 31 ديسمبر 2026: «هذه نوع الخطوط اللي أبيها… كلها لها معنى»): كل خط يُحمَّل من الحزمة
 * نفسها ويُرسم بحروفه لا بخط الجهاز، بلون لحظته، وصراخ الأصل النظيف يبقى نظيفًا. يُرسم فوق الشاشة ثم يُرفع.
 */
export async function peakFaces(page) {
  const out = await page.evaluate(async () => {
    const { letterBubble, letterSvg, lettersReady, moodReady } = await import('/lib/lettering.js');
    const rows = { cx: 540, cy: 300, top: 120, step: 20, half: Array(18).fill(430) };
    const base = { role: 'speech', size: 96, fill: '#111111', stroke: null, glow: null, slant: 0, rotate: 0, weight: 700, paper: '#ffffff', flat: true, align: 'center', rows };
    const host = document.createElement('div'); host.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#fff;display:grid;grid-template-rows:repeat(6,1fr)'; document.body.append(host);
    const said = [];
    const list = [['ألف فارس!', 'scream', { torn: true, fade: ['#7a0c08', '#4e3b14'] }, null, 'VT-slash'], ['سأنتقم منكم!', 'vow', { torn: true }, null, 'VT-wrath'], ['الدم بالدم', 'vow', {}, { peak: true, ink: ['#c40a10'], fx: [{ k: 'drip', amt: 0.6 }] }, 'VT-bleed'],
      ['اقترب أيها البشري', 'inhuman', {}, { weight: 9, ink: ['#4e9a1f', '#0f3d14'], flow: 'down' }, 'VT-claw'], ['اهجموا الآن!', 'shout', { torn: true }, null, 'VT-clash'], ['لا تتحركوا!', 'shout', {}, null, 'VT-lalezar']];
    await lettersReady('murim');
    for (const [i, [text, mood, over, recipe, want]] of list.entries()) {
      const style = { ...base, ...over };
      const ready = await moodReady('murim', mood, 'speech', { style, recipe });
      const plan = letterBubble({ style, box: [110, 120, 970, 480] }, text, { pageWidth: 1080, pack: 'murim', mood, kind: 'speech', recipe });
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 100 1080 400'); svg.style.cssText = 'width:100%;height:100%'; svg.append(letterSvg(plan, `peak-${i}`)); host.append(svg);
      const families = [...new Set(plan.lines.flatMap((l) => l.words.map((w) => w.family)))];
      // الخط من الحزمة نفسها: محمّل، وعرض كلمته غير عرضها بخط الجهاز
      const loaded = families.every((f) => [...document.fonts].some((x) => x.family.replace(/["']/g, '') === f && x.status === 'loaded'));
      const c = document.createElement('canvas').getContext('2d'); c.font = `200px "${families[0]}"`; const own = c.measureText(text).width; c.font = '200px sans-serif'; const other = c.measureText(text).width;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const word = svg.querySelector('text, tspan'), r = word.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      said.push({ text, want, got: families[0], both: families.length, ready, loaded, differs: Math.abs(own - other) > 8, seen: r.width > 14 && r.height > 10 && r.right <= innerWidth + 2 && host.contains(hit), gradient: Boolean(plan.gradient) });
    }
    await new Promise((r) => setTimeout(r, 300));
    globalThis.__peakHost = host;
    return said;
  });
  const bad = out.filter((x) => x.got !== x.want || !x.ready || !x.loaded || !x.differs || !x.seen);
  if (bad.length) throw new Error(`خط ذروة لم يظهر كما يجب: ${JSON.stringify(bad)}`);
  if (!(out.find((x) => x.want === 'VT-bleed').both === 2)) throw new Error('كلمة تتكرر تسيل بالشكل نفسه: ' + JSON.stringify(out));
  return out.map((x) => `${x.text} ← ${x.got}`);
}
export const clearPeak = (page) => page.evaluate(() => { globalThis.__peakHost?.remove(); delete globalThis.__peakHost; });
