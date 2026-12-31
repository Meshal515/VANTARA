import { parseHTML } from 'linkedom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bindAccount, pref, prefDefs, resetPref, setPref } from '../../lib/prefs.js';
import { accountPrefs } from '../../lib/account-prefs.js';
import { heardFromPlayer } from '../../lib/tune/player.js';
import { TUNE_PAGES, tuneGroups } from '../../lib/tune/index.js';
import { categoryOf } from '../settings-center.js';
import { fontOf } from './previews.js';
import { renderTune, tuneIndex } from './tune.js';

let doc, sheet;
const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const settle = () => new Promise((r) => setTimeout(r, 0));
beforeEach(() => {
  doc = parseHTML('<html><body></body></html>').document;
  vi.stubGlobal('document', doc);
  vi.stubGlobal('Image', function () { return doc.createElement('img'); });
  const disk = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, v) });
  bindAccount(null);
  for (const d of prefDefs()) resetPref(d.id);
});
/** الصفحة كما هي: على الجوال أسطر وورقة، وعلى الكمبيوتر أسطر وعمود مفتوح. */
function page(extra = {}) {
  const body = el('div'); doc.body.append(body);
  let shut = null;
  sheet = null;
  const ctx = { el, glyph: () => '<svg></svg>', toast: vi.fn(), openSheet: (build) => { sheet = el('div'); doc.body.append(sheet); shut = build(sheet); }, closeSheet: () => { sheet?.remove(); shut?.(); sheet = null; }, wide: false, localMode: false, section: 'anime', art: () => null, page: 'watch', ...extra };
  renderTune(body, ctx);
  const at = () => (ctx.wide ? body.querySelector('.tn-panel') : sheet);
  const row = (id) => body.querySelector(`.tn-groups [data-row="${id}"]`);
  return {
    body, ctx, at, row, open: async (id) => { row(id).onclick(); await settle(); }, value: (id) => row(id).querySelector('.value')?.textContent ?? null,
    list: (id) => [...at().querySelectorAll(`[data-pref="${id}"] .tn-item`)].map((n) => n.dataset.id),
    key: async (id, lang, k) => { const e = new doc.defaultView.Event('keydown'); e.key = k; at().querySelector(`[data-pref="${id}"] .tn-item[data-id="${lang}"] .hs-grip`).dispatchEvent(e); await settle(); },
    press: async (sel) => { at().querySelector(sel).onclick(); await settle(); },
    plays: () => at().querySelector('.tn-file .is-on')?.textContent ?? null, line: () => at().querySelector('.tn-line').textContent,
  };
}

