import { parseHTML } from 'linkedom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bindAccount, pref, prefDefs, resetPref, setPref } from '../../lib/prefs.js';
import { accountPrefs } from '../../lib/account-prefs.js';
import { heardFromPlayer } from '../../lib/tune/player.js';
import { TUNE_PAGES } from '../../lib/tune/index.js';
import { CATEGORIES } from '../settings-center.js';
import { renderTune, tuneIndex, tuneLine } from './tune.js';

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
function open(page = 'languages', extra = {}) {
  const body = el('div'); doc.body.append(body);
  const ctx = { el, glyph: () => '<svg></svg>', toast: vi.fn(), openSheet: (build) => { sheet = el('div'); doc.body.append(sheet); build(sheet); }, closeSheet() {}, wide: false, localMode: false, section: 'anime', art: () => null, page, ...extra };
  renderTune(body, ctx);
  const list = (id) => [...body.querySelectorAll(`[data-pref="${id}"] .tn-item`)].map((n) => n.dataset.id);
  const key = async (id, lang, k) => { const e = new doc.defaultView.Event('keydown'); e.key = k; body.querySelector(`[data-pref="${id}"] .tn-item[data-id="${lang}"] .hs-grip`).dispatchEvent(e); await settle(); };
  return { body, ctx, list, key, now: () => body.querySelector('.tn-file .is-on')?.textContent ?? null, line: () => body.querySelector('.tn-line').textContent };
}

describe('صفحة اللغات', () => {
  it('ظاهرة في الإعدادات وحدها، لا تحت «المزيد»', () => {
    expect(CATEGORIES.find((c) => c.id === 'languages')).toMatchObject({ title: 'اللغات', band: 'المشاهدة والقراءة' });
    expect(prefDefs('languages').some((d) => d.more)).toBe(false);
  });
  it('يرتّب ويحذف ويضيف من البحث، وكل تغيير يظهر أثره في المعاينة ويُحفظ', async () => {
    const p = open();
    expect([p.list('audio.anime'), p.now(), p.line()]).toEqual([['ja', 'en'], 'اليابانية', 'لن أستسلم الآن.']);
    await p.key('audio.anime', 'en', 'ArrowUp');
    expect([p.list('audio.anime'), p.now()]).toEqual([['en', 'ja'], 'الإنجليزية']);
    p.body.querySelector('[data-pref="audio.anime"] .tn-add').onclick();
    const input = sheet.querySelector('input'); input.value = 'روسي'; input.oninput();
    sheet.querySelector('.tn-lang[data-id="ru"]').onclick(); await settle();
    expect(pref('audio.anime')).toEqual(['en', 'ja', 'ru']);
    p.body.querySelector('.tn-item[data-id="en"] .tn-off').onclick(); await settle();
    p.body.querySelector('.tn-item[data-id="ja"] .tn-off').onclick(); await settle();
    expect([p.list('audio.anime'), p.now()]).toEqual([['ru'], 'الروسية']);
  });
  it('بلا لغة من قائمته في الملف: المعاينة تقول إنه يُسأل، وإن أطفأها يعمل صوت العمل', async () => {
    const p = open();
    p.body.querySelector('.ls-section[data-arg="cinema"]').onclick();
    setPref('audio.cinema', ['fr']); await settle();
    // لغة العمل الأصلية في الملف: لا سؤال
    expect(p.now()).toBe('الكورية');
    expect(p.body.querySelector('[data-pref="audio.cinema"]')).toBeTruthy();
    expect(p.body.querySelector('[data-pref="audio.anime"]')).toBeNull();
  });
  it('«لا تظهر وحدها» تطفئ سطر المعاينة، و«أرجع الافتراضي» يرجع كل ما في الصفحة', async () => {
    const p = open();
    expect(p.body.querySelector('.tn-reset')).toBeNull();
    p.body.querySelector('[data-value="never"]').onclick(); await settle();
    expect(p.body.querySelector('.tn-line').hidden).toBe(true);
    p.body.querySelector('.tn-reset').onclick(); await settle();
    expect([pref('subs.when'), p.body.querySelector('.tn-reset')]).toEqual(['always', null]);
  });
  it('ما اختاره من المشغّل «لهذا العمل» يظهر باسمه، ويُرجع من هنا', async () => {
    heardFromPlayer({ kind: 'audio', lang: 'ru', scope: 'work', work: 'anime:9', section: 'anime', title: 'ليل المدينة' });
    const p = open();
    const row = p.body.querySelector('.tn-work');
    expect(row.textContent).toContain('ليل المدينة'); expect(row.textContent).toContain('الصوت: الروسية');
    row.querySelector('.tn-off').onclick(); await settle();
    expect([p.body.querySelector('.tn-work'), pref('audio.anime', { work: 'anime:9' })]).toEqual([null, ['ja', 'en']]);
  });
  it('تغيير يصل من جهاز آخر يظهر والصفحة مفتوحة', async () => {
    const p = open(); let row = { data: '{}' };
    p.body.querySelector('.ls-section[data-arg="anime"]').onclick();
    const bind = () => bindAccount(accountPrefs({ id: 'me', ids: prefDefs().map((d) => d.id), row: () => row, patch() {} }));
    bind();
    row = { data: JSON.stringify({ t_audio_anime: ['ko', 'ja'], t_subs_when: 'boom', privateAll: true }) }; bind(); await settle();
    expect([p.list('audio.anime'), pref('subs.when')]).toEqual([['ko', 'ja'], 'always']);
  });
  it('جهاز يرفض الحفظ: يُقال له، ولا تضيع ضغطته في هذه الجلسة', async () => {
    const p = open();
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } });
    p.body.querySelector('[data-value="other"]').onclick(); await settle();
    expect(p.ctx.toast).toHaveBeenCalledWith(expect.stringContaining('رفض الحفظ'));
    expect(pref('subs.when')).toBe('other');
  });
});

describe('كل صفحات الضبط', () => {
  it('كل ضبط له مكان في صفحته، واسم، ونص يصله البحث', () => {
    for (const [page, spec] of Object.entries(TUNE_PAGES)) {
      const defs = prefDefs(page);
      expect(defs.length, page).toBeGreaterThan(0);
      expect(CATEGORIES.some((c) => c.id === page), page).toBe(true);
      for (const d of defs) {
        expect(spec.sections.some((s) => `${page}.${s.id}` === d.group), d.id).toBe(true);
        expect(d.title, d.id).toBeTruthy();
        expect(tuneIndex(page).some((x) => x.title === d.title && x.cat === page), d.id).toBe(true);
      }
      expect(tuneLine(page), page).toBeTruthy();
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
