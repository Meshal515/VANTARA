/** «اختر فانتاراك»: من يراه، وماذا يُحفظ، وأنه لا يحبس أحدًا. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { choiceDue, chooseLook, offerChoice, settleChoice } from './choose-look.js';
import { readAppearance } from '../v35/appearance.js';

let document, map, seen;
const open = (host) => {
  host.append(document.createElement('iframe'));
  const live = { ready: true, state: {}, choose: (v) => seen.push(v), show: (v) => { live.state = v; }, destroy: vi.fn() };
  open.live = live;
  return live;
};
beforeEach(() => {
  vi.useFakeTimers();
  ({ document } = parseHTML('<html><body><div id="root"></div></body></html>'));
  map = new Map();
  seen = [];
  vi.stubGlobal('document', document);
  vi.stubGlobal('innerWidth', 390);
  vi.stubGlobal('innerHeight', 844);
  vi.stubGlobal('localStorage', { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const saved = () => JSON.parse(map.get('vantara.appearance.v1') ?? '{}');
const options = () => [...document.querySelectorAll('.vchoose__opt')];
const question = () => document.querySelector('.vchoose__q').textContent;
const start = async (over) => { const done = vi.fn(); const run = chooseLook({ section: 'manga', open, ...over }); run.then(done, () => {}); await vi.dynamicImportSettled(); return { done, run }; };

describe('اختر فانتاراك', () => {
  it('جهاز جديد يُسأل مرة واحدة؛ ومن له مظهر محفوظ لا يُسأل أبدًا', async () => {
    expect(choiceDue()).toBe(false);
    offerChoice();
    expect(choiceDue()).toBe(true);
    await start();
    await vi.advanceTimersByTimeAsync(0);
    expect(choiceDue()).toBe(false);
    offerChoice();
    expect(choiceDue()).toBe(false);
    map.clear();
    map.set('vantara.appearance.v1', JSON.stringify({ home: 'calm' }));
    offerChoice();
    expect(choiceDue()).toBe(false);
    map.clear();
    offerChoice();
    settleChoice(); // استعاد نسخته
    expect(choiceDue()).toBe(false);
  });

  it('ثلاثة أسئلة: الشكلان يتناوبان وحدهما، والضغطة تحفظ وتنقل، والأخير إلى الرئيسية', async () => {
    const { done, run } = await start();
    await vi.advanceTimersByTimeAsync(100);
    expect(question()).toBe('كيف تستقبلك الرئيسية؟');
    expect(options()[0].className).toMatch(/is-shown/);
    await vi.advanceTimersByTimeAsync(3100);
    expect(options()[1].className).toMatch(/is-shown/);
    expect(saved()).toEqual({}); // العرض وحده لا يحفظ شيئًا
    options()[1].click();
    expect(saved().home).toBe('calm');
    await vi.advanceTimersByTimeAsync(1000);
    expect(question()).toBe('وكيف تُفتح لك الأعمال؟');
    options()[1].click();
    options()[0].click(); // ضغطة ثانية أثناء الانتقال لا تغيّر ما اختاره
    expect(readAppearance().style).toMatchObject({ manga: 'profile', anime: 'screen', cinema: 'premiere' });
    await vi.advanceTimersByTimeAsync(1000);
    options()[1].click();
    expect(saved()).toMatchObject({ home: 'calm', accent: { manga: 'emerald', anime: 'anime', cinema: 'cinema' } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(done).toHaveBeenCalledTimes(1);
    (await run).leave();
    await vi.advanceTimersByTimeAsync(3000);
    expect(document.querySelector('.vchoose')).toBeNull();
    expect(open.live.destroy).toHaveBeenCalled();
    expect(document.documentElement.hasAttribute('data-entry-choose')).toBe(false);
  });

  it('«تخطَّ» من أول ثانية، قبل أن تجهز المعاينة: لا يحفظ شيئًا ويفتح الرئيسية', async () => {
    const { done } = await start({ open: (host) => Object.assign(open(host), { ready: false }) });
    await vi.advanceTimersByTimeAsync(100);
    document.querySelector('.vchoose__skip').click();
    await vi.advanceTimersByTimeAsync(0);
    expect(done).toHaveBeenCalledTimes(1);
    expect(saved()).toEqual({});
  });

  it('لا يحبس أحدًا: معاينة لا تجهز تُترك بعد مهلة، ومعاينة تفشل لا تترك شاشة سوداء', async () => {
    const { done } = await start({ open: (host) => Object.assign(open(host), { ready: false }) });
    await vi.advanceTimersByTimeAsync(6200);
    expect(done).toHaveBeenCalledTimes(1);
    document.querySelector('.vchoose').remove();
    await expect(chooseLook({ section: 'manga', open: () => { throw new Error('no iframe'); } })).rejects.toThrow('no iframe');
    expect(document.querySelector('.vchoose')).toBeNull();
    expect(document.documentElement.hasAttribute('data-entry-choose')).toBe(false);
  });
});
