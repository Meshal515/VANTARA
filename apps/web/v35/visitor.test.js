import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';

let sent;
const load = async (answer) => { vi.resetModules(); sent = []; globalThis.VantaraDesktop = { visitor: async (args) => { sent.push(args); return answer; } }; return import('./visitor.js'); };
beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.useRealTimers(); delete globalThis.VantaraDesktop; });

describe('وضع أول زائر', () => {
  it('العلامة للزائر وحده: لمسة تقول ما هي، والثانية ترجع، والأولى وحدها لا ترجع', async () => {
    const { mountVisitorMark } = await load({ available: true, active: true }), { document } = parseHTML('<html><body></body></html>');
    const mark = await mountVisitorMark(document);
    expect(mark.textContent).toBe('ارجع إلى نسختي');
    mark.click(); vi.advanceTimersByTime(6000); mark.click(); expect(sent).toEqual([{}]);
    mark.click(); expect(sent).toEqual([{}, { on: false }]);
  });
  it('في نسختك لا علامة، وفي الويب الوضع غير متاح أصلًا', async () => {
    const own = await load({ available: true, active: false }), { document } = parseHTML('<html><body></body></html>');
    expect(await own.mountVisitorMark(document)).toBe(null);
    expect(own.visitorState()).toEqual({ available: true, active: false });
    vi.resetModules(); delete globalThis.VantaraDesktop;
    const web = await import('./visitor.js'); await web.visitorReady();
    expect(web.visitorState().available).toBe(false);
  });
});
