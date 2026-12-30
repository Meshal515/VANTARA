// Extracted from anime.js (createAnime) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { diagnosticsUi } from '../../lib/diagnostics-ui.js';
import { animeTitle } from '../../lib/anime-title.js';
import * as engine from '../../lib/anime-engine.js';
import { sourceLabel } from '../server-sheet.js';
import { createHumanSources, searchOnly } from '../human-sources.js';
import { discoveryDiagnostics, summarizeDiscovery } from '../../lib/discovery-diagnostics.js';

export function createAnimeSources(ctx) {
  const { FOUND_TTL, button, deps, el, readJson, state, toast, writeJson } = ctx;

  // ───────────── المصادر العربية والتشغيل ─────────────

  // نسخ كل أنمي في المصادر تُحفظ على الجهاز: الفتحة التالية تبدأ منها فورًا،
  // والبحث يتحدّث بصمت في الخلفية (كان يُعاد من الصفر مع كل دخول وخروج)
  const FOUND_KEY = 'vantara.anime.found.v2';

  // ‹2› stateful statements in between stay in anime.js
  const workScope = m => JSON.stringify([m.id, m._sourceCopy?.sourceId ?? null, m._sourceCopy?.url ?? null]);

  const sameWork = m => state.workFor === m.id && state.workScope === workScope(m);

  // نسخة واحدة لكل مصدر: بحث متدفق قد يختار للمصدر نفسه صفحة أخرى (حلقة بدل العمل) فتتراكم نسخه، وكل نسخة
  // تجهيز كامل (حلقات وروابط) في طابور المصدر نفسه. الأولى تبقى (الجلسة بدأت بها).
  // موسم العمل من هويته (AniList): مصدر CloudStream يجمع المواسم في صفحة واحدة، وإضافة Aniyomi تقسّم العمل مواسم، كانا يسقطان في البطاقة العامة
  // (SEASON_SELECTION_REQUIRED) لأن أحدًا لا يختار الموسم هنا كما في صفحة المصدر. المحرك يستعمله لذلك فقط.
  const seasonOf = (m) => [m.title, m.romaji, m.native, ...(m.synonyms ?? [])].map(t => animeTitle(t).season).find(Number.isInteger) ?? 1;

  // ‹3› stateful statements in between stay in anime.js
  const onePerSource = (copies) => copies.filter((copy, index) => copies.findIndex(c => c.sourceId === copy.sourceId) === index);

  const knownWork = (id) => {
    const hit = readJson(FOUND_KEY, {})[id];
    return hit?.work?.copies?.length && Date.now() - (hit.at ?? 0) < FOUND_TTL ? { ...hit.work, copies: onePerSource(hit.work.copies) } : null;
  };

  const keepWork = (id, work) => {
    const all = readJson(FOUND_KEY, {});
    all[id] = { work, at: Date.now() };
    const ids = Object.keys(all);
    if (ids.length > 300) for (const old of ids.sort((a, b) => all[a].at - all[b].at).slice(0, ids.length - 300)) delete all[old];
    writeJson(FOUND_KEY, all);
  };

  // ‹4› stateful statements in between stay in anime.js
  /** نسخ نص طويل في WebView: Clipboard API، وإن رُفض فتحديد نص مخفي ونسخه. */
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    try {
      const area = Object.assign(document.createElement('textarea'), { value: text });
      area.style.cssText = 'position:fixed;opacity:0;inset:0';
      document.body.append(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch { return false; }
  }

  function discoveryButton(m) {
    if (!diagnosticsUi.visible()) return null;
    return button('aw-link aw-discovery-debug', 'تشخيص الاكتشاف', () => deps.openSheet(body => {
      if (!diagnosticsUi.visible()) return;
      body.dataset.diagnosticSheet = '';
      const title = el('h3', null, 'تشخيص الاكتشاف — Debug');
      const output = el('pre');
      output.dir = 'auto';
      output.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;user-select:text';
      // الملخص أولًا (سطر لكل مصدر + ورقة السيرفرات) لأن الكامل أطول من أن يُنسخ من الجوال
      let full = false;
      const summary = () => summarizeDiscovery(discoveryDiagnostics(m.id).at(-1), {
        sheet: state.sheetFor?.id === m.id ? state.sheetFor.sheet : null, nameOf: (id) => sourceName(id) ?? id });
      const fullText = () => JSON.stringify(discoveryDiagnostics(m.id), null, 2);
      const refresh = () => { output.textContent = full ? fullText() : summary(); };
      void refreshSourceNames().then(refresh);
      const copy = (text) => copyText(text).then((ok) => toast(ok ? 'نُسخ' : 'تعذّر النسخ — حدّد النص يدويًا'));
      refresh();
      const toggle = button('aw-link', 'إظهار الكامل', () => { full = !full; toggle.textContent = full ? 'إظهار الملخص' : 'إظهار الكامل'; refresh(); });
      const actions = el('div');
      actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:12px;margin:8px 0';
      actions.append(button('aw-link', 'نسخ الملخص', () => copy(summary())), button('aw-link', 'نسخ الكامل', () => copy(fullText())),
        button('aw-link', 'تحديث', refresh), toggle);
      body.append(title, el('p', null, 'سطر لكل مصدر: هل سُئل، وماذا ردّ، وماذا قُبل ولماذا رُفض، ثم ورقة السيرفرات. السجل محلي ومحدود.'),
        actions, output);
    }, { tone: 'anime' }));
  }

  // ‹5› stateful statements in between stay in anime.js
  /** مصادر تحققت الآن تُسأل وحدها عن الأنمي المفتوح، وما وجدته ينضم لورقته. لا يُعاد البحث في بقية المصادر. */
  async function askVerified(ids) {
    const m = state.detail;
    const asked = state.workSearch;
    if (!m || !asked || asked.id !== m.id || !sameWork(m)) return;
    const { titles, queries } = await asked.names;
    await searchOnly(engine, {
      queries: engine.searchQueries([...titles, ...queries]), content: 'anime', ids, onHuman: (id) => human.note(id),
      take: (items) => { const work = engine.pickCopies(items, titles, { year: m.year ?? null, format: m.format ?? null }); if (work) asked.adopt(work); return Boolean(work); },
    });
  }
  // حدث الخلفية لا يفتح شيئًا ولا يرسم تنبيهًا: يُذكر في ورقة السيرفرات زرًا، ولا تُفتح صفحة التحقق إلا بضغطته
  const human = createHumanSources({ engine, el, button, linkClass: 'aw-link', toast, nameOf: (id) => sourceName(id), ask: askVerified });
  const offHuman = engine.onNeedsHuman((id) => { if (state.workFor != null && deps.currentPage?.() === 'anime') human.note(id); });

  /** زر «تحقّق» في شاشة صحة المصادر. */
  async function verifySource(id) {
    toast(`نفتح تحقق ${sourceName(id)}…`);
    human.note(id);
    if (await human.press(id)) toast(`تم التحقق من ${sourceName(id)}`);
  }

  const SOURCE_NAMES = {};

  const SOURCE_ICONS = {};

  // نسخ الإضافات تحمل اسم الإضافة في `title`؛ وإلا يُستخرج من مضيفها (torrentio ← Torrentio)
  const sourceName = (id) => sourceLabel(id, { names: SOURCE_NAMES, title: state.work?.copies?.find((c) => c.sourceId === id)?.title ?? null });

  // مصادر CloudStream تُسجَّل بعد الإقلاع: تُحدَّث الأسماء عند فتح الورقة والتشخيص، وإلا ظهرت «Cs3» أو عنوان العمل
  const refreshSourceNames = () => engine.sources().then((list) => {
    for (const s of list ?? []) { SOURCE_NAMES[s.id] = s.name; if (s.iconUrl) SOURCE_ICONS[s.id] = s.iconUrl; }
  }).catch(() => {});

  return { SOURCE_ICONS, SOURCE_NAMES, human, releaseHuman: () => { offHuman?.(); human.destroy(); }, discoveryButton, keepWork, knownWork, onePerSource, refreshSourceNames, sameWork, seasonOf, sourceName, verifySource, workScope };
}
