/**
 * «إنجليزي فقط»: أعمال مصادرك الإنجليزية التي لا نسخة عربية لها في مصادرك (قرار المالك، 2 يناير 2027).
 *
 * لا يُجهَّز فصل ولا يُصرف شيء: العمل يُفتح ويُقرأ كغيره، ومن عنده مفتاح الترجمة يقرؤه بالعربي.
 * القائمة تُبنى في الخلفية عملًا عملًا وتُحفظ، فما ظهر مرة يظهر فورًا. ولا يدخلها عمل إلا بعد أربعة أبواب بهذا الترتيب، الأرخص أولًا:
 * AniList، ثم MangaDex، ثم صفحته في مصدره (spotless.js)، ثم السؤال عنه في مصادرك العربية. من لم يُجب بابه ينتظر، ولا يظهر.
 */
import { RULES, askAniList, askMangaDex, sourceStain } from '../lib/spotless.js';

const DAY = 86_400_000;
/** المرفوض لوساخته لا يُسأل عنه ثانية ما دامت القواعد نفسها. وما سواه قد يتغير. */
const AGAIN = { unknown: 14 * DAY, unwitnessed: 14 * DAY, arabic: 30 * DAY, unsure: DAY / 8 };
const RECHECK = 14 * DAY; // عمل ظاهر قد يصل للعربية
const KEPT = 120, REMEMBERED = 2500, BATCH = 10;
/** AniList 30 طلبًا في الدقيقة للتطبيق كله: هذا القسم يأخذ ثلثها، والزحمة ينتظرها ثم يكمل. */
const PACE = 6000, CROWDED = 65_000;
/** أعمال تُحكم معًا: أبوابها شبكة لا جهاز، وواحدًا واحدًا كان أول عمل يتأخر دقائق (المالك، 2 يناير 2027: «حدثت وما لقيت إنجليزي فقط»). */
const TOGETHER = 3;
export const KINDS = Object.freeze({ KR: 'مانهوا', JP: 'مانجا', CN: 'مانها', TW: 'مانها' });

const keyOf = (w) => String(w?._work?.key ?? w?.id ?? '');
const nameOf = (w) => w?.title?.english ?? w?.title?.romaji ?? w?._work?.title ?? '';
const blank = () => ({ v: RULES, page: 0, more: true, at: 0, seen: {}, shown: [], shelf: null });

/** العمل كما يُعرض: نسخه من المصدر، وفنّه ومعلوماته الرسمية من AniList. */
export function dressed(item, media, at) {
  const cover = media.coverImage?.extraLarge ?? media.coverImage?.large ?? item.coverImage?.large ?? null;
  return {
    ...item, title: { ...item.title, english: media.title?.english ?? nameOf(item) }, countryOfOrigin: media.countryOfOrigin ?? null, genres: media.genres ?? [], status: media.status ?? item.status ?? null,
    chapters: media.chapters ?? null, averageScore: media.averageScore ?? null, popularity: media.popularity ?? null, startDate: { year: media.startDate?.year ?? null },
    coverImage: { extraLarge: cover, large: cover, medium: media.coverImage?.large ?? cover, color: media.coverImage?.color ?? null }, wideBanner: media.bannerImage ?? null, _checkedAt: at,
  };
}

/**
 * @param deps `candidates(page)`، `details(w)`، `arabic(w)`، `shelf()` من works.js؛ `store` {read,write}؛ `rest(ms)` تعود حين لا يُزعج
 * العمل أحدًا، وتعود false لتتوقف الجولة؛ `allowed(w)` بوابة العرض الأخيرة (محذوف، أو كُشف بعد فتحه).
 */
