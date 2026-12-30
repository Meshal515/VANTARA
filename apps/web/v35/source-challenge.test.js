// موقع مصدر يطلب تحققًا بيد المستخدم: يُعلَّم المصدر، والبقية تكمل، ولا يُفتح شيء إلا بضغطة، وبعد النجاح يُسأل هو وحده.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
vi.mock('../lib/extension-engine.js', () => ({ default: { isAvailable: () => true, sources: vi.fn(), search: vi.fn(), chapters: vi.fn(), series: vi.fn() } }));
vi.mock('../lib/chapter-store.js', () => ({ readWork: vi.fn(), writeWork: vi.fn(), readKv: vi.fn(), writeKv: vi.fn() }));
import engine from '../lib/extension-engine.js';
import { readWork, writeWork } from '../lib/chapter-store.js';
import { discoverEditions, failureOf, loadWork, resetSources } from './works.js';
import { createWorkVerify } from './shell/work-verify.js';
import { createHumanSources, searchOnly } from './human-sources.js';
import { createSourceVerification } from '../lib/source-verification.js';

const A = 'eu.kanade.tachiyomi.extension.ar.teamx', B = 'eu.kanade.tachiyomi.extension.ar.mangalek', C = 'eu.kanade.tachiyomi.extension.ar.azora';
const title = 'The Long Way Of The Warrior';
const chapter = (n) => ({ url: `/c/${n}`, chapterNumber: n, name: `الفصل ${n}` });
const edition = (sourceId) => ({ sourceId, label: sourceId, manga: { title, url: `/${sourceId}` } });
const challenge = () => Object.assign(new Error('الموقع يطلب تحققًا'), { code: 'VERIFICATION_REQUIRED', data: { verificationHost: 'mangalek.com' } });
const work = (ids) => ({ id: 'ext:lww', title: { english: title }, _work: { key: 'lww', title, editions: ids.map(edition) } });
const flush = async () => { for (let i = 0; i < 20; i += 1) await new Promise((r) => setTimeout(r, 0)); };
let verified, saved;
/** تحقق من منصة أندرويد: السجل الحقيقي (lib/source-verification.js) بإضافة بديلة. */
const platform = (result = { state: 'verified' }) => {
  const plugin = { addListener: async () => ({ remove() {} }), pending: async () => ({ pending: [{ host: 'mangalek.com', sourceId: B, state: 'required' }] }), begin: vi.fn(async ({ host }) => { if (result.state === 'verified') verified = true; return { host, ...result }; }) };
  return { plugin, verification: createSourceVerification({ plugin }) };
};

beforeEach(() => {
  vi.clearAllMocks(); resetSources(); verified = false; saved = null;
  engine.sources.mockResolvedValue([A, B, C].map((id) => ({ id, label: id, warning: 'SAFE', lang: 'ar' })));
  engine.chapters.mockImplementation(async (id) => { if (id === B && !verified) throw challenge(); return [chapter(id === B ? 12 : 10)]; });
  engine.series.mockImplementation(async (id) => ({ manga: { title }, chapters: await engine.chapters(id) }));
  engine.search.mockImplementation(async (id) => { if (id === B && !verified) throw challenge(); return { mangas: id === C ? [] : [{ title, url: `/${id}` }] }; });
  readWork.mockImplementation(async () => saved);
  writeWork.mockImplementation(async (_id, w) => { saved = { at: Date.now(), ...w }; });
});

