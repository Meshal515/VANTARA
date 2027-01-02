/**
 * مسرح صفحة الإضافات (31 ديسمبر 2026): الشاشة نفسها (v35/addons-hub.js) داخل صفحة «الإضافات» المفتوحة، بمحركات ثابتة بلا شبكة.
 * كل دالة تُرسل للصفحة كما هي: لا تعتمد على شيء خارجها. الكتابة تُسجَّل، والتأخير والفشل يُضبطان من الاختبار.
 */

/** @param {{ start?: 'hub'|'stremio'|'mihon'|'cloudstream'|'aniyomi', tab?: string, open?: string, empty?: boolean, many?: boolean, long?: boolean, guard?: boolean, broken?: boolean, offline?: boolean, wait?: number, fail?: string|null }} o */
export async function mountAddons(o = {}) {
  const { renderAddonsHub } = await import('/v35/addons-hub.js');
  const host = document.querySelector('#utilityBody');
  window.__addons?.root?.close?.();
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const stage = { calls: [], wait: o.wait ?? 120, fail: o.fail ?? null, enabled: {} };
  const call = async (name, ...args) => {
    stage.calls.push({ name, args });
    await pause(stage.wait);
    if (stage.fail === name) throw new Error('المحرك رفض الطلب');
  };
  const icon = (n) => `${location.origin}/avatars/${['meshal', 'man', 'd7m'][n % 3]}.webp`;
  const web = o.empty ? [] : [
    { key: 'st.links', name: 'Torrentio', version: '0.0.15', capabilities: ['streams'], contentTypes: ['movie', 'series', 'anime'], enabled: true, pinned: true, logo: icon(0), configuration: { configurable: true } },
    { key: 'st.subs', name: 'OpenSubtitles v3', version: '1.0.1', capabilities: ['subtitles'], contentTypes: ['movie', 'series'], enabled: true, logo: icon(1) },
    { key: 'st.cat', name: 'Cinemeta', version: '3.0.13', capabilities: ['catalog', 'meta'], contentTypes: ['movie', 'series'], enabled: true, stagedVersion: '3.0.14' },
    { key: 'st.off', name: 'كتالوج العرب', version: '2.1.0', capabilities: ['catalog'], contentTypes: ['series'], enabled: false },
    { key: 'st.bad', name: 'Peerflix', version: '1.2.0', capabilities: ['streams'], contentTypes: ['movie'], enabled: true, loadError: 'HTTP 503' },
  ];
  // اسم طويل بلا صورة: لا يُقص الصف ولا يخرج زر عن حافته
  if (o.long) { if (web[1]) Object.assign(web[1], { name: 'Community Subtitles For Everyone Extended Edition', logo: null }); }
  const registry = {
    runtimeName: 'android', list: () => web.map((x) => ({ ...x })), order: (ids) => call('order', ids), pin: async (k, v) => { await call('pin', k, v); web.find((x) => x.key === k).pinned = v; },
    enable: async (k, v) => { await call('enable', k, v); web.find((x) => x.key === k).enabled = v; },
    connection: (k) => { if (!web.find((x) => x.key === k).enabled) throw new Error('الإضافة معطلة'); return { manifestUrl: `https://${k}.example/manifest.json` }; }, configurationUrl: () => null, inspect: async () => { throw new Error('تعذّر الوصول إلى الإضافة'); },
    install: () => call('install'), remove: async (k) => { await call('remove', k); web.splice(web.findIndex((x) => x.key === k), 1); }, activateStaged: async (k) => { await call('update', k); const x = web.find((r) => r.key === k); x.version = x.stagedVersion; x.stagedVersion = null; }, reinstall: () => call('retry'), stage: () => call('stage'),
  };
  const names = {
    cloudstream: ['Akwam', 'Anime4up', 'WitAnime', 'FaselHD', 'ArabSeed', 'CimaNow', 'EgyBest', 'AnimeBlkom', 'Shahid4u', 'MyCima', 'TopCinema', 'Cineby'],
    aniyomi: ['Anime4up', 'WitAnime', 'AnimeRift', 'HiAnime', 'AllAnime', 'AnimePahe'],
    mihon: ['Team X', 'مانجا العرب', 'Azora', 'Lekmanga', 'MangaDex', 'Mangalek', 'Olympus Scans', 'Onma', 'Asura Scans', 'Flame Comics', 'Weeb Central', 'Bato.to', 'مانجا ليك', 'Swat Manga', 'Kaghir'],
  };
  const repos = { cloudstream: [{ url: 'https://raw.githubusercontent.com/journey-cs/repo/repo.json', name: 'عرب ستريم' }], aniyomi: [{ url: 'https://journey-anime.example/index.min.json', name: 'مستودع الأنمي' }], mihon: [{ url: 'https://journey-manga.example/index.min.json', name: 'Keiyoushi' }, { url: 'https://journey-manga2.example/index.min.json', name: 'مستودع ثانٍ' }] };
  const engine = (kind) => {
    const list = o.empty ? [] : names[kind].slice(0, o.many ? 99 : 5).map((name, i) => ({ pkg: `org.${kind}.x${i}`, name, version: `1.4.${i}`, lang: i % 3 === 2 ? 'en' : 'ar', repo: repos[kind][i % repos[kind].length].url, enabled: i !== 3, loadError: i === 4 ? 'HTTP 500' : null, iconUrl: i % 4 === 3 ? null : icon(i) }));
    if (o.long && list[1]) Object.assign(list[1], { name: 'مصدر الأنمي والأفلام العربية الموسّع من المستودع', iconUrl: null });
    const own = o.empty ? [] : [...repos[kind]];
    return {
      list: async () => { if (o.broken) throw new Error('تعذّر الاتصال بالمحرك'); await pause(60); return { repos: own.map((r) => ({ ...r })), installed: list.map((x) => ({ ...x })), pending: !o.empty && kind === 'cloudstream' ? [{ pkg: 'org.waiting', name: 'Dopebox', version: '2' }] : [] }; },
      extensions: async (url) => { await pause(80); if (o.offline) throw new Error('لا اتصال بالإنترنت'); return [
        ...list.filter((x) => x.repo === url).map((x, i) => ({ pkg: x.pkg, name: x.name, lang: x.lang, installed: x.version, version: i === 1 ? '1.5.0' : x.version, update: i === 1, iconUrl: x.iconUrl })),
        ...(kind === 'mihon' ? [{ pkg: 'org.mihon.mixed', name: 'Zz Mixed Fire', lang: 'all', version: '1.4', nsfw: true, warning: 'MIXED', installed: null }, { pkg: 'org.mihon.adult', name: 'Zz Mixed Adult', lang: 'all', version: '1.4', nsfw: true, installed: null }] : []),
        ...Array.from({ length: 60 }, (_, i) => ({ pkg: `org.${kind}.${new URL(url).hostname}.n${i}`, name: `${['Manga', 'Anime', 'Scan', 'Cima'][i % 4]} ${String(i + 1).padStart(2, '0')}`, lang: i % 2 ? 'ar' : 'en', version: '1.2.3', iconUrl: i % 5 ? icon(i) : null })),
      ]; },
      add: async (url) => { await call('addRepo', url); own.push({ url, name: 'مستودع جديد' }); return { repo: { url } }; }, remove: (url) => call('removeRepo', url),
      install: async (repo, pkg) => { await call('installPkg', pkg); list.push({ pkg, name: pkg, version: '1.2.3', lang: 'ar', repo, enabled: true }); }, uninstall: async (pkg) => { await call('uninstall', pkg); list.splice(list.findIndex((x) => x.pkg === pkg), 1); },
      enable: async (pkg, v) => { await call('enable', pkg, v); const x = list.find((r) => r.pkg === pkg); if (x) x.enabled = v; },
    };
  };
  const stack = [{ v: 'hub' }];
  if (o.start && o.start !== 'hub') stack.push({ v: o.start });
  if (o.open) stack.push({ v: 'details', p: o.start, id: o.open });
  const challenges = o.guard ? [{ host: 'witanime.example', sourceName: 'WitAnime', state: 'required' }, { host: 'azora.example', sourceName: 'Azora', state: 'required' }] : [];
  stage.root = renderAddonsHub({
    profile: `journey-${o.profile ?? 'a'}`, registry, repositories: engine('mihon'), cloudstreamRepositories: engine('cloudstream'), animeRepositories: engine('aniyomi'),
    onOpenNativeSource: (x) => stage.calls.push({ name: 'open', args: [x.pkg] }), onOpenSource: (x) => stage.calls.push({ name: 'open', args: [x.key] }), onSourcesChanged: async () => { stage.calls.push({ name: 'changed', args: [] }); },
    verification: { list: () => challenges, subscribe: () => () => {}, begin: async () => ({ ok: true }) },
    initialState: { stack, tab: o.tab ? { [o.start]: o.tab } : {} },
  });
  window.__addons = stage;
  host.replaceChildren(stage.root);
  await pause(450);
}

