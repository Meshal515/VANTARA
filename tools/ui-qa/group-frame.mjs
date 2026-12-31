// المجموعة كما رآها المالك في مقطعه (31 ديسمبر 2026): فريم يُفتح ويُرجع منه، وغرف منتهية، وورقة الترشيح. التطبيق الكامل على
// خادم في الذاكرة (server-rig.mjs)، والحركات أبطأ عشر مرات فيُرى كل إطار منها، والحكم على الصورة المرسومة لا على الكود.
//   node --experimental-transform-types tools/ui-qa/group-frame.mjs      SHOTS=مجلد يحفظ الإطارات، VIEW=1440x900 لعرض آخر
import { mkdirSync } from 'node:fs';
import { sleep } from './app-rig.mjs';
import { launchOnServer } from './server-rig.mjs';

const SHOTS = process.env.SHOTS ?? null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let failed = 0;
// من 700: القائمة عمود بجانب المحادثة، فظهورها هو الصحيح، وصفحة الفريم بارتفاع النافذة لا بعرضها
const phone = Number((process.env.VIEW ?? '390').split('x')[0]) < 700;
const check = (ok, name, why = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : `: ${why}`}`); if (!ok) failed += 1; };

const [width, height] = (process.env.VIEW ?? '390x844').split('x').map(Number);
const h = await launchOnServer({ as: 'member', viewport: { width, height } });
const { page } = h;
const now = Date.now();
let seq = 0;
const op = (kind, payload) => h.call('POST', '/v1/ops', { ops: [{ opId: `group-frame-${++seq}`, kind, payload, at: now }] }, h.first);
const work = (n) => ({ sourceId: 'fx.alpha', url: `/m/${n}`, title: `Fixture Work ${n}`, thumbnailUrl: null });
await op('majlis.send', { kind: 'text', body: 'قبل الغرف' });
for (let i = 1; i <= 12; i += 1) await op('together.invite', { code: `RMMM${'ABCDEFGHJKMN'[i - 1]}A`, invitees: '*', media: { kind: 'cinema', key: `cinema:tt00${i}:1#1`, seriesRef: `cinema:tt00${i}:1`, title: i === 1 ? 'Saturday Night Live' : `Fixture Show Number ${i}`, unit: 'الموسم 1 · الحلقة 1', label: `${i === 1 ? 'Saturday Night Live' : `Fixture Show Number ${i}`} — الموسم 1 · الحلقة 1`, cover: null } });
await op('majlis.send', { kind: 'text', body: 'بين الغرف والفريم' });
await op('together.invite', { code: 'RMMMZZ', invitees: '*', media: { kind: 'anime', key: 'anime:9#6', seriesRef: 'anime:9', title: "Hell's Paradise", unit: 'الموسم 1 · الحلقة 6', label: "Hell's Paradise — الموسم 1 · الحلقة 6", cover: null } });
await op('frame.send', { sourceId: 'fx.alpha', work: work(3), chapter: { url: '/m/3/c/1', name: 'الفصل 1', number: 1 }, pages: [{ index: 2, url: '/expired' }, { index: 3, url: '/expired' }], message: 'شرايك؟' });
await op('recommendation.send', { seriesRef: 'anime:1003', seriesTitle: 'Fixture Anime 1003', message: 'Hi' });
// الغرف من أيام مضت: انتهت يقينًا
h.db.prepare("UPDATE together_invites SET created_at = created_at - 172800000").run();
h.db.prepare("UPDATE majlis_messages SET created_at = created_at - 172900000 WHERE body = 'قبل الغرف'").run();
h.db.prepare("UPDATE together_invites SET created_at = created_at + 172800000 - 60000, code = code WHERE code = 'RMMMZZ'").run();
h.db.prepare("UPDATE majlis_messages SET created_at = created_at - 86400000 WHERE body = 'بين الغرف والفريم'").run();
h.db.prepare("UPDATE together_invites SET created_at = created_at - 50000000 WHERE code = 'RMMMZZ'").run();
await h.enter();
const seen = (sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((n) => n.getBoundingClientRect().width).map((n) => n.innerText.trim()), sel);
await page.evaluate(() => [...document.querySelectorAll('[data-act="openDrawer"]')].find((n) => n.getBoundingClientRect().width)?.click());
await sleep(700);
await page.evaluate(() => [...document.querySelectorAll('button, a')].filter((n) => n.getBoundingClientRect().width).find((n) => n.textContent.trim() === 'الأصدقاء')?.click());
await page.waitForFunction(() => Boolean(document.querySelector('#majlis.active .ms-row')));
await sleep(900);
await page.locator('.ms-row').first().tap();
await page.waitForFunction(() => Boolean(document.querySelector('.mt')));
await sleep(1800);