describe('مصدر مانجا', () => {
  it('يحمل المضيف وعلامة التحقق، ومن أكمل التحقق ورُفض لا زر له', () => {
    expect(failureOf(challenge())).toMatchObject({ needsVerification: true, verificationHost: 'mangalek.com' });
    expect(failureOf(Object.assign(new Error('x'), { code: 'VERIFICATION_REQUIRED', verificationHost: 'a.com' })).verificationHost).toBe('a.com');
    expect(failureOf(Object.assign(new Error('x'), { code: 'SITE_PROTECTED' })).needsVerification).toBeUndefined();
    expect(failureOf(new Error('HTTP error 403')).needsVerification).toBeUndefined();
  });

  it('البحث في المصادر: لا جولة ثانية لمن طلب تحققًا، والبقية تكمل', async () => {
    const found = await discoverEditions(work([]), {});
    expect(found.map((e) => e.sourceId)).toEqual([A]);
    expect(found.challenged).toEqual([expect.objectContaining({ sourceId: B, needsVerification: true, verificationHost: 'mangalek.com' })]);
    // جولة ثانية كانت ستكرر كل أسئلته؛ الأسئلة نفسها (صيغ العنوان) بلا تكرار
    const asked = engine.search.mock.calls.filter(([id]) => id === B).map(([, q]) => q);
    expect(new Set(asked).size).toBe(asked.length);
  });

  it('عمل مفتوح: التحقق يعيد سؤال المصدر وحده وتنضم فصوله لما هو معروض', async () => {
    const full = await loadWork(work([A, B]), { discover: false });
    expect(full._chapters.map((r) => r.number)).toEqual([10]);
    const state = { current: full };
    const { plugin, verification } = platform();
    const ctx = { emptyState: vi.fn(), openWork: vi.fn(), q: () => null, refreshDetailMeta: vi.fn(), rememberWork: vi.fn(), renderChapters: vi.fn(), renderSources: vi.fn(), setStoredCta: vi.fn(), sourceVerification: verification, state, toast: vi.fn(), currentPage: () => 'detail' };
    const ui = createWorkVerify(ctx);
    await flush();
    expect(plugin.begin).not.toHaveBeenCalled(); // لا شيء بلا ضغطة
    engine.chapters.mockClear(); engine.series.mockClear(); engine.search.mockClear();
    await ui.verifyWorkSource(full._failedSources.find((f) => f.sourceId === B));
    await flush();
    expect(plugin.begin).toHaveBeenCalledTimes(1);
    expect([...engine.chapters.mock.calls, ...engine.series.mock.calls].map(([id]) => id)).toEqual([B]);
    expect(engine.search).not.toHaveBeenCalled();
    expect(state.current._chapters.map((r) => r.number).sort((a, b) => a - b)).toEqual([10, 12]);
    expect(state.current._failedSources).toEqual([]);
    expect(ctx.renderChapters).toHaveBeenCalledTimes(1);
    ui.destroy(); verification.close();
  });

  it('مصدر لم تُعرف نسخته بعد: يُبحث فيه وحده', async () => {
    const full = await loadWork(work([A]), {});
    expect(full._failedSources).toEqual([expect.objectContaining({ sourceId: B, needsVerification: true })]);
    engine.search.mockClear(); verified = true;
    const again = await loadWork(full, { only: new Set([B]) });
    expect([...new Set(engine.search.mock.calls.map(([id]) => id))]).toEqual([B]);
    expect(again._chapters.map((r) => r.number).sort((a, b) => a - b)).toEqual([10, 12]);
  });

  it('لا فصول من أي مصدر: الزر باسم المصدر، وضغطة لمصدر واحد، والإلغاء لا يعيد الفتح ولا يسأل', async () => {
    const full = await loadWork(work([B]), { discover: false });
    const { plugin, verification } = platform({ state: 'cancelled' });
    const ctx = { emptyState: vi.fn(), openWork: vi.fn(), q: () => null, refreshDetailMeta() {}, rememberWork() {}, renderChapters() {}, renderSources() {}, setStoredCta: vi.fn(), sourceVerification: verification, state: { current: full }, toast: vi.fn(), currentPage: () => 'detail' };
    const ui = createWorkVerify(ctx);
    ui.paintNoChapters(full, full);
    const { action } = ctx.emptyState.mock.calls[0][1];
    expect(action.label).toContain('تحقّق من');
    engine.chapters.mockClear(); engine.series.mockClear();
    action.run(); await flush();
    expect(plugin.begin).toHaveBeenCalledTimes(1);
    expect(engine.chapters.mock.calls.length + engine.series.mock.calls.length).toBe(0);
    expect(ctx.openWork).not.toHaveBeenCalled();
    expect(ctx.toast).toHaveBeenCalledTimes(1);
    ui.destroy(); verification.close();
  });

  it('تحقق موقع آخر لا يحرّك هذا العمل', async () => {
    const full = await loadWork(work([A, B]), { discover: false });
    const ctx = { emptyState() {}, openWork() {}, q: () => null, refreshDetailMeta() {}, rememberWork() {}, renderChapters: vi.fn(), renderSources() {}, setStoredCta() {}, state: { current: full }, toast() {}, currentPage: () => 'detail' };
    const other = createSourceVerification({ plugin: { addListener: async () => ({ remove() {} }), pending: async () => ({ pending: [{ host: 'other.net', state: 'required' }] }), begin: async ({ host }) => ({ host, state: 'verified' }) } });
    const ui = createWorkVerify({ ...ctx, sourceVerification: other });
    await other.ready; engine.chapters.mockClear();
    expect((await other.begin('other.net')).ok).toBe(true); await flush();
    expect(engine.chapters).not.toHaveBeenCalled();
    ui.destroy(); other.close();
  });
});

