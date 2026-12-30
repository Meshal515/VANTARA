/**
 * آخر ما عُرض في «آخر التحديثات» على الرئيسية، يُقرأ في الإقلاع بلا انتظار: مخزن الجهاز خلف جسر أندرويد، ورده ينتظر خيط
 * الواجهة وهو في أول إطاراته، فكان القسم فارغًا ثانية أو أكثر على جوال بطيء. نسخة عرض فقط، والمخزن يحل محلها حين يرد.
 * مفتاح واحد لآخر حساب: حساب آخر لا يقرأها، ولا تكبر بعدد الحسابات.
 */
import { adultTitle, isBlockedKey } from '../../lib/adult-filter.js';

const KEY = 'vantara.home.updates.v1';
const LIMIT = 8;

export function readSavedUpdates(account, storage = globalThis.localStorage) {
  try {
    const saved = JSON.parse(storage.getItem(KEY) ?? 'null');
    if (saved?.account !== account || !Array.isArray(saved.groups)) return [];
    return saved.groups.filter((g) => g?.work && g.title && !adultTitle(g.title) && !isBlockedKey(g.work));
  } catch { return []; }
}

export function saveUpdates(account, groups, storage = globalThis.localStorage) {
  const kept = groups.slice(0, LIMIT).map((g) => ({ ...g, events: (g.events ?? []).slice(0, 20).map((e) => ({ id: e.id, number: e.number })) }));
  try {
    const text = JSON.stringify({ account, groups: kept });
    if (storage.getItem(KEY) !== text) storage.setItem(KEY, text);
  } catch { /* الحصة ممتلئة: القسم ينتظر المخزن كما كان */ }
}
