// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { diagnosticsUi } from '../../lib/diagnostics-ui.js';
import * as engine from '../../lib/anime-engine.js';
import { TYPE_AR, catalog } from '../../lib/cinema-meta.js';
import { explainCopies, queriesFor } from '../../lib/cinema-match.js';
import { REJECT_AR, STATE, STATE_AR, playState, searchState } from '../../lib/source-states.js';
import { matchCriteria, namesOf } from '../../lib/cinema-identity.js';

export function createCinemaSourcePerf(ctx) {
  const { SOURCE_NAMES, STATE_AR_ROUTE, deps, dropWarm, el, locate, pinnedHandle, playKey, q, resumePoint, text, warmUp } = ctx;
  // live: button, memory, paintDiagnosticEntry, state

  // ───────────── أداء المصادر (تشخيص) ─────────────
  // كل فتح عمل يُقاس: أول نتيجة، أول مطابقة، أول سيرفر، أول تشغيل صالح، لكل
  // مصدر. هنا تُعرض الأرقام، ومقياس يفتح عدة أفلام ومسلسلات واحدًا واحدًا.

  const ms = (v) => (v == null ? '—' : v < 1000 ? `${Math.round(v)}ms` : `${(v / 1000).toFixed(1)}s`);

  const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`);

  /** يفتح العمل كما يفتحه الشخص (بحث متدفق + تجهيز + فحص) وينتظر حتى يكتمل أو 45 ثانية. */
  function measureOne(m, season) {
    return new Promise((resolve) => {
      const w = warmUp(m, season, m.type === 'movie' ? 1 : 1);
      const t0 = Date.now();
      const end = () => {
        clearTimeout(timer);
        w.listeners.delete(check);
        const run = { ...w.run.run };
        dropWarm();
        resolve(run);
      };
      const check = () => {
        if (w.done || w.missing || w.closed) end();
      };
      const timer = setTimeout(end, Math.max(0, 45_000 - (Date.now() - t0)));
      w.listeners.add(check);
      check();
    });
  }

  async function benchmark(onProgress) {
    const [movies, series] = await Promise.all([
      catalog('movie', 'top').catch(() => []),
      catalog('series', 'top').catch(() => []),
    ]);
    const picks = [...movies.slice(0, 4), ...series.slice(0, 3)];
    for (let i = 0; i < picks.length; i++) {
      const m = picks[i];
      onProgress?.(i, picks.length, m);
      // بلا ذاكرة سابقة: نقيس المسار الكامل لا المسار السريع
      const key = playKey(m, m.type === 'series' ? 1 : null);
      ctx.memory.forget(key);
      ctx.state.works.get(key)?.cancel?.();
      ctx.state.works.delete(key);
      await measureOne(m, m.type === 'series' ? 1 : null);
    }
    onProgress?.(picks.length, picks.length, null);
  }

  // ‹2› stateful statements in between stay in cinema.js
  /** فحص كل مصدر خطوة خطوة بعنوان هذا العمل: يقول أين يتعطّل بالضبط. */
  /**
   * تتبّع المطابقة لهذا العمل بعينه، مصدرًا مصدرًا: الهوية ← الاستعلامات ←
   * ردّ المصدر ← النسخ المرشحة بدرجتها وسبب رفضها ← المطابقة ← السيرفرات
   * وحالتها. من جلسة البحث نفسها، بلا طلبات جديدة؛ ثم الفحص العميق بالمحرك.
   */
  function diagnoseSheet(m) {
    if (!diagnosticsUi.visible()) return;
    const season = m.type === 'series' ? ctx.state.season : null;
    const h = ctx.state.works.get(playKey(m, season));
    const crit = h?.criteria ?? matchCriteria(m, { season });
    deps.openSheet((body) => {
      const head = el('div', 'an-sheet-head');
      body.dataset.diagnosticSheet = '';
      head.append(el('div', 'an-sheet-kicker', 'فحص المصادر'), text('div', 'an-sheet-title', m.title));
      const id = el('ol', 'cn-diag-steps');
      const step = (cls, label, detail) => {
        const li = el('li', `cn-diag-${cls}`);
        li.append(el('b', null, label), text('span', null, detail ?? ''));
        return li;
      };
      id.append(
        step('ok', 'الهوية', [m.id, TYPE_AR[m.type], m.year, season ? `الموسم ${season}` : null].filter(Boolean).join(' · ')),
        step('ok', 'الأسماء', namesOf(m).join(' · ')),
      );
      if (crit.sharedNames?.length) id.append(step(crit.primary ? 'ok' : 'warn', 'إخوة الاسم', `${crit.primary ? 'الأشهر بينها' : 'يوجد عمل أشهر بنفس الاسم'} · سنواتهم ${crit.namesakeYears.join('، ') || '—'}`));
      id.append(step('ok', 'الاستعلامات', queriesFor(crit.title, crit).join(' | ')));
      const list = el('div', 'cn-diag');
      body.append(head, id, list);
      const warm = ctx.state.warm?.key === playKey(m, season) ? ctx.state.warm : null;
      const candidates = h?.candidates?.() ?? [];
      void (async () => {
        const all = (await engine.sources().catch(() => null)) ?? [];
        const mine = all.filter((x) => x.content === 'cinema' && x.enabled);
        if (!mine.length) {
          list.append(el('p', 'cn-note', 'لا مصادر سينما مفعّلة في المحرك — حدّث التطبيق.'));
          return;
        }
        for (const src of mine) {
          const box = el('section', 'cn-diag-src');
          box.append(el('h4', null, src.name ?? SOURCE_NAMES[src.id] ?? src.id));
          const steps = el('ol', 'cn-diag-steps');
          box.append(steps);
          list.append(box);
          const rec = h?.found?.sources?.[src.id];
          const st = searchState(rec);
          const cls = st === STATE.MATCHED ? 'ok' : st === STATE.SOURCE_RESPONDED_NO_MATCH ? 'warn' : st === STATE.SEARCHING ? 'wait' : 'fail';
          steps.append(step(cls, STATE_AR[st], rec ? [`${rec.items} نتيجة`, rec.searchMs != null ? `${rec.searchMs}ms` : null, rec.error].filter(Boolean).join(' · ') : ''));
          const judged = explainCopies(candidates.filter((c) => c.sourceId === src.id), crit).sort((a, b) => Number(b.ok) - Number(a.ok) || b.score - a.score);
          for (const j of judged.slice(0, 6)) {
            steps.append(step(j.ok ? 'ok' : 'fail', `${j.ok ? '✓' : '✗'} ${j.score.toFixed(2)}`, `${j.copy.title}${j.ok ? '' : ` — ${REJECT_AR[j.reason] ?? j.reason}`}`));
          }
          if (st === STATE.MATCHED && warm) {
            const routes = warm.routes.filter((r) => r.sourceId === src.id);
            const ps = playState(routes, { done: warm.done });
            steps.append(step(ps === STATE.PLAYABLE ? 'ok' : ps === STATE.SEARCHING ? 'wait' : 'fail', STATE_AR[ps], routes.map((r) => `${r.server ?? r.name ?? '؟'}${r.quality ? ` ${r.quality}p` : ''}: ${STATE_AR_ROUTE[r.state] ?? r.state}${r.state === 'READY' && r.probed !== true ? ' (لم يُفحص)' : ''}`).join(' · ')));
          }
          const deep = ctx.button('cn-link', 'فحص عميق', async () => {
            deep.disabled = true;
            const out = await engine.diagnose(src.id, crit.title).catch((e) => [{ label: 'الفحص', state: 'fail', detail: String(e?.message ?? e) }]);
            deep.replaceWith(...(out ?? []).map((x) => step(x.state, x.label, x.detail ?? '')));
          });
          steps.append(deep);
        }
      })();
    }, { tone: 'cinema' });
  }

  async function paintSources(m, season) {
    const host = q('cinemaSources');
    if (!host) return;
    // قرار المالك (9 نوفمبر): صفحة العمل لا تعرض حالة المصادر إطلاقًا (لا هيكل تحميل، ولا «متاح عبر»، ولا
    // ملاحظة الويب) كما في الأنمي؛ حالتها في ورقة السيرفرات عند التشغيل. السطر فارغ فيختفي (:empty)،
    // ولا يظهر إلا ما يُختار فعلًا: النتائج القريبة وفحص المطوّر
    host.replaceChildren();
    if (!engine.available()) { host.dataset.state = 'web'; return; }
    host.dataset.state = 'loading';
    host.setAttribute('aria-busy', 'true');
    const found = await locate(m, season);
    host.removeAttribute('aria-busy');
    if (q('cinemaSources') !== host || ctx.state.detail?.id !== m.id || (m.type === 'series' && ctx.state.season !== season)) return;
    if (!found || !found.copies.length) {
      // قرار المالك (9 نوفمبر): لا سطر حالة ولا «ابحث مجددًا» تحت «شاهد». مهلة بلا رد لا تُحفظ
      // (locateHandle)، فلمسة «شاهد» تبحث من جديد؛ ويبقى ما يُختار فعلًا: النتائج القريبة وفحص المطوّر
      host.dataset.state = 'none';
      const nodes = [];
      if (found?.near?.length) {
        const near = el('div', 'cn-near');
        near.append(el('span', 'cn-near-label', 'نتائج قريبة — اختر الصحيح:'));
        for (const c of found.near) {
          const b = ctx.button('cn-near-item', '', async () => {
            b.disabled = true;
            pinnedHandle(m, season, c);
            dropWarm();
            await paintSources(m, season);
            const p = resumePoint(m);
            if (m.type === 'movie' || p.season === season) warmUp(m, season, m.type === 'movie' ? 1 : p.episode);
          });
          b.append(text('b', null, c.title), el('span', null, SOURCE_NAMES[c.sourceId] ?? c.sourceId));
          near.append(b);
        }
        nodes.push(near);
      }
      host.replaceChildren(...nodes);
      ctx.paintDiagnosticEntry();
      return;
    }
    host.dataset.state = 'found';
  }

  /** تجهيز ما ستشاهده من هذه الصفحة: الفيلم، أو حلقة المتابعة في موسمها الظاهر. */
  function startWarm(m) {
    if (!engine.available() || !m?.id) return;
    const p = resumePoint(m);
    if (m.type === 'series' && p.season !== ctx.state.season) return;
    warmUp(m, m.type === 'series' ? p.season : null, m.type === 'movie' ? 1 : p.episode);
  }

  return { benchmark, diagnoseSheet, ms, paintSources, pct, startWarm };
}