/** المفتاح كما يراه المستخدم: مسار ومقبض دائري وحال واحد، بلا كلمة. */
export function readAddonSwitch(name) {
  const row = [...document.querySelectorAll('#utilityBody [data-k]')].find((n) => n.querySelector('.y-nm, .y-dn')?.textContent.includes(name)) ?? document.querySelector('#utilityBody');
  const s = row.querySelector('[role="switch"]');
  if (!s) return null;
  const r = s.getBoundingClientRect(), knob = getComputedStyle(s, '::after');
  return {
    on: s.checked ?? s.getAttribute('aria-checked') === 'true', label: s.getAttribute('aria-label'), disabled: s.disabled, opacity: Number(getComputedStyle(s).opacity),
    word: knob.content.replace(/["']/g, ''), knob: [Math.round(parseFloat(knob.width)), Math.round(parseFloat(knob.height)), Math.round(parseFloat(knob.left))],
    at: [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)], rowTop: Math.round(row.getBoundingClientRect().top), rowHeight: Math.round(row.getBoundingClientRect().height),
    seen: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === s, calls: window.__addons.calls.filter((c) => c.name === 'enable').length,
  };
}

export function closeAddons() {
  window.__addons?.root?.close?.();
  delete window.__addons;
}

/**
 * أثر المفتاح في المحرك الأصلي نفسه، لا شكله: إضافة مثبتة فعلًا (installRealSource) تُوقف من واجهة الإضافات كما يوقفها المستخدم،
 * فيرفض Kotlin فتحها، ثم تُشغّل فتُفتح. تُعاد مشغّلة في كل الأحوال.
 */
export async function switchRealSource({ id, pkg }) {
  const { repositories } = await import('/lib/extension-engine.js');
  const api = repositories(), plugin = globalThis.Capacitor.Plugins.ExtensionEngine;
  const open = () => plugin.prepare({ sourceId: id }).then((r) => (r?.ok ? 'opened' : 'not ok'), (e) => String(e?.message ?? e));
  try {
    await api.enable(pkg, false);
    const off = { opened: await open(), listed: (await api.list()).installed.find((x) => x.pkg === pkg)?.enabled };
    await api.enable(pkg, true);
    return { off, on: { opened: await open(), listed: (await api.list()).installed.find((x) => x.pkg === pkg)?.enabled } };
  } finally { await api.enable(pkg, true).catch(() => {}); }
}

/** ما تجده كلمة في «متاحة»: نص كل صف، وهل يُرى زر تثبيته ولا شيء فوقه. */
export async function searchAvailable(word) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), seen = (sel, re) => [...document.querySelectorAll(sel)].find((n) => n.checkVisibility() && (!re || re.test(n.textContent)));
  seen('button, [role="tab"]', /^متاحة/)?.click(); await wait(600);
  if (!seen('[data-y="q"]')) { seen('[data-y="search"]')?.click(); await wait(500); }
  const box = seen('[data-y="q"]'); if (!box) return { rows: null }; box.value = word; box.dispatchEvent(new Event('input', { bubbles: true })); await wait(900);
  return { rows: [...document.querySelectorAll('.y-avail-row')].map((n) => { const b = n.querySelector('button'), r = b?.getBoundingClientRect(), hit = r && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { text: n.textContent.replace(/\s+/g, ' ').trim(), install: Boolean(hit && (b === hit || b.contains(hit))) }; }) };
}
