// «اللغات» داخل APK الحقيقي (30 ديسمبر 2026): يُرتَّب صوت الأنمي من صفحة الإعدادات نفسها، ثم يُفتح المشغّل الأصلي على ملف مملوك
// أوله روسي (tools/fixtures/languages.mkv)، وتُقرأ من شاشته قائمة الصوت: أي صف مختار. سياسة الروابط تمنع العناوين المحلية،
// فالملف من مستودع المشروع العام.

/** صفحة «المشاهدة» كما هي في الإعدادات، فوق التطبيق، وسطر «صوت الأنمي» مفتوح. */
export async function openLanguages() {
  const [{ renderTune }, { glyph }] = await Promise.all([import('/v35/settings/tune.js'), import('/v35/icons.js')]);
  document.getElementById('tuneStage')?.remove();
  const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
  const stage = el('div', 'v35');
  stage.id = 'tuneStage'; stage.dir = 'rtl';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#000;padding:16px';
  document.body.append(stage);
  const sheet = (build) => { const b = el('div'); b.id = 'tuneSheet'; b.style.cssText = 'position:fixed;inset:0;background:#000;overflow:auto;padding:16px'; stage.append(b); build(b); };
  renderTune(stage, { el, glyph, page: 'watch', wide: false, localMode: true, section: 'anime', art: () => null, toast() {}, openSheet: sheet, closeSheet: () => document.getElementById('tuneSheet')?.remove() });
  await new Promise((r) => setTimeout(r, 300));
  stage.querySelector('[data-row="audio.anime"]').click();
  await new Promise((r) => setTimeout(r, 300));
}
/** ما في القائمة الآن، والمعاينة: ماذا تقول إنه سيعمل، وهل هي ظاهرة. */
export function readLanguages({ visibleSrc }) {
  const visible = eval(visibleSrc), stage = document.getElementById('tuneStage');
  const list = stage.querySelector('[data-pref="audio.anime"]');
  return { order: [...list.querySelectorAll('.tn-item')].map((n) => n.dataset.id), shown: visible(list.querySelector('.tn-item')), says: stage.querySelector('.tn-file .is-on')?.textContent ?? null, stored: localStorage.getItem('vantara.prefs.v1') };
}
/** يرفع لغة إلى أول القائمة بمقبضها (لوحة المفاتيح)، أو يضيفها من الورقة إن لم تكن فيها. */
export async function raiseLanguage(id) {
  const stage = document.getElementById('tuneStage'), find = () => stage.querySelector(`[data-pref="audio.anime"] .tn-item[data-id="${id}"] .hs-grip`), wait = () => new Promise((r) => setTimeout(r, 120));
  if (!find()) { stage.querySelector('[data-pref="audio.anime"] .tn-add').click(); await wait(); document.querySelector(`#tuneSheet .tn-lang[data-id="${id}"]`).click(); await wait(); stage.querySelector('#tuneSheet .tn-back').click(); await wait(); }
  for (let i = 0; i < 8 && stage.querySelector('[data-pref="audio.anime"] .tn-item').dataset.id !== id; i++) { find().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); await wait(); }
}
/** «المشاهدة»: القفزة 30 ثانية بشريطها، والحلقة التالية بعد 5 بالضغط على خيارها. يرجع ما تقوله الأسطر بعدها. */
export async function setWatching() {
  const stage = document.getElementById('tuneStage'), wait = () => new Promise((r) => setTimeout(r, 200));
  document.getElementById('tuneSheet')?.remove();
  for (const [row, value] of [['play.skip', '30'], ['play.next', '5']]) { document.getElementById('tuneSheet')?.remove(); stage.querySelector(`[data-row="${row}"]`).click(); await wait(); const slider = stage.querySelector('#tuneSheet input[type="range"]'); if (slider) { slider.value = value; for (const type of ['input', 'change']) slider.dispatchEvent(new Event(type, { bubbles: true })); } else stage.querySelector(`#tuneSheet [data-value="${value}"]`).click(); await wait(); }
  return Object.fromEntries(['play.skip', 'play.next'].map((id) => [id, stage.querySelector(`[data-row="${id}"] .value`).textContent]));
}
export const closeLanguages = () => document.getElementById('tuneStage')?.remove();

