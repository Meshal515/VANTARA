import { parseHTML } from 'linkedom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bindAccount, prefDefs, resetPref } from '../../lib/prefs.js';
import { tuneGroups, TUNE_PAGES } from '../../lib/tune/index.js';
import { CATEGORIES, visibleCategories } from '../settings-center.js';
import { createSettingsPages } from './pages.js';
import { renderSettingsHome } from './overview.js';
import { pickColumns, renderTune, tuneIndex, tuneLine } from './tune.js';
import { EXTRAS } from '../extras/index.js';

let doc, sheets;
const el = (tag, cls, text) => { const n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
beforeEach(() => {
  doc = parseHTML('<html><body></body></html>').document;
  sheets = [];
  vi.stubGlobal('document', doc);
  vi.stubGlobal('Image', function () { return doc.createElement('img'); });
  const disk = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, v) });
  bindAccount(null);
  for (const d of prefDefs()) resetPref(d.id);
});

/** الصفحات الحقيقية بقشرة بديلة: كل نداء للقشرة يُسجَّل باسمه، فتُعرف وجهة كل سطر بضغطه. */
function app(role, { settings: account = {}, waiting = 0 } = {}) {
  const local = role === 'local', owner = role === 'owner', calls = [], data = { ...account };
  const popups = { phone: true, lockPreview: false, enabled: true, kinds: {} };
  const sync = {
    localMode: local, signedIn: !local, user: { userId: 'me', username: 'sara', displayName: 'سارة', hasPassword: !local, pinDigits: 4 }, rows: () => [], setPin() {}, privacyCapability: async () => ({ recentViewsRevocable: true }),
    ...(local ? {} : { setPassword() {}, listTrust: async () => ({}), deleteAccount() {}, updateServerMeta: async () => ({ ok: true }), pendingMembershipRequests: async () => [] }),
  };
  const deps = {
    openServersGate: () => calls.push('openServersGate'), signOutAccount: () => calls.push('signOutAccount'), exitServer: () => calls.push('exitServer'), migrateServer: () => calls.push('migrateServer'),
    settings: { health: () => ({ state: 'ok', message: 'كل شيء محفوظ' }), ago: () => 'الآن', popups: () => popups, setPopups: (n) => Object.assign(popups, n), phone: () => ({ native: true, openSettings: () => calls.push('openPhoneSettings'), requestPermission() {} }), labels: { MESSAGE: 'رسائل', NEW_UNIT: 'جديد المفضلة', INVITE: 'دعوات' }, syncNow: async () => {} },
  };
  const known = {
    el, glyph: () => '<svg class="icon"></svg>', sync, deps, toast: () => {}, me: () => 'me', art: () => () => null, avatarNode: () => el('i', 'avatar'), myViews: () => [], mySettings: () => data, setMySettings: (f) => { calls.push('setMySettings'); Object.assign(data, f); }, renderSettings: () => {},
    owner: () => owner, openSheet: (build) => { const s = el('div'); doc.body.append(s); sheets.push(s); build(s); calls.push('openSheet'); }, closeSheet: () => {}, devicePresenceOn: () => true, discordAvailable: () => false, diagnostics: () => false,
    server: () => ({ name: 'خادم العائلة', avatar: null, policy: 'owner_only', updatable: true, save() {} }), serverName: () => 'خادم العائلة', memberCount: () => 3, pendingRequests: async () => waiting, serverHost: () => 'x.workers.dev', hiddenCount: () => 1,
    collector: () => (owner ? { mode: 'hybrid', name: 'هجين', options: [{ id: 'hybrid', name: 'هجين' }], confirm() {}, evidence: () => calls.push('evidence') } : null), quickAccount: () => ({ on: false, set: () => calls.push('quick') }),
    version: () => '1.0', debugBuild: () => false, hasStorage: () => true, hasAdvanced: () => true, updateCheck: () => ({ value: '1.0', run: () => calls.push('checkUpdate') }),
    keyRow: (row) => row('مفتاح الترجمة', { value: 'بلا', run: () => calls.push('translationKey') }), renderReading: (body, { group, row }) => group('ترجمة الفصول', [owner ? null : row('مفتاح الترجمة', { run: () => calls.push('translationKey') })]), renderAdvanced: () => {}, mountStorage: () => {},
  };
  const ctx = new Proxy(known, { get: (t, k) => (k in t ? t[k] : (t[k] = (...a) => { calls.push([k, ...a.filter((x) => typeof x === 'string')].join(':')); })) });
  const pages = createSettingsPages(ctx);
  const ids = [...visibleCategories({ localMode: local }).map((c) => c.id), ...(owner ? ['serverManage'] : []), 'storage', 'advanced'].filter((id) => pages.has(id));
  const open = (id) => { const body = el('div'); doc.body.append(body); pages.render(id, body); return body; };
  const rows = (body) => [...body.querySelectorAll('.setting')].map((n) => ({ node: n, title: n.querySelector('strong').textContent, value: n.querySelector('.value')?.textContent ?? null }));
  /** وجهة سطر: ما تناديه ضغطته. ورقة بلا نداء آخر وجهتها عنوانها. */
  const goes = (r) => { if (!r.node.onclick) return null; calls.length = 0; r.node.onclick(); const at = calls.filter((c) => c !== 'openSheet'); return at[0] ?? (calls.length ? `sheet:${sheets.at(-1).querySelector('h2')?.textContent}` : null); };
  return { ids, open, rows, goes, calls, data, popups };
}

