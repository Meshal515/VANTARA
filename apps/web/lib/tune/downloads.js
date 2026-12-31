/** «المحتوى» › التحميل: على أي شبكة، وكم معًا، وبأي جودة، وماذا يحدث بعد المشاهدة. لكل جهاز ضبطه: مساحته وشبكته غير غيره. */
import { definePrefs, pref, prefState, setPref } from '../prefs.js';

const QUALITY = [{ id: 'auto', name: 'الأفضل', note: 'ما يناسب الاتصال والمساحة' }, { id: '1080', name: '1080' }, { id: '720', name: '720' }, { id: '480', name: '480', note: 'الأخف' }];
const CLEAN = [{ id: 'no', name: 'لا تُحذف' }, { id: 'done', name: 'بعد نصف ساعة' }, { id: 'week', name: 'بعد أسبوع' }];
export const DOWNLOAD_PREFS = Object.freeze([
  { id: 'dl.wifi', group: 'content', type: 'toggle', scope: 'device', fallback: false, title: 'على الواي فاي فقط', note: 'ما في الطابور ينتظر الشبكة.', words: 'wifi بيانات الجوال' },
  { id: 'dl.quality', group: 'content', type: 'choice', scope: 'device', fallback: 'auto', options: QUALITY, title: 'جودة التحميل', words: 'دقة 1080 720' },
  { id: 'dl.parallel', group: 'content', type: 'choice', scope: 'device', fallback: '2', options: ['1', '2', '3', '4'].map((id) => ({ id, name: id })), title: 'كم واحد معًا', note: 'البقية تنتظر وتبدأ وحدها.', words: 'المتوازي عدد' },
  { id: 'dl.clean', group: 'content', type: 'choice', scope: 'device', fallback: 'no', options: CLEAN, title: 'الحلقة بعد مشاهدتها', note: 'يُحذف ملفها من الجهاز وحده. تبقى في مكتبتك وسجلّك.', words: 'حذف تلقائي مساحة' },
]);
definePrefs(DOWNLOAD_PREFS);

export const downloadSettings = () => ({ parallel: Number(pref('dl.parallel')), wifiOnly: pref('dl.wifi') });
/** جودة «تحميل ذكي». `null`: الأفضل المتاح. */
export const downloadQuality = () => (pref('dl.quality') === 'auto' ? null : Number(pref('dl.quality')));
/** ما ضبطه قبل هذه الصفحة: يُنقل مرة، ولا يغلب ما اختاره بعدها. */
export function adoptOldDownloads(old) {
  if (typeof old?.wifiOnly === 'boolean' && old.wifiOnly && prefState('dl.wifi').from === 'fallback') setPref('dl.wifi', true);
  if ([1, 3, 4].includes(old?.parallel) && prefState('dl.parallel').from === 'fallback') setPref('dl.parallel', String(old.parallel));
}

const WAIT = { done: 30 * 60_000, week: 7 * 86_400_000 };
const SEEN_KEY = 'vantara.downloads.watched.v1';
const readSeen = () => { try { const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const writeSeen = (v) => { try { localStorage.setItem(SEEN_KEY, JSON.stringify(v)); } catch { /* تُحذف في مرة لاحقة */ } };
const keyOf = ({ ref, season = null, number = null }) => `${String(ref).split(':').slice(0, 2).join(':')}|${season || ''}|${number ?? ''}`;
/** شوهدت حتى آخرها على هذا الجهاز. لا تُحذف الآن: قد يكون ملفها يعمل. */
export function watchedHere(unit, now = Date.now()) {
  if (pref('dl.clean') === 'no') return;
  writeSeen({ ...readSeen(), [keyOf(unit)]: now });
}
/** يحذف ملفات ما شوهد ومضى وقته. فيديو جاهز فقط، ومن اختار ذلك فقط. يعيد عدد ما حُذف. */
export async function cleanWatched(manager, { now = Date.now(), playing = null } = {}) {
  const wait = WAIT[pref('dl.clean')], seen = readSeen();
  if (!wait || !Object.keys(seen).length) return 0;
  const due = manager.list().filter((i) => i.state === 'ready' && i.section !== 'manga' && i.kind !== 'manga').filter((i) => {
    const at = seen[keyOf({ ref: i.work?.ref, season: i.unit?.season, number: i.kind === 'movie' ? null : i.unit?.number })];
    return at != null && now - at >= wait && i.id !== playing;
  });
  if (due.length) await manager.remove(due.map((i) => i.id));
  const gone = new Set(due.map((i) => keyOf({ ref: i.work?.ref, season: i.unit?.season, number: i.kind === 'movie' ? null : i.unit?.number })));
  writeSeen(Object.fromEntries(Object.entries(seen).filter(([k, at]) => !gone.has(k) && now - at < 60 * 86_400_000)));
  return due.length;
}