/** يفتح المشغّل الأصلي من طريقه المعتاد (engine.open)، فالضبط يصله كما يصله من صفحة العمل. */
export async function playLanguages({ video, episode }) {
  const engine = await import('/lib/anime-engine.js');
  const plugin = globalThis.Capacitor.Plugins.AnimeEngine;
  const id = `journey-tune-${Date.now()}`, generation = `g${Date.now()}`;
  const { session } = await plugin.prepare({ session: id, episode, copies: [], addonSources: ['addon|journey'], addonGeneration: generation });
  await plugin.appendAddonStreams({ session, sourceId: 'addon|journey', name: 'ملف الاختبار', addonGeneration: generation, streams: [{ id: 'languages', url: video, type: 'mp4', title: '1080p' }] });
  await plugin.finishAddonBatch({ session, sourceId: 'addon|journey', addonGeneration: generation }).catch(() => {});
  for (let i = 0; i < 60 && !((await plugin.routes({ session })).routes ?? []).length; i++) await new Promise((r) => setTimeout(r, 100));
  await engine.open({ session, title: 'Journey Languages', animeId: '990021', section: 'anime', episode, total: 12, position: 0 });
}
/** ما حُفظ بعد الاختيار من داخل المشغّل. */
export async function savedLanguages() {
  const { pref } = await import('/lib/prefs.js');
  return { always: pref('audio.anime'), work: pref('audio.anime', { work: 'anime:990021' }), other: pref('audio.anime', { work: 'anime:990022' }) };
}
export const forgetLanguages = () => { for (const k of Object.keys(localStorage)) if (k.startsWith('vantara.prefs.')) localStorage.removeItem(k); };

/** عناصر الشاشة الأصلية: النص، والمختار، والمكان. النص في ابن الصف، والاختيار على الصف: يُحمل إلى أبنائه. */
export function nodes(xml) {
  const out = [], open = [];
  for (const m of xml.matchAll(/<node\b([^>]*?)(\/?)>|<\/node>/g)) {
    if (m[0] === '</node>') { open.pop(); continue; }
    const at = (k) => new RegExp(`\\b${k}="([^"]*)"`).exec(m[1])?.[1] ?? '';
    const b = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(at('bounds')) ?? [0, 0, 0, 0, 0];
    const node = { text: at('text') || at('content-desc'), selected: at('selected') === 'true' || Boolean(open.at(-1)?.selected), x: (Number(b[1]) + Number(b[3])) / 2, y: (Number(b[2]) + Number(b[4])) / 2 };
    out.push(node);
    if (!m[2]) open.push(node);
  }
  return out;
}

/** أزرار الصوت في القراءة: بجسر القارئ نفسه. `null` من الجسر: الجهاز لا يعرفها. */
export async function listenVolume(on) {
  const { systemReader } = await import('/lib/tune/reading.js');
  window.__turns = [];
  window.__volume?.off();
  window.__volume = systemReader.volumeKeys((step) => window.__turns.push(step));
  window.__volume?.set(on);
  await new Promise((r) => setTimeout(r, 400));
  return Boolean(window.__volume);
}
export const volumeTurns = () => window.__turns.slice();
export const releaseVolume = () => { window.__volume?.off(); window.__volume = null; };

/** ضبط التورنت يصل المحرك الأصلي ويرجع ما طبّقه بعد القص، ثم يعود كما كان. */
export async function torrentTune() {
  const { torrentRules } = await import('/lib/tune/torrent.js');
  const engine = globalThis.Capacitor.Plugins.AnimeEngine, before = await engine.tuneTorrents(torrentRules());
  const wild = await engine.tuneTorrents({ on: true, wifiOnly: true, down: 1, up: -9, peers: 90000, warm: 'x', idleBytes: -1 });
  const after = await engine.tuneTorrents(torrentRules());
  return { before, wild, same: JSON.stringify(before) === JSON.stringify(after) };
}

/** جسر الحسابات المرتبطة في الـAPK: خدمة حقيقية ترد (سؤال عام بلا رمز)، وطلب إزالة لا يخرج، والسر يُحفظ مشفّرًا ويُمحى. */
export async function linkBridge() {
  const { LinkApi, App } = globalThis.Capacitor.Plugins, store = await import('/lib/secret-store.js');
  const ask = (url, body) => LinkApi.request({ url, method: 'POST', body, contentType: 'application/json', headers: { Accept: 'application/json' } }).then((r) => ({ status: r.status, text: String(r.text).slice(0, 200) }), (e) => ({ refused: e.message }));
  const open = await ask('https://graphql.anilist.co', JSON.stringify({ query: 'query { Media(id: 1) { id } }' }));
  const removal = await ask('https://api.trakt.tv/sync/history/remove', '{}');
  await store.putSecret('link.journey', 'x'); const kept = await store.getSecret('link.journey'); await store.dropSecret('link.journey');
  globalThis.__linkBack = null;
  await App.addListener('appUrlOpen', (event) => { globalThis.__linkBack = event.url; });
  return { open, removal, kept, gone: await store.getSecret('link.journey') };
}
export const linkBack = () => globalThis.__linkBack;