describe('أنمي وسينما: زر في ورقة السيرفرات', () => {
  const setup = (verify) => {
    vi.stubGlobal('document', parseHTML('<html><body></body></html>').document);
    const el = (tag, cls) => { const n = document.createElement(tag); if (cls) n.className = cls; return n; };
    const engineOf = { verify: vi.fn(verify), sources: async () => [{ id: 's1', domain: 'https://s1.net' }, { id: 's2', domain: 'https://s2.net' }] };
    const ask = vi.fn(async () => {}), toast = vi.fn();
    const human = createHumanSources({ engine: engineOf, el, button: (cls, _html, run) => { const b = el('button', cls); b.onclick = run; return b; }, linkClass: 'x', toast, nameOf: (id) => `<i>${id}</i>`, ask });
    return { human, engineOf, ask, toast, slot: human.mount() };
  };

  it('يظهر حين يطلب مصدر تحققًا، ولا يفتح شيئًا قبل الضغط، ويُسأل المصدر وحده بعد النجاح مرة واحدة', async () => {
    const { human, engineOf, ask, slot } = setup(async () => ({ ok: true }));
    expect(slot.host.hidden).toBe(true);
    human.note('s1'); human.note('s2');
    expect(slot.host.hidden).toBe(false);
    const [first] = slot.host.querySelectorAll('button');
    expect(first.textContent).toBe('تحقّق من <i>s1</i>'); // اسم الإضافة نص لا HTML
    expect(engineOf.verify).not.toHaveBeenCalled();
    first.onclick(); await flush();
    expect(engineOf.verify.mock.calls).toEqual([['s1']]);
    expect(ask.mock.calls).toEqual([[['s1']]]);
    expect(human.list()).toEqual(['s2']);
    human.destroy();
  });

  it('الإلغاء يُبقي الزر ويقول السبب، ولا يعيد الفتح', async () => {
    const { human, engineOf, ask, toast, slot } = setup(async () => ({ ok: false, error: 'أُلغي التحقق' }));
    human.note('s1');
    slot.host.querySelector('button').onclick(); await flush();
    expect([engineOf.verify.mock.calls.length, ask.mock.calls.length, human.list(), toast.mock.calls[0][0]]).toEqual([1, 0, ['s1'], 'أُلغي التحقق']);
    human.destroy();
  });

  it('تحقق من شاشة أخرى يعيد سؤال مصدره هنا', async () => {
    const { human, ask } = setup(async () => ({ ok: true }));
    human.note('s1'); human.note('s2');
    const v = createSourceVerification({ plugin: { addListener: async () => ({ remove() {} }), pending: async () => ({ pending: [{ host: 'www.s2.net', state: 'required' }] }), begin: async ({ host }) => ({ host, state: 'verified' }) } });
    await v.ready; await v.begin('www.s2.net'); await flush();
    expect(ask.mock.calls).toEqual([[['s2']]]);
    human.destroy(); v.close();
  });

  it('البحث في مصدر واحد يستثني غيره ويقف عند أول اسم طابق', async () => {
    const calls = [];
    const e = { sources: async () => [{ id: 's1' }, { id: 's2' }, { id: 's3' }], searchStream: (q, c, onHit, o) => { calls.push([q, o.exclude]); onHit({ sourceId: 's2', items: [{ title: q }] }); return { done: Promise.resolve(true) }; } };
    const take = vi.fn((items) => items[0].title === 'b');
    expect(await searchOnly(e, { queries: ['a', 'b', 'c'], content: 'anime', ids: ['s2'], take, onHuman() {} })).toBe(true);
    expect(calls).toEqual([['a', ['s1', 's3']], ['b', ['s1', 's3']]]);
  });
});

