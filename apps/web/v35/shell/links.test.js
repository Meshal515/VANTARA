import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bindAccount } from '../../lib/prefs.js';
import { CLIENTS } from '../../lib/link/clients.js';
import { listServices } from '../../test-support/list-services.js';
import { createRows } from '../settings/rows.js';
import { createLinkSection } from './links.js';

const settle = (ms = 0) => new Promise((r) => setTimeout(r, ms));
let doc, world, vault, events, before;
beforeEach(() => {
  doc = parseHTML('<html><body></body></html>').document;
  const disk = new Map();
  vault = new Map(); events = []; before = { ...CLIENTS };
  world = listServices({ catalog: [{ id: 1, title: 'One', episodes: 12 }], anilist: { ANIME: { 1: { progress: 2 } } } });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('localStorage', { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, String(v)) });
  vi.stubGlobal('Capacitor', { getPlatform: () => 'android', Plugins: {
    LinkApi: { request: world.send }, App: { addListener: async (_n, fn) => { events.push(fn); return { remove() { events.splice(events.indexOf(fn), 1); } }; }, getLaunchUrl: async () => null },
    SecretStore: { put: async ({ name, value }) => { vault.set(name, value); return { ok: true }; }, get: async ({ name }) => ({ value: vault.get(name) ?? null }), remove: async ({ name }) => { vault.delete(name); } },
  } });
  vi.stubGlobal('open', vi.fn());
  bindAccount(null);
  Object.assign(CLIENTS, { anilist: '1', mal: 'm', trakt: '' });
});
afterEach(() => { Object.assign(CLIENTS, before); vi.unstubAllGlobals(); });

function app() {
  const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const glyph = () => '<svg class="icon"></svg>', toasts = [], tables = {}, mine = { user_id: 'u1' };
  const sync = { localMode: false, serverId: 's', user: { userId: 'u1' }, rows: (t, f) => (tables[t] ?? []).filter(f), onChange: () => () => {}, push: async () => {}, opState: () => 'committed', enqueue: (kind, p) => {
    if (kind === 'library.add') (tables.library ??= []).push({ ...mine, series_ref: p.seriesRef, series_title: p.seriesTitle });
    if (kind === 'chapter.markMany') (tables.chapter_marks ??= []).push(...p.keys.map((k) => ({ ...mine, chapter_key: k, series_ref: p.seriesRef, read: 1, updated_at: p.at })));
    return 'op';
  } };
  const body = doc.createElement('div'); doc.body.append(body);
  let page = null, sheet = null, drawn = 0;
  const ctx = { el, glyph, sync, toast: (t) => toasts.push(t), ago: () => 'الآن', isOpen: (id) => page === id, openSheet: (build) => { sheet = doc.createElement('div'); doc.body.append(sheet); build(sheet); }, closeSheet: () => { sheet?.remove(); sheet = null; },
    openPage: (id) => { page = id; ctx.refresh(); }, refresh: () => { if (!page) return; drawn += 1; body.replaceChildren(); section.render(page, body, createRows({ el, glyph, body, openSheet: ctx.openSheet, closeSheet: ctx.closeSheet })); } };
  const section = createLinkSection(ctx);
  return { section, body, toasts, ctx, tables, get sheet() { return sheet; }, get drawn() { return drawn; }, rows: () => section.rows((title, o) => ({ title, ...o })), text: () => body.querySelector('.ln-head').textContent, titles: () => [...body.querySelectorAll('.setting strong')].map((n) => n.textContent) };
}

it('خدمة بلا معرّف لا تُعرض، وجهاز بلا مخزن مشفّر لا يعرض شيئًا', async () => {
  const a = app(); await settle();
  expect(a.rows().map((r) => [r.title, r.value])).toEqual([['AniList', 'غير مرتبط'], ['MyAnimeList', 'غير مرتبط']]);
  delete globalThis.Capacitor.Plugins.SecretStore;
  const b = app(); await settle();
  expect([b.rows(), b.section.has('linkAnilist')]).toEqual([[], false]);
});

it('من الزر إلى المزامنة: ما سيحدث يُقال قبل أن يحدث، ثم يصل العمل، والصفحة لا يُعاد رسمها مع كل خطوة', async () => {
  const a = app(); await settle();
  a.ctx.openPage('linkAnilist');
  expect([a.titles(), a.text()]).toEqual([[], expect.stringContaining('لا يُحذف شيء من الجهتين')]);
  a.body.querySelector('.sh-btn').onclick(); await settle();
  // رمز ناقص: يُقال، ولا يُربط
  const field = a.sheet.querySelector('input'), form = a.sheet.querySelector('form');
  field.value = 'abc'; await form.onsubmit({ preventDefault() {} });
  expect([a.toasts.at(-1), vault.size]).toEqual(['هذا ليس الرمز كاملًا. انسخه كله', 0]);
  field.value = world.token; await form.onsubmit({ preventDefault() {} }); await settle(20);
  expect([a.toasts.at(-1), a.sheet]).toEqual(['ارتبط AniList: fahad', null]);
  expect(a.text()).toContain('يصلك عمل واحد');
  expect(a.tables.library).toBeUndefined();
  const drawn = a.drawn;
  a.body.querySelector('.sh-btn').onclick(); await settle(20);
  expect([a.toasts.at(-1), a.tables.library.length, a.tables.chapter_marks.length, a.drawn]).toEqual(['وصل عمل واحد', 1, 2, drawn]);
  expect(a.text()).toContain('آخر مزامنة الآن');
  expect(a.titles()).toEqual(['المزامنة التلقائية', 'الاتجاه', 'المكتبة', 'التقدم', 'التقييم', 'الأنمي', 'المانجا', 'ألغِ الربط']);
});

it('الرجوع من المتصفح يربط ويفتح الصفحة، ورابط قديم يعيده النظام مع كل تشغيل بلا رسالة', async () => {
  const a = app(); await settle();
  events[0]({ url: 'com.vantara.app://link/mal?code=good&state=old' }); await settle(5);
  expect(a.toasts).toEqual([]);
  a.ctx.openPage('linkMal');
  a.body.querySelector('.sh-btn').onclick(); await settle(5);
  const state = new URL(globalThis.open.mock.calls[0][0]).searchParams.get('state');
  events[0]({ url: `com.vantara.app://link/mal?code=good&state=${state}` }); await settle(20);
  expect(a.toasts.at(-1)).toBe('ارتبط MyAnimeList: fahad_mal');
  expect(a.rows()[1].value).toBe('fahad_mal');
});

it('إلغاء الربط يمحو الرمز ويبقي المكتبة', async () => {
  const a = app(); await settle();
  a.ctx.openPage('linkAnilist'); a.body.querySelector('.sh-btn').onclick(); await settle();
  a.sheet.querySelector('input').value = world.token; await a.sheet.querySelector('form').onsubmit({ preventDefault() {} }); await settle(20);
  a.body.querySelector('.sh-btn').onclick(); await settle(20);
  [...a.body.querySelectorAll('.setting')].at(-1).onclick(); await a.sheet.querySelector('.btn-danger').onclick(); await settle();
  expect([vault.size, a.tables.library.length, a.titles()]).toEqual([0, 1, []]);
});