describe('صفحة المشاهدة: أسطر بقيمها، وكل سطر يفتح ضبطه وحده', () => {
  it('صوت الأنمي والسينما والترجمة أول ما يُرى، بقيمها، ولا شيء مفتوح على الجوال', () => {
    const p = page();
    expect([...p.body.querySelectorAll('.st-group')][0].querySelector('h2').textContent).toBe('اللغة');
    expect(['audio.anime', 'audio.cinema', 'subs.langs', 'play.wifi', 'play.next'].map(p.value)).toEqual(['اليابانية', 'الإنجليزية', 'العربية', 'تلقائية', 'بعد 10 ثوانٍ']);
    expect(p.body.querySelectorAll('.tn-block, .tn-scene')).toHaveLength(0);
    expect(sheet).toBeNull();
  });
  it('يرتّب ويحذف ويضيف من البحث، وكل تغيير يظهر في المعاينة وفي السطر', async () => {
    const p = page();
    await p.open('audio.anime');
    expect([p.list('audio.anime'), p.plays(), p.line()]).toEqual([['ja', 'en'], 'اليابانية', 'لن أستسلم الآن.']);
    await p.key('audio.anime', 'en', 'ArrowUp');
    expect([p.list('audio.anime'), p.plays(), p.value('audio.anime')]).toEqual([['en', 'ja'], 'الإنجليزية', 'الإنجليزية']);
    await p.press('.tn-add');
    const input = p.at().querySelector('input'); input.value = 'روسي'; input.oninput();
    await p.press('.tn-lang[data-id="ru"]');
    expect(pref('audio.anime')).toEqual(['en', 'ja', 'ru']);
    await p.press('.tn-back'); await p.press('.tn-item[data-id="en"] .tn-off'); await p.press('.tn-item[data-id="ja"] .tn-off');
    expect([p.list('audio.anime'), p.plays()]).toEqual([['ru'], 'الروسية']);
  });
  it('خيار واحد: الضغطة تختار وتغلق، والسطر يتغير', async () => {
    const p = page();
    await p.open('play.next');
    expect([...p.at().querySelectorAll('.st-option')]).toHaveLength(6);
    await p.press('[data-value="0"]');
    expect([sheet, p.value('play.next')]).toEqual([null, 'لا تعمل وحدها']);
  });
  it('الترجمة: «لا تظهر وحدها» يقولها السطر، و«الافتراضي» يرجع ما في هذا الضبط وحده', async () => {
    const p = page();
    setPref('play.skip', 30);
    await p.open('subs.langs');
    expect(p.at().querySelector('.tn-reset')).toBeNull();
    await p.press('[data-value="never"]');
    expect([p.value('subs.langs'), p.at().querySelector('.tn-line').hidden]).toEqual(['لا تظهر وحدها', true]);
    await p.press('.tn-reset');
    expect([pref('subs.when'), pref('play.skip'), p.value('play.skip')]).toEqual(['always', 30, '30 ثانية']);
  });
  it('شكل الترجمة: أداة واحدة في كل مرة، والمعاينة والسطر بالشكل نفسه', async () => {
    const p = page();
    await p.open('subs.font');
    expect([...p.at().querySelectorAll('.tn-block')]).toHaveLength(1);
    await p.press('.tn-tool[data-value="subs.color"]'); await p.press('.tn-color[data-value="ffe45c"]');
    await p.press('.tn-tool[data-value="subs.edge"]'); await p.press('[data-value="outline"]');
    await p.press('.tn-tool[data-value="subs.size"]'); await p.press('[aria-label="الحجم: أكثر"]');
    const cue = p.at().querySelector('.tn-cue');
    // المعاينة بحجم المشغّل الحقيقي: 18 نقطة × 110% (SubtitleView.kt). كانت نسبة من عرضها، ضعف ما يظهر في الفيديو
    expect([cue.style.color, parseFloat(cue.style.fontSize)]).toEqual(['#ffe45c', 19.8]);
    expect(cue.style.webkitTextStroke).toContain('#000');
    expect(cue.tagName).toBe('DIV'); // `.sheet p` في core.css كانت تسحق حجمه على الجوال
    expect(p.row('subs.font').querySelector('.tn-sample').style.color).toBe('#ffe45c');
  });
  it('خط الترجمة: قائمة خطوط يقبلها المتصفح، فلا يُرمى السطر كله ولا يتغير الخط', async () => {
    for (const id of ['device', 'plex', 'lalezar']) expect(fontOf(id)).not.toMatch(/\b(?:inherit|initial|unset|revert)\b|var\(/);
    const p = page();
    await p.open('subs.font');
    await p.press('.tn-tool[data-value="subs.font"]'); await p.press('[data-value="lalezar"]');
    expect(p.at().querySelector('.tn-cue').style.fontFamily).toContain('VT-lalezar');
    expect(p.at().querySelector('.tn-pick[data-value="plex"] span').style.fontFamily).toContain('VT-plex');
  });
  it('الورقة تبقى تتابع بعد أن يُعاد رسم الصفحة تحتها', async () => {
    const p = page();
    await p.open('subs.font');
    p.body.replaceChildren();
    setPref('subs.color', 'ffe45c'); await settle(); setPref('subs.color', '8fe3ff'); await settle();
    expect(sheet.querySelector('.tn-cue').style.color).toBe('#8fe3ff');
  });
  it('السيرفر: المعاينة تختار بترتيب ورقة السيرفرات نفسه', async () => {
    const p = page();
    await p.open('play.start');
    const best = () => p.at().querySelector('.tn-servers .is-on').textContent;
    await p.press('[data-value="clear"]'); expect(best()).toContain('4K');
    await p.press('[data-value="direct"]'); await p.press('[data-value="fast"]'); expect(best()).toContain('مباشر، فوري');
  });
  it('ما اختاره من المشغّل «لهذا العمل» يظهر باسمه في ضبطه، ويُرجع منه', async () => {
    heardFromPlayer({ kind: 'audio', lang: 'ru', scope: 'work', work: 'anime:9', section: 'anime', title: 'ليل المدينة' });
    const p = page();
    await p.open('audio.anime');
    expect(p.at().querySelector('.tn-own').textContent).toContain('ليل المدينة');
    await p.press('.tn-own .tn-off');
    expect([p.at().querySelector('.tn-own'), pref('audio.anime', { work: 'anime:9' })]).toEqual([null, ['ja', 'en']]);
  });
  it('الكمبيوتر: الضبط عمود مفتوح بجانب الأسطر، ويتبدل مع السطر بلا ورقة', async () => {
    const p = page({ wide: true });
    expect(p.at().querySelector('h2').textContent).toBe('صوت الأنمي');
    await p.open('play.speed');
    expect([p.at().querySelector('h2').textContent, p.row('play.speed').classList.contains('is-open'), sheet]).toEqual(['السرعة', true, null]);
  });
  it('تغيير يصل من جهاز آخر يظهر والصفحة مفتوحة، وقيمة ليست من نوعها لا تُقبل', async () => {
    const p = page(); let row = { data: '{}' };
    const bind = () => bindAccount(accountPrefs({ id: 'me', ids: prefDefs().map((d) => d.id), row: () => row, patch() {} }));
    bind();
    row = { data: JSON.stringify({ t_audio_anime: ['ko', 'ja'], t_subs_when: 'boom', privateAll: true }) }; bind(); await settle();
    expect([p.value('audio.anime'), pref('subs.when')]).toEqual(['الكورية', 'always']);
  });
  it('جهاز يرفض الحفظ: يُقال له، ولا تضيع ضغطته في هذه الجلسة', async () => {
    const p = page();
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } });
    await p.open('play.sleep'); await p.press('[data-value="60"]');
    expect(p.ctx.toast).toHaveBeenCalledWith(expect.stringContaining('رفض الحفظ'));
    expect(p.value('play.sleep')).toBe('ساعة');
  });
});