it('آخر التحديثات: تحقق من شاشة أخرى يجلب قسم ذلك المصدر وحده', async () => {
  vi.stubGlobal('document', parseHTML('<html><body><div id="r"></div></body></html>').document);
  const { mountMangaSourceSections } = await import('./latest-hub.js');
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const refreshSource = vi.fn(async () => ({}));
  const v = createSourceVerification({ plugin: { addListener: async () => ({ remove() {} }), pending: async () => ({ pending: [{ host: 'one.net', state: 'required' }, { host: 'two.net', state: 'required' }] }), begin: async ({ host }) => ({ host, state: 'verified' }) } });
  const feeds = new Map(['one', 'two'].map((id) => [id, { status: 'verification_required', items: [], verificationHost: `${id}.net` }]));
  const hub = mountMangaSourceSections(document.getElementById('r'), {
    el, getSources: async () => [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }], sourceVerification: v, visible: () => true,
    runner: { running: false, getCachedSourceFeeds: async () => feeds, onSourceUpdate: () => () => {}, onProgress: () => () => {}, refreshSource, manualRefresh: async () => {} },
  });
  await v.ready; await flush();
  await v.begin('two.net'); await flush();
  expect(refreshSource.mock.calls).toEqual([['two']]);
  hub.destroy();
  v.close();
});

describe('الموقع محجوب على الشبكة: لا زر تحقق لا ينفع، بل «أعد المحاولة»', () => {
  const blocked = { ok: false, reason: 'network_blocked', error: 'الموقع محجوب على شبكتك' };

  it('صفحة العمل: الزر يتبدل، ويسأل المصدر وحده بعد تغيير الشبكة', async () => {
    const full = await loadWork(work([B]), { discover: false });
    const state = { current: full };
    const beginSource = vi.fn(async () => blocked);
    const ctx = { emptyState: vi.fn(), openWork: vi.fn(), q: () => null, refreshDetailMeta() {}, rememberWork() {}, renderChapters: vi.fn(), renderSources() {}, setStoredCta() {}, sourceVerification: { beginSource }, state, toast: vi.fn(), currentPage: () => 'detail' };
    const ui = createWorkVerify(ctx);
    ui.paintNoChapters(full, full);
    ctx.emptyState.mock.calls[0][1].action.run(); await flush();
    const { action, text } = ctx.emptyState.mock.calls.at(-1)[1];
    expect(action.label).toBe('أعد المحاولة');
    expect(text).toContain('محجوب على شبكتك');
    verified = true;
    action.run(); await flush();
    expect(beginSource).toHaveBeenCalledTimes(1);
    expect(ctx.openWork).not.toHaveBeenCalled();
    expect(ctx.renderChapters).toHaveBeenCalledTimes(1);
    ui.destroy();
  });

  it('ورقة السيرفرات', async () => {
    vi.stubGlobal('document', parseHTML('<html><body></body></html>').document);
    const el = (tag) => document.createElement(tag);
    const verify = vi.fn(async () => blocked), ask = vi.fn(async () => {});
    const human = createHumanSources({ engine: { verify, sources: async () => [] }, el, button: (_c, _h, run) => { const b = el('button'); b.onclick = run; return b; }, linkClass: 'x', toast() {}, nameOf: () => 'S1', ask });
    const { host } = human.mount();
    human.note('s1');
    host.querySelector('button').onclick(); await flush();
    expect(host.textContent).toBe('أعد المحاولة مع S1');
    host.querySelector('button').onclick(); await flush();
    expect([verify.mock.calls.length, ask.mock.calls]).toEqual([1, [[['s1']]]]);
    human.note('s1'); // سُئل من جديد وما زال يطلب تحققًا: الزر الأول يعود
    expect(host.textContent).toBe('تحقّق من S1');
    human.destroy();
  });

  it('قسم المصدر في آخر التحديثات', async () => {
    vi.stubGlobal('document', parseHTML('<html><body><div id="r"></div></body></html>').document);
    const { mountMangaSourceSections } = await import('./latest-hub.js');
    const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const refreshSource = vi.fn(async () => ({})), beginSource = vi.fn(async () => blocked);
    const hub = mountMangaSourceSections(document.getElementById('r'), {
      el, getSources: async () => [{ id: 'one', name: 'One' }], sourceVerification: { beginSource, pending: () => [] }, visible: () => true,
      runner: { running: false, getCachedSourceFeeds: async () => new Map([['one', { status: 'verification_required', items: [], verificationHost: 'one.net' }]]), onSourceUpdate: () => () => {}, onProgress: () => () => {}, refreshSource },
    });
    await flush();
    const button = () => document.querySelector('.mg-src__state-btn');
    button().click(); await flush();
    expect(button().textContent).toBe('أعد المحاولة');
    expect(document.querySelector('.mg-src__state-label').textContent).toBe('الموقع محجوب على شبكتك');
    button().click(); await flush();
    expect([beginSource.mock.calls.length, refreshSource.mock.calls]).toEqual([1, [['one']]]);
    hub.destroy();
  });
});
