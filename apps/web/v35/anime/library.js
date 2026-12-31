// Extracted from anime.js (createAnime) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { homePlan } from '../../lib/home-layout.js';
import { diagnosticsUi } from '../../lib/diagnostics-ui.js';
import { cleanHome, fetchAnimeHome, relativeAr } from '../../lib/anime-meta.js';
import { stripIn } from '../motion.js';
import * as engine from '../../lib/anime-engine.js';

export function createAnimeLibrary(ctx) {
  const { HOME_KEY, STALE_MS, button, deps, el, localWatch, q, renderHome, renderLibrary, saveWatch, signedIn, state, toast, today, verifySource, watching } = ctx;

  /** حذف عمل من «آخر المشاهدات»: من الجهاز والحساب، ومن كل بطاقة ظاهرة له. */
  function removeWatch(w) {
    const all = localWatch();
    delete all[w.id];
    saveWatch(all);
    if (signedIn()) deps.sync.enqueue('view.remove', { seriesRef: `anime:${w.id}` });
    const ref = `anime:${w.id}`;
    for (const node of deps.root?.querySelectorAll?.('.an-hc') ?? []) {
      if (node.dataset.ref !== ref) continue;
      node.remove();
    }
    // الرئيسية تعرض آخر 10 أعمال: يأخذ التالي مكان المحذوف، ويختفي القسم إن فرغ السجل
    if (state.home && q('animeHome')?.querySelector('.an-rail--history')) renderHome(state.home);
    if (state.libraryTab === 'history' && !watching().length) renderLibrary();
    toast('حُذف من آخر المشاهدات');
  }

  // ‹2› stateful statements in between stay in anime.js
  /** صحة كل مصدر: النجاح، آخر نجاح/فشل، الزمن، الدومين الحالي، والكتالوج المحلوب. */
  async function renderSourcesHealth(box) {
    let list;
    let records;
    try {
      [list, records] = await Promise.all([engine.sources(), engine.health()]);
    } catch (e) {
      box.replaceChildren(el('p', 'an-note', `تعذّر قراءة المحرك: ${e?.message ?? e}`));
      return;
    }
    const byKey = Object.fromEntries((records ?? []).map((r) => [r.key, r]));
    const rows = (list ?? []).map((s) => {
      const r = byKey[`source:${s.id}`];
      const row = el('div', `an-src${s.enabled ? '' : ' off'}`);
      const total = (r?.ok ?? 0) + (r?.fail ?? 0);
      const rate = total ? Math.round(((r?.ok ?? 0) / total) * 100) : null;
      const mood = !s.enabled ? 'off' : r?.blocked ? 'blocked' : r && r.streak >= 3 ? 'down' : rate === null ? 'new' : rate >= 70 ? 'good' : 'weak';
      const top = el('div', 'an-src-top');
      top.append(el('i', `an-dot-state an-dot-state--${mood}`), el('b', null, s.name));
      if (diagnosticsUi.visible()) top.append(el('span', 'an-src-rate', rate === null ? '—' : `${rate}%`));
      const facts = [
        s.domain ? String(s.domain).replace(/^https?:\/\//, '') : null,
        diagnosticsUi.visible() && r?.latencyMs ? `${Math.round(r.latencyMs)} ms` : null,
        diagnosticsUi.visible() && r?.lastOkAt ? `آخر نجاح ${relativeAr(r.lastOkAt)}` : null,
        diagnosticsUi.visible() && r?.lastFailAt ? `آخر فشل ${relativeAr(r.lastFailAt)}` : null,
      ].filter(Boolean);
      const meta = el('div', 'an-src-meta', facts.join(' · '));
      meta.dir = 'ltr';
      row.append(top, meta);
      // السبب يظهر متى تعطّل المصدر أو لم ينجح قط (لا «0%» بلا تفسير)
      const why = s.disabledReason ?? s.loadError ?? r?.blocked ?? (r?.streak >= 3 || (r && !r.ok) ? r?.lastError : null);
      if (why) row.append(el('div', 'an-src-why', why));
      if (s.enabled) {
        const cat = s.catalog;
        const line = el('div', 'an-src-cat');
        line.append(el('span', null, cat ? `الكتالوج: ${cat.count} عمل · ${cat.pagesFetched} صفحة${cat.done ? ' · مكتمل' : ''}` : 'الكتالوج لم يُحلب بعد'));
        line.append(button('an-src-btn', cat?.done ? 'حدّث' : cat ? 'أكمل' : 'احلب الكتالوج', async () => {
          await engine.crawl(s.id);
          toast(`بدأ حلب كتالوج ${s.name}`);
        }));
        // تحقق إنسان من Cloudflare: يُحلّ هنا بضغطة، لا بالانتظار
        if (r?.blocked === 'cloudflare_interactive') line.append(button('an-src-btn an-src-btn--verify', 'تحقّق', async () => {
          await verifySource(s.id);
          void renderSourcesHealth(box);
        }));
        else if (r?.blocked) line.append(button('an-src-btn', 'أعد المحاولة', async () => {
          await engine.unblock(`source:${s.id}`);
          void renderSourcesHealth(box);
        }));
        const report = el('div', 'an-diag');
        if (diagnosticsUi.visible()) line.append(button('an-src-btn', 'تشخيص', () => runDiagnosis(s, report)));
        row.append(line);
        if (diagnosticsUi.visible()) row.append(report);
      }
      return row;
    });
    box.replaceChildren(...rows);
  }

  /** يفحص المصدر خطوة خطوة ويعرض أين ينكسر، مع نسخ التقرير لإرساله. */
  async function runDiagnosis(s, report) {
    if (!diagnosticsUi.visible()) return;
    report.replaceChildren(el('p', 'an-diag-wait', 'جارٍ الفحص… (قد يأخذ حتى دقيقة على شبكة بطيئة)'));
    let steps;
    try {
      steps = await engine.diagnose(s.id);
    } catch (e) {
      report.replaceChildren(el('p', 'an-src-why', `تعذّر الفحص: ${e?.message ?? e}`));
      return;
    }
    const mark = { ok: '✓', warn: '!', fail: '✕' };
    const rows = (steps ?? []).map((st) => {
      const li = el('div', `an-diag-row an-diag-row--${st.state}`);
      const detail = el('span', 'an-diag-detail', st.detail);
      detail.dir = 'auto';
      li.append(el('i', null, mark[st.state] ?? '·'), el('b', null, st.label), detail);
      return li;
    });
    const text = [`${s.name} — ${new Date().toISOString()}`, ...(steps ?? []).map((st) => `${mark[st.state] ?? '·'} ${st.label}: ${st.detail}`)].join('\n');
    const copy = button('an-src-btn', 'انسخ التقرير', () => {
      void navigator.clipboard?.writeText(text).then(() => toast('نُسخ التقرير'));
    });
    report.replaceChildren(...rows, copy);
    stripIn(rows);
  }

  // ‹3› stateful statements in between stay in anime.js
  /**
   * «اليوم» جاهز قبل الدخول: بيانات الرئيسية (المحفوظة، أو الحديثة إن قدُمت) ثم صورة البنر الافتراضي
   * وشعاره تُفكّ ويُحفظ اختياره (anime-today.js prewarm). في وقت الخمول فقط، ومرة لكل فتح للتطبيق.
   */
  let warmed = false;

  async function warmToday() {
    if (warmed) return;
    warmed = true;
    try {
      let data = state.home ?? cleanHome((await deps.readKv(HOME_KEY))?.value ?? null);
      if (!data?.week?.length || Date.now() - (data.fetchedAt ?? 0) >= STALE_MS) {
        try {
          data = await fetchAnimeHome();
          void deps.writeKv(HOME_KEY, data);
        } catch { /* بلا شبكة: المحفوظ يكفي */ }
      }
      // بنر اختار المستخدم مصدره: لا يُجهَّز بنر اليوم الذي لن يراه
      if (data?.week?.length && !homePlan('anime', deps.sync?.user?.userId ?? null).hero) await today().prewarm(data.week);
    } catch { /* تجهيز اختياري: لا يُفشل شيئًا */ }
  }

  return { removeWatch, renderSourcesHealth, warmToday };
}