describe('كل فعل في مكان واحد', () => {
  it.each(['owner', 'member', 'local'])('%s: لا اسم ولا وجهة تتكرر بين الصفحات', (role) => {
    const a = app(role), names = new Map(), places = new Map();
    const note = (map, key, page) => { if (key) map.set(key, [...(map.get(key) ?? []), page]); };
    for (const id of a.ids) for (const r of a.rows(a.open(id))) { note(names, r.title, id); note(places, a.goes(r), id); }
    for (const page of Object.keys(TUNE_PAGES)) for (const g of tuneGroups(page)) for (const r of g.rows) note(names, r.title, page);
    const twice = (map) => [...map].filter(([, at]) => at.length > 1);
    expect(twice(names)).toEqual([]);
    expect(twice(places)).toEqual([]);
    expect(names.size).toBeGreaterThan(role === 'local' ? 15 : 22);
  });
  it('إدارة الخادم فيها كل ما للمالك، ومنطقة الخطر آخرها، والعضو لا يراها', () => {
    const a = app('owner'), body = a.open('serverManage');
    expect([...body.querySelectorAll('.st-group h2')].map((n) => n.textContent)).toEqual(['الأعضاء', 'ما يعمل عليه', 'منطقة الخطر']);
    expect(a.rows(body).map((r) => r.title)).toEqual(['طلبات الانضمام', 'تحديث الخادم', 'الأعضاء', 'روابط الدعوة', 'من ينضم', 'الاسترداد والثقة', 'مفتاح الترجمة', 'آخر التحديثات', 'أعمال محذوفة', 'انقل الخادم', 'عنوان الخادم', 'أعد بناء بيانات هذا الجهاز']);
    const m = app('member');
    expect(m.rows(m.open('serverManage'))).toHaveLength(0);
    const seen = m.ids.flatMap((id) => m.rows(m.open(id)).map((r) => r.title));
    for (const mine of ['الأعضاء', 'طلبات الانضمام', 'انقل الخادم', 'عنوان الخادم']) expect(seen).not.toContain(mine);
    // وما يخص العضو من الأمان موجود عنده
    expect(seen).toEqual(expect.arrayContaining(['كلمة المرور', 'رمز PIN', 'من يساعدك على الاسترداد', 'احذف الحساب']));
  });
});

describe('لا زحمة', () => {
  it('كل صفحة أسطر قليلة: اسم وقيمة، بلا شرح ظاهر ولا أيقونة، ولا مجموعة أطول من خمسة', () => {
    for (const role of ['owner', 'member', 'local']) {
      const a = app(role);
      for (const id of a.ids) {
        const body = a.open(id);
        expect(a.rows(body).length, `${role} ${id}`).toBeLessThanOrEqual(12);
        for (const g of body.querySelectorAll('.st-group')) expect(g.querySelectorAll('.setting').length, `${role} ${id}`).toBeLessThanOrEqual(5);
        for (const r of a.rows(body)) { expect(r.node.querySelector('small'), r.title).toBeNull(); expect(r.title.length, r.title).toBeLessThanOrEqual(26); }
      }
    }
    for (const page of Object.keys(TUNE_PAGES)) for (const g of tuneGroups(page)) expect(g.rows.length, `${page} ${g.title}`).toBeLessThanOrEqual(5);
  });
});

