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

/**
 * أصوات الترجمة (المالك، 2 يناير 2027: «اكتب عادية، الدموية، الغضب كذا، النظام كذا، الكتاب كذا، على حسب»): كل فقاعة تُعطى قياس أصلها ونبرة
 * قصتها كما يعطيها القارئ، ويُنظر إلى ما ظهر: خطها، ولونها، واهتزازها، وهل تُرى. والعادي يبقى عاديًا.
 */
export async function voiceFaces(page) {
  const out = await page.evaluate(async () => {
    const { letterBubble, letterSvg, lettersReady, moodReady, spokenAs } = await import('/lib/lettering.js');
    const rows = { cx: 540, cy: 300, top: 120, step: 6, half: Array.from({ length: 60 }, () => 420) };
    const base = { role: 'speech', size: 74, fill: '#111111', stroke: null, glow: null, slant: 0, rotate: 0, weight: 700, paper: '#ffffff', flat: true, heft: 0.17, beat: 2.2, jag: 0, odd: false, hand: 'good', rows };
    const list = [
      ['شكرًا لك يا صديقي.', {}, { mood: 'whisper', kind: 'speech' }, 'speech'],
      ['أتتجاهلونني عمدًا؟!', { shake: { upright: true, reach: 0.12 } }, { mood: 'angry', kind: 'speech' }, 'VT-roar', { shake: 6 }],
      ['نجح التعزيز', { fill: '#ffffff', paper: '#1a98cc', stroke: { color: '#0f5f80', width: 0.07 } }, { mood: 'calm', kind: 'sign' }, 'VT-system', { fill: '#ffffff' }],
      ['من كتاب الأرواح القديم', { paper: '#edd185' }, { mood: 'calm', kind: 'narration' }, 'VT-scheherazade', { fill: '#2b1b10' }],
      // «THEY WILL REGRET FORSAKING ME!»: أبيض بهالة حمراء على سواد يبقى أبيض بخط عريض، ولا يُصبغ أحمر (المالك، 2 يناير 2027)
      ['سأجعلهم يندمون!', { fill: '#ffffff', paper: '#000000', weight: 900, role: 'shout', glow: { color: '#6c0603', size: 0.2 } }, { mood: 'vow', kind: 'narration' }, 'VT-roar', { fill: '#ffffff' }],
      ['من هناك…', { odd: true }, { mood: 'fear', kind: 'speech' }, 'VT-quake'],
    ];
    await lettersReady('hunter');
    const host = document.createElement('div'); host.id = 'voiceStage'; host.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#fff;display:grid;grid-template-rows:repeat(6,1fr)'; document.body.append(host); globalThis.__peakHost = host;
    const said = [];
    for (const [i, [text, over, told, want, more = {}]] of list.entries()) {
      const region = { style: { ...base, ...over }, box: [120, 120, 960, 480] }, voice = spokenAs(region, { ...told, arabic: text });
      const ready = await moodReady('hunter', voice.mood, told.kind, { style: region.style }); await document.fonts.ready;
      const plan = letterBubble(region, text, { pageWidth: 1080, pack: 'hunter', ...voice, kind: told.kind });
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('viewBox', '0 100 1080 400'); svg.style.cssText = `width:100%;height:100%;background:${region.style.paper}`; svg.append(letterSvg(plan, `voice-${i}`)); host.append(svg);
      const calm = letterBubble({ ...region, style: base }, text, { pageWidth: 1080, pack: 'hunter', mood: 'calm' }).family, family = plan.family;
      const loaded = [...document.fonts].some((x) => x.family.replace(/["']/g, '') === family && x.status === 'loaded');
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const body = [...svg.querySelectorAll('g > g')].at(-1), word = body.querySelector('text'), r = word.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      said.push({ text, mood: voice.mood, want: want === 'speech' ? calm : want, got: family, ready, loaded, fill: body.getAttribute('fill'), wantFill: more.fill ?? null, ghosts: svg.querySelectorAll('g[opacity]').length, wantGhosts: more.shake ?? null, seen: r.width > 14 && r.height > 10 && r.left >= -2 && r.right <= innerWidth + 2 && svg.contains(hit) });
    }
    await new Promise((r) => setTimeout(r, 300));
    return said;
  });
  const bad = out.filter((x) => x.got !== x.want || !x.ready || !x.loaded || !x.seen || (x.wantFill && x.fill !== x.wantFill) || (x.wantGhosts && x.ghosts !== x.wantGhosts));
  if (bad.length) throw new Error(`صوت لم يُرسم كما يجب: ${JSON.stringify(bad)}`);
  return out.map((x) => `${x.text} ← ${x.mood} ${x.got}`);
}