describe('كل ضبط', () => {
  it('له سطر واحد في صفحته، واسم، ونص يصله البحث. وما في المشغّل وحده يُقال', () => {
    for (const page of Object.keys(TUNE_PAGES)) {
      expect(categoryOf(page), page).toBeTruthy();
      const rows = tuneGroups(page).flatMap((g) => g.rows), found = tuneIndex(page);
      for (const d of prefDefs(page)) {
        if (d.inPlayer) continue;
        expect(rows.filter((r) => r.prefs.includes(d.id)), d.id).toHaveLength(1);
        expect(d.title, d.id).toBeTruthy();
        expect(found.some((x) => x.title.includes(d.title) || x.title === rows.find((r) => r.prefs.includes(d.id)).title), d.id).toBe(true);
      }
    }
  });
});

describe('ضبط الحساب في المزامنة', () => {
  it('حقل لكل ضبط: جهازان يغيّران ضبطين لا يمسح أحدهما الآخر، والرجوع يُفهم رجوعًا', () => {
    const data = {}, sent = [];
    const store = accountPrefs({ id: 'me', ids: ['audio.anime', 'subs.when'], row: () => ({ data: JSON.stringify(data) }), patch: (f) => { sent.push(f); Object.assign(data, f); } });
    bindAccount(store);
    setPref('audio.anime', ['en']); setPref('subs.when', 'never');
    expect(sent).toEqual([{ t_audio_anime: ['en'] }, { t_subs_when: 'never' }]);
    // أسماء الحقول التي يقبلها الخادم (settings.patch)
    for (const f of sent) for (const k of Object.keys(f)) expect(k).toMatch(/^[A-Za-z][A-Za-z0-9_]{0,63}$/);
    resetPref('subs.when');
    expect([data.t_subs_when, pref('subs.when'), pref('audio.anime')]).toEqual([null, 'always', ['en']]);
  });
  it('قيمة قديمة على الجهاز لا تغلب ما يختاره الآن لحسابه', () => {
    setPref('subs.when', 'other');
    const data = {};
    bindAccount(accountPrefs({ id: 'me', ids: ['subs.when'], row: () => ({ data: JSON.stringify(data) }), patch: (f) => Object.assign(data, f) }));
    setPref('subs.when', 'never');
    expect(pref('subs.when')).toBe('never');
  });
});