describe('الرئيسية', () => {
  const home = (role, waiting = null) => {
    const body = el('div'), opened = [], owner = role === 'owner';
    renderSettingsHome(body, {
      el, glyph: () => '<svg></svg>', wide: false, categories: visibleCategories({ localMode: role === 'local' }), current: null, warn: {}, version: 'VANTARA 1', open: (id, hit) => opened.push([id, hit?.title ?? null]),
      me: { node: el('i'), name: 'سارة', line: '@sara', open: () => opened.push(['me', null]) }, server: owner ? { node: el('i'), name: 'خادم العائلة', line: 'إدارة الخادم', waiting } : null,
      index: () => { const a = app(role); return [...tuneIndex('watch'), ...a.ids.flatMap((id) => a.rows(a.open(id)).map((r) => ({ cat: id, in: id, title: r.title, text: r.node.dataset.about ?? '' })))]; },
    });
    const find = (text) => { const i = body.querySelector('input'); i.value = text; i.oninput(); return [...body.querySelectorAll('.sg-results .sg-row')]; };
    return { body, opened, find };
  };
  it('البحث، ثم حسابك، ثم إدارة الخادم لمالكه، ثم الأصدقاء', () => {
    const order = (role) => [...home(role).body.querySelectorAll('input, .sg-me strong, .sg-row strong')].slice(0, 5).map((n) => n.textContent || n.placeholder);
    expect(order('owner')).toEqual(['ابحث في الإعدادات', 'سارة', 'خادم العائلة', 'الأصدقاء والخصوصية', 'المشاهدة']);
    expect(order('member')).toEqual(['ابحث في الإعدادات', 'سارة', 'الأصدقاء والخصوصية', 'المشاهدة', 'القراءة']);
    expect(order('local')).toEqual(['ابحث في الإعدادات', 'سارة', 'المشاهدة', 'القراءة', 'المظهر']);
    // لا بطاقات مصورة ولا سطر شرح تحت الأسماء
    expect(home('owner').body.querySelectorAll('.sg-door, .sg-row small')).toHaveLength(0);
    expect(home('owner').body.querySelectorAll('.sg-row')).toHaveLength(CATEGORIES.length);
  });
  it('من ينتظر موافقة المالك يُعرف من الرئيسية', async () => {
    const h = home('owner', Promise.resolve(2));
    await Promise.resolve(); await Promise.resolve();
    expect(h.body.querySelector('[data-cat="serverManage"] small').textContent).toBe('طلبا انضمام ينتظرانك');
  });
  it('البحث يصل لكل ضبط، بالكلمة التي يكتبها الشخص، ويفتح سطره', () => {
    const h = home('owner');
    for (const [typed, title] of [['روسي', 'صوت الأنمي'], ['خط', 'شكل الترجمة: الخط'], ['نوم', 'مؤقت النوم'], ['مقدمة', 'المقدمة والنهاية: المقدمة'], ['4k', 'الجودة: على الواي فاي'], ['لوحة المالك', 'الأعضاء'], ['passport', 'احفظها في ملف'], ['PIN', 'رمز PIN'], ['دعوة', 'روابط الدعوة']]) {
      const hits = h.find(typed).map((n) => n.querySelector('strong').textContent);
      expect(hits, typed).toContain(title);
    }
    h.find('مؤقت النوم')[0].onclick();
    expect(h.opened.at(-1)).toEqual(['watch', 'مؤقت النوم']);
    expect(h.find('كلمة لا وجود لها')).toHaveLength(0);
  });
});

describe('المزايا الإضافية', () => {
  const page = () => { const body = el('div'); doc.body.append(body); renderTune(body, { el, glyph: () => '<svg></svg>', toast: () => {}, openSheet: () => {}, closeSheet: () => {}, wide: true, localMode: false, section: 'anime', art: () => null, page: 'extras' }); return body; };
  it('كل ميزة سطر يُقلب في مكانه وتحته ما تفعل، وكلمتها في الرئيسية تتبعه', async () => {
    const body = page(), rows = [...body.querySelectorAll('.setting')];
    expect(rows.map((r) => r.querySelector('strong').textContent)).toEqual(EXTRAS.map((x) => x.title));
    expect(rows.map((r) => r.querySelector('small').textContent)).toEqual(EXTRAS.map((x) => x.note));
    expect([tuneLine('extras'), tuneLine('watch'), body.querySelector('.tn-panel')]).toEqual(['2 من 3', null, null]);
    const flip = rows[2].querySelector('input'); flip.checked = true; flip.onchange();
    expect(tuneLine('extras')).toBe('كلها');
  });
});

