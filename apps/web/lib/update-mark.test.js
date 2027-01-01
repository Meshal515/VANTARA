import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { askQuietly, noteUpdate, onUpdateMark, paintUpdateMarks, pendingUpdate, sawUpdate, unseenUpdate } from './update-mark.js';
import { createNotices } from '../v35/messages/notices.js';
import { createRows } from '../v35/settings/rows.js';
import { createSettingsPages } from '../v35/settings/pages.js';
import { renderSettingsHome } from '../v35/settings/overview.js';

const HOUR = 3_600_000;
beforeEach(() => {
  const m = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) });
  vi.stubGlobal('VantaraDesktop', { version: '0.0.259' });
});
afterEach(() => vi.unstubAllGlobals());

describe('علامة التحديث', () => {
  it('تظهر حين ينزل جديد، وتختفي وحدها حين يُثبَّت', () => {
    const seen = vi.fn(); const off = onUpdateMark(seen);
    noteUpdate('0.0.260'); expect(pendingUpdate()).toBe('0.0.260'); expect(seen).toHaveBeenCalledTimes(1);
    noteUpdate('0.0.260'); expect(seen).toHaveBeenCalledTimes(1); // لا رسم بلا تغيّر
    vi.stubGlobal('VantaraDesktop', { version: '0.0.260' }); expect(pendingUpdate()).toBeNull(); off();
  });
  it('تسأل مرة كل ثلاث ساعات، والمجهول (بلا اتصال) لا يمسح علامة قائمة ولا يُحسب سؤالًا', async () => {
    const find = vi.fn().mockResolvedValueOnce('0.0.260').mockResolvedValueOnce(undefined).mockResolvedValueOnce(null); const t = 1_800_000_000_000;
    await askQuietly(find, { now: t }); await askQuietly(find, { now: t + HOUR }); expect(find).toHaveBeenCalledTimes(1);
    await askQuietly(find, { now: t + 4 * HOUR }); expect(pendingUpdate()).toBe('0.0.260');
    await askQuietly(find, { now: t + 4 * HOUR + 1 }); expect(find).toHaveBeenCalledTimes(3); expect(pendingUpdate()).toBeNull();
  });
  it('خطأ في السؤال لا يصل الشخص', async () => { await expect(askQuietly(() => Promise.reject(new Error('x')))).resolves.toBeUndefined(); });
});

describe('القائمة كما تُبنى: «الإعدادات» أسفلها خارج الجزء المتحرك', () => {
  it('تأخذ العلامة وتفقدها في مكانها، بلا إعادة بناء', () => {
    const { document } = parseHTML('<div id="root"><div id="drawerContent"><button class="drawer-item" data-key="library"></button></div><div class="drawer-group"><button class="drawer-item" data-key="settings"></button></div></div>');
    vi.stubGlobal('document', document); const root = document.querySelector('#root'), marks = () => [...root.querySelectorAll('.up-mark')].map((m) => m.parentElement.dataset.key);
    const off = onUpdateMark(() => paintUpdateMarks(root));
    noteUpdate('0.0.260'); expect(marks()).toEqual(['settings']); noteUpdate('0.0.261'); expect(marks()).toEqual(['settings']); noteUpdate(null); expect(marks()).toEqual([]); off();
  });
});

describe('الطريق إلى التحديث في الإعدادات', () => {
  const draw = () => {
    const { document } = parseHTML('<html><body></body></html>'); vi.stubGlobal('document', document); vi.stubGlobal('Image', class { constructor() { return document.createElement('img'); } });
    const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x != null) n.textContent = x; return n; };
    return { document, el, glyph: () => '<svg></svg>' };
  };
  const home = () => {
    const { el, glyph, document } = draw(); const body = el('div');
    renderSettingsHome(body, { el, glyph, wide: false, current: null, me: { node: el('i'), name: 'أنا', line: '', open() {} }, server: null, warn: {}, version: '1', index: () => [], open() {},
      categories: [{ id: 'reading', band: 1, icon: 'book', title: 'القراءة' }, { id: 'about', band: 2, icon: 'info', title: 'المساعدة' }] });
    return [...body.querySelectorAll('.sg-row')].filter((r) => r.querySelector('.up-mark')).map((r) => r.dataset.cat);
  };
  it('العلامة على «المساعدة» وحدها، ولا شيء بلا تحديث', () => { expect(home()).toEqual([]); noteUpdate('0.0.260'); expect(home()).toEqual(['about']); });
  it('وداخلها على سطر التحديث برقمه، والضغط يفتحه', () => {
    const run = vi.fn();
    const about = () => {
      const { el, glyph } = draw(); const body = el('div');
      const pages = createSettingsPages({ el, glyph, sync: {}, deps: {}, version: () => '0.0.259', debugBuild: () => false, art: () => () => null, updateCheck: () => ({ value: '0.0.259', run }), hasAdvanced: () => false, openReport() {}, openWhatsNew() {}, openSettingsPane() {} });
      pages.render('about', body); return body;
    };
    expect(about().querySelector('.up-mark')).toBeNull(); expect(about().textContent).toContain('ابحث عن تحديث');
    noteUpdate('0.0.260'); expect(about().textContent).toContain('ابحث عن تحديث'); // الفحص بيده باقٍ
    noteUpdate('0.0.260'); const row = about().querySelector('.up-mark').closest('.setting');
    expect(row.textContent).toContain('حدّث فانتارا'); expect(row.textContent).toContain('0.0.260'); row.onclick(); expect(run).toHaveBeenCalledOnce();
  });
  it('وأول الإشعارات: يُعدّ على الجرس حتى يُرى، والسطر يبقى حتى يُثبَّت', () => {
    vi.useFakeTimers(); const { document } = draw(); const host = document.createElement('div'); const openUpdate = vi.fn();
    const notices = createNotices({ ctx: { sync: { rows: () => [] }, openUpdate, noticesVisible: () => true }, kit: { me: () => 'u' }, bits: {} });
    notices.render(host); expect(host.textContent).toContain('لا إشعارات'); expect(unseenUpdate()).toBeNull();
    noteUpdate('0.0.260'); expect(unseenUpdate()).toBe('0.0.260'); notices.render(host);
    const row = host.querySelector('.nt--update'); expect(host.firstElementChild).toBe(row); expect(row.textContent).toContain('يوجد تحديث جديد'); expect(row.querySelector('.up-mark')).toBeTruthy(); expect(host.textContent).not.toContain('لا إشعارات');
    row.onclick(); expect(openUpdate).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1000); expect(unseenUpdate()).toBeNull(); notices.render(host); expect(host.querySelector('.nt--update')).toBeTruthy();
    noteUpdate('0.0.261'); expect(unseenUpdate()).toBe('0.0.261'); sawUpdate(); vi.useRealTimers();
  });
});
