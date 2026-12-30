/**
 * ما بقي أجنبيًا في صفحة اكتمل نصها، ولماذا. القاعدة الأولى: ليس كل شيء يُترجم. ما قالت Luna إنه مؤثر أو لافتة أو حقوق أو علامة
 * موقع تركته بقصد: ليس هنا، ولا يُعاد، ولا يُحسب نقصًا.
 *
 * والسجل: ما بقي، وما أصلحته المراجعة، وما أصلحته ضغطة القارئ، على الجهاز وحده (`tl-left-v1`)، ويخرج مع «انسخ التقرير» فقط.
 */
import { readKv, writeKv } from './chapter-store.js';

const BY_CHOICE = new Set(['sfx', 'credit', 'sign']);
/** «لا كلام هنا» من قاعدة على الجهاز، بقراءة أضعف من هذا: قد يكون كلامًا لم يفهمه. */
const SURE_NOTHING = 0.9;
const said = (hit) => typeof hit?.arabic === 'string' && Boolean(hit.arabic.trim());

/** «عربي» ليس عربيًا: بلا حرف عربي، أو كلمة أجنبية باقية وسطه. اختصار قصير (AI، DNA) كلام عادي. */
export function stillForeign(arabic) {
  const text = String(arabic ?? '');
  if (!/\p{L}/u.test(text)) return false;
  return !/\p{sc=Arab}/u.test(text) || /\p{sc=Latin}{4,}|[\p{sc=Hang}\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Cyrl}\p{sc=Thai}]/u.test(text);
}

/** لماذا بقيت هذه المنطقة، أو null: لها عربي، أو تُركت بقصد، أو لا كلام فيها. */
function whyLeft(region, hit) {
  const status = region.status ?? 'pending';
  if (status === 'skipped:unreadable') return 'unreadable';
  if (status === 'skipped:no_text') return Number(region.confidence ?? 1) < SURE_NOTHING ? 'rule' : null;
  // `left`: قالت Luna لماذا تركتها
  if (status !== 'pending' || hit?.left) return null;
  // له عربي = ليس باقيًا، ولو كانت قراءته ضعيفة: صورته أُرسلت مع أول سؤال، ولا يتبدل كلام تقرؤه
  if (said(hit)) return stillForeign(hit.arabic) ? 'foreign' : null;
  if (region.needsEyes && !Number.isInteger(region.crop)) return 'no_crop';
  if (!hit) return region.source || region.needsEyes ? 'unanswered' : null;
  return BY_CHOICE.has(hit.kind) ? null : 'blank';
}
/** `[{ region, why }]` بعد الرد النهائي. */
export const leftovers = (regions = [], reply = null) => {
  const hits = new Map((reply?.regions ?? []).map((r) => [r.id, r]));
  return regions.flatMap((region) => { const why = whyLeft(region, hits.get(region.id)); return why ? [{ region, why }] : []; });
};

// ───────────────────────── السجل الصامت ─────────────────────────

const KEY = 'tl-left-v1';
export const LEFT_LIMIT = 150;
const LEFT_CHARS = 400_000;
export const WHY = {
  unanswered: 'لم يصل لها جواب', blank: 'رجعت فارغة', foreign: 'رجعت بلغة أجنبية', rule: 'عُدّت بلا كلام', unreadable: 'لم تُقرأ',
  no_crop: 'زادت على ورقة الصفحة', undetected: 'لم يرها الجهاز', chosen: 'تُركت بقصد', page: 'الصفحة كلها لم تُقرأ', draw: 'عربيها لم يُرسم',
};
const OUTCOME = { left: 'بقيت', review: 'أصلحتها المراجعة', touch: 'أصلحتها ضغطتك' };

export async function readLeft() {
  const list = (await readKv(KEY).catch(() => null))?.value;
  return Array.isArray(list) ? list : [];
}
let turn = Promise.resolve();
/** `{ id, at, chapterKey, chapterNumber, pageIndex, why, outcome, source, arabic?, crop? }`. المنطقة نفسها سطر واحد: آخر حال لها. */
export function recordLeft(entries) {
  if (!entries.length) return turn;
  turn = turn.then(async () => {
    const keyOf = (e) => `${e.chapterKey}#${e.pageIndex}#${e.id}`;
    const fresh = new Set(entries.map(keyOf));
    const list = [...(await readLeft()).filter((e) => !fresh.has(keyOf(e))), ...entries].slice(-LEFT_LIMIT);
    let size = 0;
    let from = list.length;
    while (from > 0 && size + JSON.stringify(list[from - 1]).length <= LEFT_CHARS) { from -= 1; size += JSON.stringify(list[from]).length; }
    await writeKv(KEY, list.slice(from));
  }).catch(() => {});
  return turn;
}
export const clearLeft = () => (turn = turn.then(() => writeKv(KEY, [])).catch(() => {}));

/** أسطر السجل في التقرير: عدد لكل سبب، ثم آخر ما كان. */
export function leftReport(list, limit = 40) {
  if (!list.length) return '';
  const lines = ['', 'ما بقي أجنبيًا وما أُصلح (على جوالك وحده، ما تُرك بقصد ليس هنا):'];
  for (const outcome of Object.keys(OUTCOME)) {
    const mine = list.filter((e) => e.outcome === outcome);
    if (!mine.length) continue;
    const why = {};
    for (const e of mine) why[e.why] = (why[e.why] ?? 0) + 1;
    lines.push(`  ${OUTCOME[outcome]}: ${mine.length} · ${Object.entries(why).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${WHY[k] ?? k} ${n}`).join(' · ')}`);
  }
  for (const e of list.slice(-limit).reverse()) {
    const text = String(e.source ?? '').trim().replace(/\s+/g, ' ').slice(0, 90);
    lines.push(`  ${e.chapterNumber != null ? `فصل ${e.chapterNumber} ` : ''}صفحة ${e.pageIndex + 1}: ${WHY[e.why] ?? e.why}${text ? ` · «${text}»` : ''} · ${OUTCOME[e.outcome]}${e.arabic ? `: «${String(e.arabic).slice(0, 90)}»` : ''}`);
  }
  return lines.join('\n');
}

/** مقصوصة صغيرة لعين المالك: عرضها 160 بكسلًا. null = لا تُقرأ الصورة هنا. */
export async function thumbOf(src, [x1, y1, x2, y2]) {
  try {
    const pad = Math.max(8, (y2 - y1) * 0.15);
    const [x, y] = [Math.max(0, Math.round(x1 - pad)), Math.max(0, Math.round(y1 - pad))];
    const [w, h] = [Math.max(1, Math.round(x2 + pad - x)), Math.max(1, Math.round(y2 + pad - y))];
    const s = Math.min(1, 160 / w, 160 / h);
    const part = await createImageBitmap(await (await fetch(src)).blob(), x, y, w, h, { resizeWidth: Math.max(1, Math.round(w * s)), resizeHeight: Math.max(1, Math.round(h * s)) });
    const canvas = document.createElement('canvas');
    canvas.width = part.width;
    canvas.height = part.height;
    canvas.getContext('2d').drawImage(part, 0, 0);
    part.close();
    return canvas.toDataURL('image/jpeg', 0.6);
  } catch { return null; }
}