// قرار المالك (31 ديسمبر 2026): سطر «رسوم المعاينة» صار صفحة لكل ما ليس لنا، وفيها الرسامون (شرط رخصتهم)
it('الحقوق والتراخيص: سطر واحد في آخر «المساعدة»، وكل اسم يفتح موقع صاحبه، والرسامون برخصهم', () => {
  const a = app('member'), last = a.rows(a.open('about')).at(-1);
  expect([last.title, a.goes(last)]).toEqual(['الحقوق والتراخيص', 'openSettingsPane:rights']);
  const body = a.open('rights'), text = body.textContent;
  expect(body.querySelector('p').textContent).toBe('لا ترتبط فانتارا بأي خدمة أو مشروع مذكور هنا، ولا تحظى بتأييده.'); // أول ما يُقرأ
  expect(text).toMatch(/تستعملها فانتارا، ولا ترتبط بها ولا تحظى بتأييدها.*AniList/);
  expect(text).toMatch(/مقصوصة ومعالجة.*David Revoy.*CC BY 4\.0/);
  const taps = [...body.querySelectorAll('button')];
  expect(taps.length).toBeGreaterThan(50);
  for (const b of taps) { a.calls.length = 0; b.onclick(); expect(a.calls[0], b.textContent).toMatch(/^openLink:https:\/\//); }
});

it('الشرائح تتوزع بالتساوي: لا خيار وحيدًا في سطر', () => {
  const names = (n, long = false) => Array.from({ length: n }, () => (long ? 'مباشر أولًا دائمًا' : '1080'));
  for (let n = 2; n <= 12; n++) for (const long of [false, true]) expect(n % pickColumns(names(n, long)), `${n} ${long}`).not.toBe(pickColumns(names(n, long)) > 1 ? 1 : -1);
});

describe('ما يُفتح من سطر', () => {
  it('ما يراه الأصدقاء: كل قائمة بمفتاحها، والعدد في السطر، والسجل لا يُقال أُخفي والخادم لا يقدر', async () => {
    const a = app('member', { settings: { shareTop: false } });
    const row = () => a.rows(a.open('privacy')).find((r) => r.title === 'ما يراه أصدقاؤك');
    expect(row().value).toBe('8 من 10');
    row().node.onclick();
    const sheet = sheets.at(-1), flip = async (name, on) => { const n = [...sheet.querySelectorAll('.setting')].find((x) => x.querySelector('strong').textContent === name).querySelector('input'); n.checked = on; n.onchange(); await new Promise((r) => setTimeout(r, 0)); };
    await flip('المكتبة', false); await flip('آخر المشاهدات', false); await flip('إحصائيات المتابعة', true);
    expect(a.data).toMatchObject({ shareLibrary: false, showRecentViews: false, shareInsights: true });
    expect(sheet.textContent).toContain('مدة المتابعة');
    const hidden = app('member', { settings: { privateAll: true } });
    expect(hidden.rows(hidden.open('privacy')).map((r) => r.title)).toEqual(['أخفِ كل شيء', 'شارك نشاطي من هذا الجهاز', 'اعرض لي ما يقرؤه أصدقائي']);
  });
  it('أنواع الإشعارات كلها في مكان واحد، والمحلي لا يُعرض له ما لا يصله', () => {
    const a = app('member'), kinds = a.rows(a.open('alerts')).find((r) => r.title === 'الأنواع');
    expect(kinds.value).toBe('كلها');
    kinds.node.onclick();
    expect([...sheets.at(-1).querySelectorAll('.setting strong')].map((n) => n.textContent)).toEqual(['رسائل', 'جديد المفضلة', 'دعوات']);
    const l = app('local');
    expect(l.rows(l.open('alerts')).map((r) => r.title)).toEqual(['داخل التطبيق', 'الأنواع']);
  });
});
