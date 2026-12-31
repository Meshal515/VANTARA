// بوابة الانتقال الواحد (المالك، 31 ديسمبر 2026): التطبيق الحقيقي في Chromium، ومعالج مبطأ 6×.
//   node tools/ui-qa/page-motion-gate.mjs [phone|pc]      QA_WEB=<مجلد نسخة أخرى> لقياس قديمة
// لكل باب، في كل إطار من الفتح والرجوع:
//   1. ما هو ثابت في الصفحة الجديدة (عنوان، حقل ونصه، تبويبات، زر رجوع) موجود من أول إطار بشفافية صفحته: لا «فجأة».
//   2. لا شيء يطير: لا عنصر فوق الصفحات إلا الستار والشريط.
//   3. صفحة واحدة شبه شفافة، والأخرى ثابتة.  4. لا إطار أطول من 50ms أثناء الحركة.  5. لا يبقى شيء بعد الوصول.
// Chromium لا يثبت WebView أندرويد.
import { openApp } from './transition-judge.mjs';

const size = process.argv[2] ?? 'phone', CPU = Number(process.env.CPU ?? 6), LIMIT = 50;
const DOORS = [
  ['اكتشف ← البحث', '#worldDiscover .dw-find-open', 'discover'],
  ['اكتشف ← تصنيف', '#worldDiscover .dw-door', 'discover'],
  ['اكتشف ← مشهد عريض', '#worldDiscover .dw-because-head', 'discover'],
  ['تصنيف ← عمل', '#discoverList .dw-po', 'discoverList'],
  ['تصنيف ← عمل ثانٍ', '#discoverList .dw-po ~ .dw-po ~ .dw-po', 'discoverList'],
];
const a = await openApp({ size, section: 'manga', slow: 1 });
const cdp = await a.page.context().newCDPSession(a.page);
await a.run(() => { if (!document.querySelector('.rail [data-key="discover"], .rail [data-arg="discover"]')) document.querySelector('[data-act="openDrawer"]')?.click(); [...document.querySelectorAll('.drawer [data-key="discover"], [data-page="discover"]')].find((n) => n.offsetParent)?.click(); });
await a.wait(2600);

const film = (sel) => a.run((s) => new Promise((done) => {
  const t0 = performance.now(), out = [];
  let last = t0;
  if (s) {
    const n = document.querySelector(s);
    n.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = n.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    (n.contains(hit) ? hit.closest('button, a, [role=button]') : n).click();
  } else window.__shell.handleBack();
  const alpha = (n) => { let o = 1; for (let x = n; x?.nodeType === 1; x = x.parentElement) o *= Number(getComputedStyle(x).opacity); return o; };
  const STILL = 'h1, input:not([type=file]), [role=tablist], [data-act=back], .dw-back, .aw-bar button';
  const name = (n) => (n.getAttribute('aria-label') || n.placeholder || n.textContent || n.className || n.tagName).trim().slice(0, 24);
  const frame = () => {
    const t = performance.now(), top = document.querySelector('.page-in, .page-over'), veil = document.querySelector('.page-veil');
    // تتحرك فعلًا: مضى من زمنها شيء. الإطار الذي يرسم الصفحة أول مرة قبل بدئها ليس منها
    const moving = Boolean(top && top.getAnimations().some((x) => x.playState === 'running' && x.effect?.target === top && (x.currentTime ?? 0) > 8));
    const page = document.querySelector('.page.active'), po = Number(getComputedStyle(page).opacity);
    const still = [...page.querySelectorAll(STILL)].filter((n) => { const r = n.getBoundingClientRect(); return r.width && r.bottom > 0 && r.top < innerHeight; }).map((n) => [name(n), Number((alpha(n) / Math.max(po, 0.001)).toFixed(2))]);
    const half = [...document.querySelectorAll('.page')].filter((n) => { const o = Number(getComputedStyle(n).opacity); return o > 0.02 && o < 0.98 && n.offsetParent !== undefined && getComputedStyle(n).display !== 'none'; }).length;
    const loose = [...document.body.children, ...document.querySelector('.v35').children].filter((n) => n.matches('.jt-air, .page-cover, .mo-fly, .join-still')).length;
    out.push({ t: Math.round(t - t0), d: Math.round(t - last), moving, wait: Boolean(veil) && !moving, po, still, half, loose });
    last = t;
    if (t - t0 < 1500) requestAnimationFrame(frame); else done({ out, left: document.querySelectorAll('.page-veil, .page-in, .page-out, .page-over, .page-under').length });
  };
  requestAnimationFrame(frame);
}), sel);

let bad = 0;
const judge = (label, { out, left }) => {
  const move = out.filter((f, i) => f.moving && out[i - 1]?.moving), issues = [];
  const slow = Math.max(0, ...move.map((f) => f.d));
  if (!move.length) issues.push('لم تتحرك الصفحة');
  if (slow > LIMIT) issues.push(`إطار ${slow}ms أثناء الحركة`);
  if (out.some((f) => f.half > 1)) issues.push('صفحتان شبه شفافتين معًا');
  if (out.some((f) => f.loose)) issues.push('عنصر يطير فوق الصفحات');
  if (left) issues.push(`بقي ${left} بعد الوصول`);
  // الثابت في آخر إطار يجب أن يكون موجودًا بشفافية صفحته من أول إطار تظهر فيه
  const seen = out.filter((f) => f.moving && f.po > 0.05), first = seen[0];
  for (const [n, o] of out.at(-1).still) {
    const at = first?.still.find(([m]) => m === n);
    if (first && !at) issues.push(`«${n}» لم يكن في أول إطار`);
    else if (at && Math.abs(at[1] - o) > 0.05) issues.push(`«${n}» بشفافية ${at[1]} في أول إطار ثم ${o}`);
  }
  bad += issues.length ? 1 : 0;
  const start = out.find((f) => f.moving)?.t, end = out.filter((f) => f.moving).at(-1)?.t;
  console.log(`${issues.length ? 'FAIL' : 'ok  '} ${label}: يبدأ ${start}ms وينتهي ${end}ms، أطول إطار في الحركة ${slow}ms (${move.length} إطارًا)${issues.length ? '\n       ' + [...new Set(issues)].join(' · ') : ''}`);
};
for (const [label, sel, home] of DOORS) {
  if (home === 'discoverList' && !await a.run(() => document.querySelector('#discoverList.active'))) { await a.run(() => document.querySelector('#worldDiscover .dw-door').click()); await a.wait(3000); }
  await a.run((s) => document.querySelector(s).scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' }), sel); await a.wait(700);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  judge(label, await film(sel)); await a.wait(1800);
  judge(`${label}، رجوع`, await film(null)); await a.wait(900);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
}
if (a.log.errors.length) { bad += 1; console.log('أخطاء الصفحة:', a.log.errors.slice(0, 3)); }
await a.close();
console.log(bad ? `\n${bad} انتقالًا فيه عيب` : '\nانتقال واحد في كل الأبواب');
process.exit(bad ? 1 : 0);
