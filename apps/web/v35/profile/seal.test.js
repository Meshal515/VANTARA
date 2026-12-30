// القفل والعين على أقسام الملف (profile/seal.js): من إعدادات الخصوصية الحقيقية، وبكلام صادق، ولصاحب الملف وحده.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { PRIVACY_SETTING_KEYS } from '../../../../services/sync-worker/src/privacy-policy.ts';
import { SEALS, createSeals, sealState } from './seal.js';

const on = { local: false, sealed: true };
describe('حال القسم من إعدادات الخصوصية نفسها', () => {
  it('كل قسم مربوط بإعداد يفرضه الخادم، لا باسم من عندنا', () => {
    for (const { key, over = [] } of Object.values(SEALS)) for (const k of [key, ...over]) expect(PRIVACY_SETTING_KEYS.has(k), k).toBe(true);
  });
  it('الأساس: الأقسام مفتوحة للأصدقاء، وأرقامك مقفلة حتى تشاركها', () => {
    for (const id of Object.keys(SEALS)) expect(sealState(id, {}, on).open, id).toBe(id !== 'numbers');
    expect(sealState('recent', {}, on)).toMatchObject({ line: 'يراه أصدقاؤك', act: { showRecentViews: false } });
  });
  it('مقفل: «لا يرى هذا سواك»، والزر يعيده بالإعداد نفسه', () => {
    expect(sealState('list', { shareLibrary: false }, on)).toMatchObject({ open: false, line: 'لا يرى هذا سواك', act: { shareLibrary: true } });
  });
  it('خادم لا يمنع خبر الإضافة بعد: القفل ظاهر والكلام يقول ما يصل فعلًا، في المكتبة والمفضلة وحدهما', () => {
    const old = { local: false, sealed: false };
    expect(sealState('list', { shareLibrary: false }, old)).toMatchObject({ open: false, line: 'مخفي في صفحتك. قد يظهر لأصدقائك أنك أضفت عملًا، حتى يُحدَّث الخادم' });
    expect(sealState('favorite', { shareFavorites: false }, old).line).toContain('حتى يُحدَّث الخادم');
    expect(sealState('recent', { showRecentViews: false }, old).line).toBe('لا يرى هذا سواك');
  });
  it('إعداد أوسع يقفله: لا زر يعد بما لا يحدث، بل الإعدادات', () => {
    expect(sealState('recent', { privateAll: true, showRecentViews: true }, on)).toMatchObject({ open: false, act: 'settings' });
    expect(sealState('favorite', { shareCollections: false }, on)).toMatchObject({ open: false, act: 'settings' });
    expect(sealState('done', { shareActivity: false }, on)).toMatchObject({ open: false, act: 'settings' });
  });
  it('حساب محلي: على هذا الجهاز وحده، بلا مشاركة يبدّلها', () => {
    expect(sealState('list', {}, { local: true })).toEqual({ open: false, line: 'على هذا الجهاز وحده', act: null });
  });
});

describe('الرمز وشرحه', () => {
  let settings, seals, write, openSettings;
  beforeEach(() => {
    const { document } = parseHTML('<html><body><main id="host"></main><p id="else"></p></body></html>');
    vi.stubGlobal('document', document);
    settings = {};
    write = vi.fn((fields) => { Object.assign(settings, fields); return true; });
    openSettings = vi.fn();
    const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
    seals = createSeals({ el, host: document.getElementById('host'), read: () => ({ settings, ...on }), write, openSettings });
  });
  afterEach(() => vi.unstubAllGlobals());
  const note = () => document.querySelector('.pf-seal-note');

  it('العين تفتح شرحها في مكانها، والزر يحوّلها قفلًا ويقول ما صار', async () => {
    const b = seals.mark('list');
    document.getElementById('host').append(b);
    expect(b.dataset.state).toBe('open');
    expect(b.getAttribute('aria-label')).toBe('مكتبتك: يراه أصدقاؤك');
    b.onclick({ stopPropagation() {} });
    expect(note().querySelector('.pf-seal-line').textContent).toBe('يراه أصدقاؤك');
    expect(b.getAttribute('aria-expanded')).toBe('true');
    await note().querySelector('.pf-seal-act').onclick();
    expect(write).toHaveBeenCalledWith({ shareLibrary: false }, 'list');
    expect(b.dataset.state).toBe('shut');
    expect(note().querySelector('.pf-seal-line').textContent).toBe('لا يرى هذا سواك');
    expect(note().querySelector('.pf-seal-act').textContent).toBe('أظهره لأصدقائك');
  });
  it('الخادم رفض: لا يتغيّر الرمز ولا يُقال إنه أُخفي', async () => {
    write.mockImplementation(() => false);
    const b = seals.mark('recent');
    document.getElementById('host').append(b);
    b.onclick({ stopPropagation() {} });
    await note().querySelector('.pf-seal-act').onclick();
    expect(b.dataset.state).toBe('open');
    expect(note().querySelector('.pf-seal-line').textContent).toBe('يراه أصدقاؤك');
    expect(note().querySelector('.pf-seal-act').disabled).toBe(false);
  });
  it('تغيّر من الإعدادات أو من جهاز آخر: الرمز يتبعه', () => {
    const b = seals.mark('top');
    settings.shareTop = false;
    seals.refresh();
    expect(b.dataset.state).toBe('shut');
  });
  it('الرجوع يغلق الشرح أولًا، ثم لا شيء يُغلق', () => {
    const b = seals.mark('top');
    document.getElementById('host').append(b);
    b.onclick({ stopPropagation() {} });
    expect(seals.close()).toBe(true);
    expect(seals.close()).toBe(false);
  });
});
