import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { noteParts, openUpdatePanel, progressFacts, speedMeter } from './update-panel.js';

const MB = 1_048_576;
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function mount(options) {
  const { document } = parseHTML('<html><body><button id="was">x</button></body></html>');
  vi.stubGlobal('requestAnimationFrame', (f) => f());
  const panel = openUpdatePanel({ version: `0.0.${Math.random()}`, current: '0.0.1', size: 60 * MB, notes: ['الأصدقاء: من جديد'], start: () => {}, doc: document, ...options });
  return { document, panel, $: (s) => document.querySelector(s) };
}

describe('أرقام التنزيل', () => {
  it('السرعة من آخر ثوان لا من البداية، والباقي منها', () => {
    const meter = speedMeter(3_000);
    expect(meter(0, 0)).toBe(0);
    for (let s = 1; s <= 10; s += 1) meter(s * MB, s * 1000);        // بطيء: 1 ميجا/ث
    let bps = 0;
    for (let s = 11; s <= 16; s += 1) bps = meter((10 + (s - 10) * 8) * MB, s * 1000); // تحسّن النت: 8
    expect(bps / MB).toBeCloseTo(8, 1);
    expect(progressFacts(26 * MB, 58 * MB, bps)).toEqual({ size: '26 من 58 ميجا', speed: '8.0 ميجا/ث', left: 'باقي 4 ث' });
  });
  it('ما لا يُعرف لا يُكتب رقمًا', () => {
    expect(progressFacts(0, 0, 0)).toEqual({ size: null, speed: null, left: null });
    expect(progressFacts(1 * MB, 60 * MB, 20_000).speed).toBe('20 كيلو/ث');
  });
});

describe('بانل التحديث', () => {
  it('يقول وش الجديد والحجم، و«إلغاء» يغلقه ويؤجله ولا يبدأ شيئًا', async () => {
    vi.useFakeTimers();
    const start = vi.fn(), onLater = vi.fn();
    const { document, $ } = mount({ start, onLater });
    expect($('.vup__notes b').textContent).toBe('الأصدقاء');
    expect($('.vup__facts').textContent).toContain('60 ميجا');
    $('.vup__later').onclick();
    await vi.advanceTimersByTimeAsync(400);
    expect([start.mock.calls.length, onLater.mock.calls.length, document.querySelector('.vup')]).toEqual([0, 1, null]);
  });
  it('الزر نفسه يصير التقدم بأرقامه، والإخفاء لا يوقف التنزيل، والفشل يرجعه بسببه', async () => {
    let ui;
    const { panel, $ } = mount({ start: (u) => { ui = u; } });
    $('.vup__go').onclick();
    await Promise.resolve();
    ui.progress(0.5);
    expect([$('.vup__label').textContent, $('.vup__stats dd').textContent, $('.vup__later').textContent]).toEqual(['50٪', '30 من 60 ميجا', 'أخفِه']);
    $('.vup__later').onclick();
    expect(panel.visible).toBe(false);
    ui.idle('انقطع النت');
    expect([panel.visible, $('.vup__say').textContent, $('.vup__label').textContent, $('.vup__later').textContent]).toEqual([true, 'انقطع النت', 'حدّث الآن', 'إلغاء']);
  });
  it('العنوان وشرحه', () => {
    expect(noteParts('الأصدقاء: من جديد')).toEqual({ title: 'الأصدقاء', body: 'من جديد' });
    expect(noteParts('إصلاحات')).toEqual({ title: 'إصلاحات', body: null });
  });
});

describe('بيان Debug', () => {
  const at = (p) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');
  it('ملاحظاته مكتوبة لكل نسخة، والتحديث ليس إجباريًا ما لم يُقصد', () => {
    const notes = JSON.parse(at('tools/debug-notes.json'));
    expect(notes.items.length).toBeGreaterThan(0);
    expect(notes.items.length).toBeLessThanOrEqual(6);
    for (const n of notes.items) expect(n.length).toBeLessThanOrEqual(110);
    const flow = at('.github/workflows/android-debug.yml');
    expect(flow).not.toMatch(/'minimumSupportedVersionCode':int\(os\.environ\['CODE'\]\)/);
    expect(flow).toContain("'changelog':notes['items']");
  });
});
