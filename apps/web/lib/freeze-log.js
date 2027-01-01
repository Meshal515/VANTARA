/**
 * مسجّل حبسات الواجهة على جهاز المستخدم نفسه (Debug وحده). مقطع المالك (31 ديسمبر 2026) فيه 14 ثانية لا يرد فيها السهم، ولا شيء في
 * التطبيق يعرف من حبسه. هنا كل حبسة بمدتها، وأين كان المستخدم وماذا لمس قبلها، والدالة التي أخذت الوقت (Long Animation Frames).
 *
 * وحبسة بلا كود من صفحتنا تُكتب كذلك: صفحة متصفح أخرى (إضافة، تحقق موقع) تعمل على خيط الواجهة نفسه.
 */
const KEY = 'vantara.freezes.v1';
export const FREEZE_MS = 120;
const TICK = 500, KEEP = 40;
const nameOf = (s) => `${s.sourceFunctionName || s.invoker || 'بلا اسم'} ${String(s.sourceURL ?? '').split('?')[0].split('/').slice(-2).join('/')}${s.sourceCharPosition >= 0 ? `:${s.sourceCharPosition}` : ''}`.trim();

export function createFreezeLog({ win = globalThis, storage = win.localStorage, where = () => '', now = () => Date.now() } = {}) {
  let list = [], timer = null, saving = null, last = 0, touched = null, frames = [], observer = null;
  try { list = JSON.parse(storage?.getItem(KEY) ?? '[]') ?? []; } catch { list = []; }
  if (!Array.isArray(list)) list = [];
  const save = () => { saving ??= setTimeout(() => { saving = null; try { storage?.setItem(KEY, JSON.stringify(list)); } catch { /* تشخيص لا بيانات */ } }, 1500); };
  const add = (ms, by) => {
    list = [...list, { at: now(), ms: Math.round(ms), page: String(where() ?? ''), tap: touched ? { what: touched.what, ago: now() - touched.at } : null, by }].slice(-KEEP);
    save();
  };
  const onTouch = (e) => { const n = e.target?.closest?.('[aria-label], button, a, [role="button"], .work-card'); touched = { at: now(), what: String(n?.getAttribute?.('aria-label') ?? n?.textContent ?? e.target?.className ?? '').trim().replace(/\s+/g, ' ').slice(0, 40) }; };
  const beat = () => {
    const at = win.performance.now(), gap = at - last - TICK;
    last = at;
    if (win.document?.hidden || gap < FREEZE_MS * 4) return;
    // إطار طويل يغطيها سُجّل بدالته. وما لم يغطه شيء ليس من كود صفحتنا
    setTimeout(() => { if (!frames.some((f) => f.start < at && f.end > at - gap - TICK)) add(gap, []); frames = frames.filter((f) => f.end > at - 5000); }, 60);
  };
  const wake = () => { last = win.performance.now(); };
  return {
    start() {
      if (timer) return;
      last = win.performance.now();
      timer = win.setInterval(beat, TICK);
      win.document?.addEventListener('pointerdown', onTouch, { capture: true, passive: true });
      win.document?.addEventListener('visibilitychange', wake);
      try {
        observer = new win.PerformanceObserver((seen) => {
          for (const e of seen.getEntries()) {
            if (e.duration < FREEZE_MS) continue;
            frames.push({ start: e.startTime, end: e.startTime + e.duration });
            const by = [...(e.scripts ?? [])].sort((a, b) => b.duration - a.duration).slice(0, 3).map((s) => `${Math.round(s.duration)}ms ${nameOf(s)}${s.forcedStyleAndLayoutDuration > 20 ? ` (تخطيط ${Math.round(s.forcedStyleAndLayoutDuration)})` : ''}`);
            const paint = e.renderStart > 0 ? Math.round(e.startTime + e.duration - e.renderStart) : 0;
            add(e.duration, paint > e.duration / 2 ? [...by, `رسم وتخطيط ${paint}ms`] : by);
          }
        });
        observer.observe({ type: 'long-animation-frame', buffered: true });
      } catch { observer = null; /* WebView أقدم من 123: المدة وحدها بلا الدالة */ }
    },
    stop() { win.clearInterval(timer); timer = null; observer?.disconnect(); win.document?.removeEventListener('pointerdown', onTouch, { capture: true }); win.document?.removeEventListener('visibilitychange', wake); },
    list: () => list.slice(),
    clear() { list = []; save(); },
    /** نص يُنسخ: الأحدث أولًا، والأطول ظاهر. */
    text(version = '', { engine = '', native = null } = {}) {
      const clock = (t) => new Date(t).toLocaleTimeString('en-GB');
      const rows = [...list].reverse().map((f) => `${clock(f.at)}  ${f.ms}ms  ${f.page}${f.tap && f.tap.ago < 20_000 ? `  بعد لمس «${f.tap.what}» بـ${(f.tap.ago / 1000).toFixed(1)}s` : ''}\n${f.by.length ? f.by.map((b) => `    ${b}`).join('\n') : '    لا كود من صفحتنا (صفحة متصفح أخرى، أو النظام)'}`);
      const phone = (native ?? []).map((b) => `قبل ${Math.round(b.agoMs / 1000)}s  ${b.ms}ms  ${(b.stack ?? []).slice(0, 4).join(' < ') || b.what}`);
      return [`وقفات VANTARA ${version}${engine ? ` · متصفح ${engine}` : ''}`.trim(), `${list.length} وقفة، أطولها ${Math.max(0, ...list.map((f) => f.ms))}ms`, ...rows, ...(native ? [`خيط أندرويد: ${phone.length} وقفة`, ...phone] : [])].join('\n');
    },
  };
}
/**
 * خيط أندرويد نفسه: هو الذي يمرر اللمس ويعرض الإطارات، ولا ترى وقفته أي أداة في الصفحة. ما طال عليه ومن كان ينفّذه (MainThreadWatch، مع «أظهر
 * التشخيصات» في Debug)، ونسخة المتصفح: خلل تمرير في نسخ بعينها لا يُعرف إلا بها.
 */
export async function phoneSide(win = globalThis) {
  const engine = /Chrome\/([\d.]+)/.exec(win.navigator?.userAgent ?? '')?.[1] ?? '';
  try { const { blocks } = await win.Capacitor.Plugins.SystemUi.mainThreadStalls(); return { engine, native: Array.isArray(blocks) ? blocks : null }; } catch { return { engine, native: null }; }
}
let one = null;
let whereNow = null;
/**
 * المسجّل الواحد للتطبيق. `where`: أين المستخدم الآن، من الواجهة الحالية وحدها. كان يبقى سؤال أول واجهة: بعد تبديل الحساب
 * يكتب صفحتها القديمة، ويمسكها كلها في الذاكرة (لقطة المحاكي، 1 يناير 2027). `leave(where)` مع هدمها.
 */
export const freezeLog = ({ where = null, ...options } = {}) => { if (where) whereNow = where; return (one ??= createFreezeLog({ ...options, where: () => whereNow?.() ?? '' })); };
freezeLog.leave = (where) => { if (whereNow === where) whereNow = null; };
