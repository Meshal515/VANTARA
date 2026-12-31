/**
 * «المشاهدة» › التورنت: أيُستعمل، وعلى أي شبكة، وكم يأخذ. لكل جهاز ضبطه. الحدود الآمنة يقصّها المحرك نفسه (TorrentTune.kt)،
 * ومن لم يغيّر شيئًا يعمل كما كان.
 */
import { readNetwork } from '../netpolicy.js';
import { definePrefs, onPref, pref, setPref } from '../prefs.js';

const android = () => globalThis.Capacitor?.getPlatform?.() === 'android';
const engine = () => android() || Boolean(globalThis.VantaraDesktop);
const speed = (v) => ({ id: String(v), name: `${v} ميغا` });
export const TORRENT_PREFS = Object.freeze([
  { id: 'tor.on', group: 'torrent', type: 'toggle', fallback: true, when: engine, title: 'استعمل التورنت', note: 'مطفأ: لا تظهر روابطه، ولا يُتصل بأحد.', words: 'تورنت تورينت بت' },
  { id: 'tor.wifi', group: 'torrent', type: 'toggle', fallback: false, when: () => android() && pref('tor.on'), title: 'على الواي فاي فقط', note: 'على بيانات الجوال تعمل الروابط المباشرة وحدها.', words: 'تورنت بيانات' },
  { id: 'tor.warm', group: 'torrent', type: 'choice', fallback: 'wifi', when: () => android() && pref('tor.on'), options: [{ id: 'wifi', name: 'على الواي فاي', note: 'أول الفيديو يصل قبل أن تضغط' }, { id: 'always', name: 'دائمًا', note: 'حتى 16 ميغابايت من بيانات الجوال لكل رابط' }, { id: 'never', name: 'لا', note: 'لا اتصال قبل أن تضغط، والبداية أبطأ' }], title: 'التجهيز قبل الضغط', words: 'تورنت تسخين مسبق سرعة البداية' },
  { id: 'tor.down', group: 'torrent', type: 'choice', fallback: '0', when: () => android() && pref('tor.on'), options: [{ id: '0', name: 'بلا حد' }, ...[1, 2, 5, 10].map(speed)], title: 'حد التنزيل', note: 'في الثانية. حلقة 1080 تحتاج نحو 1 ميغا.', words: 'تورنت سرعة' },
  { id: 'tor.up', group: 'torrent', type: 'choice', fallback: '0', when: () => android() && pref('tor.on'), options: [{ id: '0', name: 'بلا حد' }, ...[0.25, 0.5, 1, 2].map(speed)], title: 'حد الرفع', note: 'ما تعطيه لغيرك في الثانية. الحد القليل قد يبطئ تنزيلك أنت.', words: 'تورنت مشاركة رفع' },
  { id: 'tor.peers', group: 'torrent', type: 'choice', fallback: '400', when: () => android() && pref('tor.on'), options: [{ id: '100', name: '100' }, { id: '200', name: '200' }, { id: '400', name: '400' }], title: 'عدد المتصلين', note: 'أقل عدد أخف على الراوتر، وأبطأ بداية.', words: 'تورنت اتصالات peers' },
  { id: 'tor.space', group: 'torrent', type: 'choice', fallback: '64', when: () => android() && pref('tor.on'), options: [{ id: '0', name: 'لا شيء' }, { id: '64', name: '64 ميغا' }, { id: '512', name: '512 ميغا' }, { id: '2048', name: '2 غيغا' }], title: 'ما يبقى بعد المشاهدة', note: 'الباقي يبدأ أسرع حين ترجع إليه. الأقدم يُحذف وحده.', words: 'تورنت مساحة مؤقت' },
]);
definePrefs(TORRENT_PREFS);

/** ما يصل محرك أندرويد. */
export const torrentRules = () => {
  const mega = (id) => Math.round(Number(pref(id)) * 1024 * 1024);
  return { on: pref('tor.on'), wifiOnly: pref('tor.wifi'), warm: pref('tor.warm'), down: mega('tor.down'), up: mega('tor.up'), peers: Number(pref('tor.peers')), idleBytes: mega('tor.space') };
};
/** لماذا لا يُستعمل التورنت الآن. `null`: يُستعمل. */
export function torrentBlock(network = readNetwork()) {
  if (!engine()) return null;
  if (!pref('tor.on')) return 'أطفأت التورنت من الإعدادات';
  if (android() && pref('tor.wifi') && network.kind !== 'unmetered') return 'التورنت على الواي فاي فقط، من إعداداتك';
  return null;
}
/**
 * روابط إضافة قبل أن تصل المحرك: ما لا يُستعمل الآن لا يصله، فلا يُجهَّز ولا يُفحص ولا تختاره الحلقة التالية وحدها.
 */
export function allowedStreams(list, network = readNetwork()) {
  return torrentBlock(network) ? (list ?? []).filter((s) => !(s?.infoHash || s?.magnet || /^magnet:/i.test(s?.url ?? ''))) : list ?? [];
}

const MOVED = 'vantara.torrent.moved.v1';
/** يصل المحرك مع كل تغيير. قيمه محفوظة عنده، فلا يُسأل عند كل فتح إلا مرة: ما فُعّل في المشغّل قبل هذه الصفحة. */
export function installTorrentRules(capabilities = async () => null, g = globalThis) {
  let queued = false;
  const off = onPref('*', (_, id) => {
    if (!String(id).startsWith('tor.') || queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; void g.Capacitor?.Plugins?.AnimeEngine?.tuneTorrents?.(torrentRules())?.catch?.(() => {}); });
  });
  void (async () => {
    if (!android() || localStorage.getItem(MOVED)) return;
    const now = await capabilities();
    if (!now) return;
    if (now.warmOnMetered === true && pref('tor.warm') === 'wifi') setPref('tor.warm', 'always');
    localStorage.setItem(MOVED, '1');
  })().catch(() => {});
  return off;
}