// ── 24 و25: الغرف ──
const lines = await seen('.mt-list > *');
if (SHOTS) await page.screenshot({ path: `${SHOTS}/group.png` });
check(lines.some((l) => l === 'انتهت 12 غرفة'), 'اثنتا عشرة غرفة انتهت سطر واحد', JSON.stringify(lines));
check(lines.some((l) => l.includes('قبل الغرف')) && lines.some((l) => l.includes('بين الغرف والفريم')), 'والرسائل حولها ظاهرة معها', JSON.stringify(lines));
await page.locator('.mt-rooms').tap();
await sleep(800);
if (SHOTS) await page.screenshot({ path: `${SHOTS}/rooms-open.png` });
check((await seen('.mt-item .tg-card-name')).length === 13, 'اللمسة تفتحها كلها في مكانها', String((await seen('.mt-item .tg-card-name')).length));
const cut = await page.evaluate(() => [...document.querySelectorAll('.tg-card-name')].filter((n) => n.scrollWidth > n.clientWidth + 1 || !n.textContent.match(/^(Saturday Night Live|Fixture Show Number \d+|Hell's Paradise)$/)).map((n) => n.textContent));
check(!cut.length && (await seen('.tg-card-name')).length === 13, 'اسم الغرفة اسم العمل من أوله كاملًا', JSON.stringify(cut));
await page.locator('.mt-rooms').tap();
await sleep(800);
check((await seen('.mt-item .tg-card-name')).length === 1, 'ولمسة ثانية تطويها');

// ── 20: البطاقة ──
await page.waitForFunction(() => /^data:image\/webp/.test(document.querySelector('.mt-frame-shot img')?.src ?? ''), null, { timeout: 15_000 }).catch(() => {});
await sleep(500);
const shot = await page.evaluate(() => { const i = document.querySelector('.mt-frame-shot img'); return i && { src: i.src.slice(0, 24), w: i.naturalWidth, h: i.naturalHeight, n: document.querySelectorAll('.mt-frame-shot img').length }; });
check(shot?.src.startsWith('data:image/webp') && shot.w === 570 && shot.n === 1, 'البطاقة تعرض الصفحة المرسلة من المحفوظ، لا غلاف العمل', JSON.stringify(shot));
if (SHOTS) await page.screenshot({ path: `${SHOTS}/card.png` });

// ── 21 إلى 23: كل إطار ──
const slow = 10;
await h.cdp.send('Animation.enable');
// المؤقتات تتباطأ مع الحركات: حارس الحركة (page-motion.js) كان يقطعها بزمن الساعة
await page.evaluate(() => { const real = window.setTimeout; window.__slow = 1; window.setTimeout = (fn, ms = 0, ...a) => real(fn, ms * window.__slow, ...a); });
const speed = async (rate) => { await page.evaluate((k) => { window.__slow = k; }, 1 / rate); await h.cdp.send('Animation.setPlaybackRate', { playbackRate: rate }); };
/** إطارات حركة مبطأة: لكل واحد ما يُرى من كل شاشة، وصورته. */
async function film(name, act, ms = 560) {
  await speed(1 / slow);
  await act();
  const out = [];
  const until = Date.now() + ms * slow;
  while (Date.now() < until) {
    out.push(await page.evaluate(() => {
      const shown = (n) => { let o = n && n.getBoundingClientRect().width ? 1 : 0; for (let p = n; p && p !== document.documentElement; p = p.parentElement) o *= Number(getComputedStyle(p).opacity); return o; };
      const fv = document.querySelector('.fv'), mt = document.querySelector('.mt'), top = document.querySelector('.fv .rd-page');
      const over = 1 - (fv ? shown(fv) : 0), chat = mt ? shown(mt) : 0;
      return {
        list: Math.max(...['.ms-row', '#majlis .page-title, #majlis > .ms-top', '#bottomNav'].map((s) => shown(document.querySelector(s)))) * over * (1 - chat),
        frame: fv ? shown(fv) : 0, above: Boolean(document.elementFromPoint(innerWidth / 2, innerHeight * 0.6)?.closest('.fv')), chat: chat * over, grey: Boolean(top?.querySelector('.skeleton')), picture: Boolean(top?.querySelector('img')?.naturalWidth), flying: document.querySelectorAll('.mo-fly, .join-still').length,
      };
    }));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${String(out.length).padStart(2, '0')}.png` });
    await sleep(120);
  }
  await speed(1);
  await sleep(300);
  return out;
}
const smooth = (values, up) => values.every((v, i) => !i || (up ? v >= values[i - 1] - 0.02 : v <= values[i - 1] + 0.02));
for (const round of ['الأولى', 'الثانية']) {
  const n = round === 'الأولى' ? 1 : 2;
  const before = h.log.requests.length, asked = await page.evaluate(() => window.__native.calls.filter((c) => c.name === 'pages' || c.name === 'image').length);
  const opening = await film(`open${n}`, () => page.locator('.mt-frame').tap());
  check(!opening.some((f) => f.grey) && opening.filter((f) => f.frame > 0).every((f) => f.picture), `الفتح (المرة ${round}): الصفحة من أول إطار، ولا مربع رمادي في ${opening.length} إطارًا`, JSON.stringify(opening.find((f) => f.grey || !f.picture)));
  // فوق المحادثة فعلًا: الصفحة هي ما تحت الإصبع، والصورة المرسومة غير ما كان
  check(opening.filter((f) => f.frame > 0.02).every((f) => f.above), `الفتح (المرة ${round}): العارض فوق المحادثة على الشاشة`, JSON.stringify(opening.map((f) => f.above)));
  check(!opening.some((f) => f.flying) && smooth(opening.map((f) => f.frame), true) && new Set(opening.map((f) => f.frame.toFixed(1))).size > 4, `الفتح (المرة ${round}): ظهور متدرج واحد بلا صورة تكبر`, JSON.stringify(opening.map((f) => f.frame.toFixed(2))));
  await sleep(700);
  if (n === 2) check((await page.evaluate(() => window.__native.calls.filter((c) => c.name === 'pages' || c.name === 'image').length)) === asked, 'المرة الثانية من المحفوظ: لا سؤال للمصدر', `${before}`);
  const drawn = await page.screenshot(SHOTS ? { path: `${SHOTS}/viewer${n}.png` } : {});
  const ink = await page.evaluate(async (b64) => { const i = new Image(); i.src = `data:image/png;base64,${b64}`; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return [[8, 0.5], [0.5, 0.99], [0.98, 0.6]].map(([x, y]) => [...g.getImageData(x < 1 ? x * c.width : x, y * c.height, 1, 1).data].slice(0, 3)); }, drawn.toString('base64'));
  check((phone ? ink : [ink[1]]).every((p) => Math.max(...p) - Math.min(...p) > 20), `العارض (المرة ${round}): الصفحة حتى أسفل الشاشة بلونها، لا سواد المحادثة`, JSON.stringify(ink));
  const place = await page.evaluate(() => document.querySelector('.mt-scroll')?.scrollTop ?? -1);
  const leaving = await film(`back${n}`, () => page.locator('.fv [data-act="exit"]').tap());
  if (phone) check(!leaving.some((f) => f.list > 0.01), `الرجوع (المرة ${round}): قائمة الأصدقاء لا تظهر في أي من ${leaving.length} إطارًا`, JSON.stringify(leaving.map((f) => f.list.toFixed(2))));
  check(smooth(leaving.map((f) => f.frame), false) && smooth(leaving.map((f) => f.chat), true) && new Set(leaving.map((f) => f.frame.toFixed(1))).size > 4, `الرجوع (المرة ${round}): العارض يخفت فوق المحادثة، لا قطع`, JSON.stringify(leaving.map((f) => [f.frame.toFixed(2), f.chat.toFixed(2)])));
  await sleep(300);
  check(await page.evaluate((top) => !document.querySelector('.fv') && Boolean(document.querySelector('.mt:not(.is-asleep)')) && Math.abs((document.querySelector('.mt-scroll')?.scrollTop ?? -9) - top) < 2, place), `بعد الرجوع: المحادثة نفسها في مكانها`);
}
// زر الجوال كزر الشاشة، وبعده زر الجوال يغلق المحادثة إلى القائمة
await page.locator('.mt-frame').tap();
await sleep(900);
await page.evaluate(() => window.__app.emit('backButton', { canGoBack: false }));
await sleep(900);
check(await page.evaluate(() => !document.querySelector('.fv') && Boolean(document.querySelector('.mt'))), 'زر الجوال يغلق الفريم وحده');

// ── 27: ورقة الترشيح ──
const first = await page.evaluate(async () => {
  const foot = [...document.querySelectorAll('.mt-foot')].at(-1);
  foot.scrollIntoView({ block: 'center' });
  await new Promise((r) => setTimeout(r, 1200));
  foot.click();
  await new Promise((r) => requestAnimationFrame(r));
  const pv = document.querySelector('.pv');
  return { meta: pv?.querySelector('.pv-meta')?.textContent, desc: pv?.querySelector('.pv-desc')?.textContent, bones: pv?.querySelectorAll('.skeleton-line').length };
});
check(Boolean(first.meta) && Boolean(first.desc) && first.bones === 0, 'ورقة الترشيح ممتلئة من أول إطار', JSON.stringify(first));
await sleep(700);
if (SHOTS) await page.screenshot({ path: `${SHOTS}/preview.png` });
await page.evaluate(() => window.__app.emit('backButton', { canGoBack: false }));
await sleep(500);

// ── الرجوع من عمل إلى المحادثة: القائمة لا تظهر كذلك ──
await page.evaluate(() => [...document.querySelectorAll('.mt-stage')].at(-1)?.click());
await page.waitForFunction(() => Boolean(document.querySelector('#detail.active, .page.active:not(#majlis)')), null, { timeout: 8_000 }).catch(() => {});
await sleep(1500);
const home = await film('work-back', () => page.evaluate(() => window.__app.emit('backButton', { canGoBack: false })));
if (phone) check(!home.some((f) => f.list > 0.01) && home.at(-1).chat > 0.98, `الرجوع من عمل إلى المحادثة: القائمة لا تظهر في أي من ${home.length} إطارًا`, JSON.stringify(home.map((f) => [f.list.toFixed(2), f.chat.toFixed(2)])));
const closing = await film('chat-close', () => page.evaluate(() => window.__app.emit('backButton', { canGoBack: false })));
if (phone) check(closing.at(-1).list > 0.98 && smooth(closing.map((f) => f.list), true), 'إغلاق المحادثة: القائمة تظهر تحتها بتدرج', JSON.stringify(closing.map((f) => f.list.toFixed(2))));
if (h.log.errors.length) check(false, 'بلا خطأ JavaScript', h.log.errors[0]);
await h.close();
process.exit(failed ? 1 : 0);