export function createEnglishOnly({ candidates, details, arabic, shelf, store, rest, allowed = () => true, hurry = () => false, ask = askAniList, witness = askMangaDex, now = () => Date.now(), onChange = () => {}, onProgress = () => {} }) {
  let state = null, running = null, want = 0, queue = [], loading = null;
  /** ما فُحص في هذه الزيارة، وما لم يُعرف لأن مصادرك العربية لم ترد: تقوله الصفحة بدل شاشة صامتة. */
  const tally = { checked: 0, unsure: 0 };
  const load = () => (loading ??= Promise.resolve(store.read()).catch(() => null).then((saved) => {
    // قاعدة تغيّرت: ما حُكم له بالقديمة لا يُعرض حتى يُحكم له بالجديدة
    state = saved?.v === RULES && Array.isArray(saved.shown) ? { ...blank(), ...saved } : blank();
    return state;
  }));
  const save = () => {
    const seen = Object.entries(state.seen);
    if (seen.length > REMEMBERED) state.seen = Object.fromEntries(seen.sort((a, b) => b[1].at - a[1].at).slice(0, REMEMBERED));
    // صفحة بقي منها من لم يُحكم له تُقرأ ثانية: طابورها في الذاكرة وحدها، وإغلاق التطبيق كان يُضيعهم
    const left = queue.length ? { page: Math.max(0, state.page - 1), more: true } : null;
    return Promise.resolve(store.write(JSON.parse(JSON.stringify({ ...state, ...left })))).catch(() => {});
  };
  const items = () => (state?.shown ?? []).filter(allowed);
  const due = (key) => { const hit = state.seen[key]; if (!hit) return true; const wait = AGAIN[hit.why]; return Boolean(wait) && now() - hit.at > wait; };
  const refuse = (w, why) => { state.seen[keyOf(w)] = { why, at: now() }; };
  const show = (w) => { const key = keyOf(w); delete state.seen[key]; state.shown = [...state.shown.filter((x) => keyOf(x) !== key), w].slice(-KEPT); state.seen[key] = { why: 'shown', at: now() }; };
  const hide = (w, why) => { const key = keyOf(w), had = state.shown.length; state.shown = state.shown.filter((x) => keyOf(x) !== key); refuse(w, why); if (state.shown.length !== had) onChange(items()); };

  /** مصادرك تغيّرت: عمل مصدره أُزيل يذهب، ومصدر إنجليزي جديد يُقرأ، ومصدر عربي جديد يُسأل عن كل ما هو ظاهر. */
  async function settle() {
    const mine = await shelf(), was = state.shelf;
    const have = new Set(mine.english), before = state.shown.length;
    state.shown = state.shown.map((w) => ({ ...w, _work: { ...w._work, editions: (w._work?.editions ?? []).filter((e) => have.has(String(e.sourceId))) } })).filter((w) => w._work.editions.length);
    if (state.shown.length !== before) onChange(items());
    // كل أسبوع من أول القائمة: الأشهر يتغير
    if (!was || was.english.join() !== mine.english.join() || (!state.more && now() - state.at > 7 * DAY)) { Object.assign(state, { page: 0, more: true }); queue = []; }
    if (was && mine.arabic.some((id) => !was.arabic.includes(id))) state.shown = state.shown.map((w) => ({ ...w, _checkedAt: 0 }));
    state.shelf = mine;
    return mine.english.length > 0;
  }

  async function judge(w, verdict) {
    if (verdict.why) return refuse(w, verdict.why === 'unknown' || verdict.why === 'undescribed' ? 'unknown' : `dirty:${verdict.why}`);
    const dex = await witness(nameOf(w), verdict.media.id) ?? await witness(verdict.media.title?.romaji ?? nameOf(w), verdict.media.id);
    if (!dex) return refuse(w, 'unwitnessed');
    if (dex.why) return refuse(w, `dirty:${dex.why}`);
    if (dex.arabic) return refuse(w, 'arabic');
    const stain = sourceStain(await details(w));
    if (stain) return refuse(w, `dirty:${stain}`);
    const ready = dressed(w, verdict.media, now()), found = await arabic(ready);
    if (found.found) return refuse(w, 'arabic');
    if (!found.sure) return refuse(w, 'unsure');
    show(ready);
    onChange(items());
  }

  async function round() {
    await load();
    if (!(await settle())) return save();
    // ما ظهر منذ أسبوعين: هل وصل للعربية؟
    for (const w of state.shown.filter((x) => now() - (x._checkedAt ?? 0) > RECHECK).slice(0, 4)) {
      if (!(await rest(0))) return save();
      const again = await arabic(w);
      if (again.found) hide(w, 'arabic'); else if (again.sure) w._checkedAt = now();
    }
    let pace = 0, tries = 0;
    while (items().length < want) {
      if (!(await rest(queue.length ? pace : 300))) break;
      if (!queue.length) {
        if (!state.more) break;
        const next = await candidates(state.page + 1);
        if (!next.answered) break; // لم يرد مصدر واحد: الصفحة نفسها في الجولة التالية
        Object.assign(state, { page: state.page + 1, more: next.hasNextPage && state.page < 30, at: now() });
        queue = next.items.filter((w) => nameOf(w) && due(keyOf(w)));
        continue;
      }
      const batch = queue.slice(0, BATCH);
      let verdicts;
      try { verdicts = await ask(batch.map(nameOf)); pace = hurry() ? PACE / 2 : PACE; tries = 0; } catch (error) { tries += 1; pace = CROWDED; if (tries > 3) throw error; continue; }
      queue = queue.slice(batch.length);
      const line = batch.filter((w) => verdicts.get(nameOf(w))); // ما لم يُجب عنه يعود مع صفحته
      let stopped = false;
      const clerk = async () => {
        for (let w = line.shift(); w && !stopped; w = line.shift()) {
          const verdict = verdicts.get(nameOf(w));
          if (!verdict.why && !(await rest(250))) { stopped = true; return; }
          // عمل واحد تعذّر بابه لا يوقف غيره، ولا يدخل
          try { await judge(w, verdict); } catch { refuse(w, 'unsure'); }
          tally.checked += 1;
          if (state.seen[keyOf(w)]?.why === 'unsure') tally.unsure += 1;
        }
      };
      await Promise.all(Array.from({ length: TOGETHER }, clerk));
      await save();
      onProgress();
      if (stopped) return;
    }
    await save();
  }

  return {
    load: async () => { await load(); return items(); },
    items,
    /** يطلب `n` عملًا على الأقل. جولة واحدة في الوقت الواحد، وما تعذّر (شبكة، AniList مزدحم) يُكمل في الاستيقاظ التالي. */
    wake: (n = 24) => { want = Math.max(want, n); return (running ??= round().catch(() => save()).finally(() => { running = null; })); },
    drop: (w, why = 'arabic') => { if (state) { hide(w, why); void save(); } },
    get done() { return Boolean(state && !state.more && !queue.length); },
    get busy() { return Boolean(running); },
    get tally() { return { ...tally }; },
  };
}
