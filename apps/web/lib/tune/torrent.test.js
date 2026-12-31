import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bindAccount, pref, prefDefs, resetPref, setPref } from '../prefs.js';
import { validity } from '../route-validity.js';
import { TORRENT_PREFS, allowedStreams, installTorrentRules, torrentBlock, torrentRules } from './torrent.js';

const wifi = { kind: 'unmetered' }, cell = { kind: 'metered' }, settle = () => new Promise((r) => setTimeout(r, 0));
const list = [{ url: 'https://a.b/v.mp4' }, { infoHash: 'a'.repeat(40) }, { url: 'magnet:?xt=urn:btih:x' }, { magnet: 'magnet:?x' }];
let sent;
beforeEach(() => {
  const m = new Map(); sent = [];
  vi.stubGlobal('localStorage', { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) });
  vi.stubGlobal('Capacitor', { getPlatform: () => 'android', Plugins: { AnimeEngine: { tuneTorrents: async (r) => { sent.push(r); } } } });
  bindAccount(null);
  for (const d of TORRENT_PREFS) resetPref(d.id);
});
afterEach(() => vi.unstubAllGlobals());

it('من لم يغيّر شيئًا: القيم التي كان يعمل بها المحرك نفسها', () => {
  expect(torrentRules()).toEqual({ on: true, wifiOnly: false, warm: 'wifi', down: 0, up: 0, peers: 400, idleBytes: 64 * 1024 * 1024 });
  expect([allowedStreams(list, cell).length, torrentBlock(cell)]).toEqual([4, null]);
});
it('مطفأ: لا يصل المحرك رابط تورنت، والمباشر كما هو، وما وصل من غير هذا الطريق يقول السبب', () => {
  setPref('tor.on', false);
  expect(allowedStreams(list, wifi)).toEqual([list[0]]);
  expect(validity({ type: 'torrent', infoHash: 'a'.repeat(40), runtimeReady: true, state: 'READY', seeders: 90, label: '👤 90' })).toEqual({ state: 'UNAVAILABLE', reason: 'أطفأت التورنت من الإعدادات' });
  // وما لا يعمل بلا تورنت لا يُعرض ضبطه
  expect(prefDefs('torrent').map((d) => d.id)).toEqual(['tor.on']);
});
it('الواي فاي وحده: يعمل عليه، وعلى بيانات الجوال المباشر وحده', () => {
  setPref('tor.wifi', true);
  expect([allowedStreams(list, wifi).length, allowedStreams(list, cell).length]).toEqual([4, 1]);
});
it('تغييران معًا يصلان المحرك مرة، بقيمهما بالبايت، وبعد الإيقاف لا شيء', async () => {
  const off = installTorrentRules();
  setPref('tor.down', '5'); setPref('tor.up', '0.25'); await settle();
  expect(sent).toEqual([expect.objectContaining({ down: 5 * 1024 * 1024, up: 256 * 1024 })]);
  off(); setPref('tor.peers', '100'); await settle();
  expect([sent.length, pref('tor.peers')]).toEqual([1, '100']);
});
it('من فعّل التسخين على بيانات الجوال في المشغّل قبل هذه الصفحة يجده هنا، مرة واحدة', async () => {
  const old = async () => ({ warmOnMetered: true });
  installTorrentRules(old)(); await settle();
  expect(pref('tor.warm')).toBe('always');
  setPref('tor.warm', 'never'); installTorrentRules(old)(); await settle();
  expect(pref('tor.warm')).toBe('never');
});
it('ويندوز: يُطفأ التورنت، ولا تُعرض حدود لا تصل محركه', () => {
  vi.stubGlobal('Capacitor', undefined); vi.stubGlobal('VantaraDesktop', {});
  expect(prefDefs('torrent').map((d) => d.id)).toEqual(['tor.on']);
  setPref('tor.on', false); expect(allowedStreams(list, wifi)).toHaveLength(1);
});
