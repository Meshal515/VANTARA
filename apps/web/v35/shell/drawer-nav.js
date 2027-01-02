// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { promptSourceWorkType } from '../addon-navigation.js';
import { diagnoseManagedAddon } from '../../addons/native-catalog.js';
import { isSourceChallenge, nativeVerificationPlugin } from '../../lib/source-verification.js';
import { renderAddonsHub } from '../addons-hub.js';
import { renderSourceMode } from '../source-mode.js';
import { resolveSourceIdentity, withOfficialIdentity } from '../source-identity.js';
import { getAddonRuntime } from '../../addons/runtime.js';
import { sourceWorkModel } from '../../addons/work-view.js';
import { glyph } from '../icons.js';
import { cleanListing, mangaSourceTier, resetSources } from '../works.js';
import engine from '../../lib/extension-engine.js';
import { repositories as animeRepositories, withPhaseDeadline } from '../../lib/anime-engine.js';
import { adultManga } from '../../lib/adult-filter.js';
import { roomInitial } from '../social-kit.js';
import { legacyUpdatesAllowed } from '../../lib/update-engine.js';
import { playbackHealth } from '../../lib/source-report.js';
import { sectionNavColor } from '../appearance.js';
import { markDigestSeen, readDigest } from '../../lib/digest.js';
import { shownHere } from '../../lib/latest-threads.js';
import { paintUpdateMark, unseenUpdate } from '../../lib/update-mark.js';

export function createDrawerNav(ctx) {
  const { applySection, avatarNode, closeDrawer, confirmSwitchAccount, deps, drawerGroups, el, goBack, mediaUrl, mountImage, navTo, openNativeAddonSource, openProfile, openRoom, openSocial, openWork, selectSection, sheetItem, showPage, sync, syncLocalBottomNav, toast } = ctx;
  // live: addonHubContext, addonHubState, addonHubView, addonNavigation, addonSourcePending, addonViewGeneration, anime, cinema, closeSheet, currentPage, downloadsUI, leaveSheet, mangaSourcesCtrl, me, openSheet, q, railReady, root, sourceSnapshot, sourceVerification, sourceView, state, wideScreen

  // ───────────────────────── الدرج والتنقّل ─────────────────────────

  const unreadNotifications = () => sync.rows('notifications', (r) => r.user_id === ctx.me() && !r.read).length + (unseenUpdate() ? 1 : 0);

  let pendingSection = null;
  /**
   * صف الأقسام يُبنى مرة ويبقى: إعادة بنائه مع كل رسم للشريط كانت تمحوه وتعيده أثناء التبديل
   * والشريط مفتوح فيبدو أنه «يختفي» (بلاغ المالك). الآن تتغير حالته فقط فتنتقل الألوان والأحجام بسلاسة.
   */
  let sectionsEl = null;
  function sectionRow() {
    if (!sectionsEl) {
      sectionsEl = el('div', 'drawer-sections');
      sectionsEl.setAttribute('role', 'radiogroup');
      sectionsEl.setAttribute('aria-label', 'أقسام VANTARA');
      for (const id of ['manga', 'anime', 'cinema']) { // ترتيب المالك: المانجا ثم الأنمي ثم السينما
        const b = el('button', `drawer-section drawer-section--${id}`);
        b.type = 'button';
        b.dataset.arg = id;
        b.dataset.short = id[0].toUpperCase();
        b.title = { manga: 'مانجا', anime: 'أنمي', cinema: 'سينما' }[id];
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-label', b.title);
        b.innerHTML = glyph(id, { size: 20, solid: true });
        b.append(el('b', null, b.title));
        b.onclick = () => {
          if (ctx.root.dataset.section === id) return;
          pendingSection = id;
          for (const o of sectionsEl.children) o.setAttribute('aria-checked', String(o === b));
          selectSection(id);
        };
        sectionsEl.append(b);
      }
    }
    for (const b of sectionsEl.children) {
      const id = b.dataset.arg;
      // التبديل الجاري يبقى مختارًا حتى يكتمل، فلا يرجع التحديد للقسم القديم لحظة
      b.setAttribute('aria-checked', String((pendingSection ?? ctx.root.dataset.section) === id));
      // لون كل خانة = لون قسمها كما اختاره المستخدم في المظهر
      b.style.setProperty('--tone', sectionNavColor(id));
    }
    if (pendingSection === ctx.root.dataset.section) pendingSection = null;
    return sectionsEl;
  }

  // ── «الموجز»: الجديد مما في مفضلتك ومكتبتك منذ آخر فتح (lib/digest.js، محلي بلا خادم) ──
  let digestCount = 0;
  let digestRead = null;
  const digestFavorites = () => {
    const out = new Map();
    for (const r of sync.rows('collections', (x) => x.user_id === ctx.me() && x.kind === 'favorite' && x.member)) out.set(r.series_ref, { ref: r.series_ref, title: r.series_title ?? null, cover: r.cover_url ?? null });
    for (const r of ctx.libraryRows?.() ?? []) if (!out.has(r.series_ref)) out.set(r.series_ref, { ref: r.series_ref, title: r.series_title ?? null, cover: r.cover_url ?? null });
    return [...out.values()];
  };
  async function loadDigest() {
    const store = ctx.latestStore;
    if (!store) return { since: 0, items: [] };
    try { return await readDigest({ store, favorites: digestFavorites(), shown: shownHere }); } catch { return { since: 0, items: [] }; }
  }
  function paintDigestBadge(b) {
    b.querySelector('.badge')?.remove();
    if (digestCount) b.append(el('span', 'badge', digestCount > 99 ? '99+' : String(digestCount)));
  }
  // العدد يُقرأ في الخلفية ويُرسم على الزر وحده، بلا إعادة بناء الشريط
  function refreshDigestCount() {
    if (digestRead) return;
    digestRead = loadDigest().then(({ items }) => {
      digestCount = items.length;
      ctx.q('drawerContent')?.querySelectorAll('.drawer-item[data-key="digest"]').forEach(paintDigestBadge);
    }).finally(() => { setTimeout(() => { digestRead = null; }, 30_000); });
  }
  const unitWord = (item) => {
    const plural = item.count > 1;
    if (item.section === 'manga') return plural ? 'فصول جديدة' : 'فصل جديد';
    return plural ? 'حلقات جديدة' : 'حلقة جديدة';
  };
  const digestLine = (item) => {
    const season = item.season != null && item.section !== 'manga' ? `الموسم ${item.season} · ` : '';
    const range = item.count > 1 && item.from != null && item.to != null && item.from !== item.to ? `${item.from}–${item.to}` : String(item.to ?? '');
    return `${season}${item.count > 1 ? `${item.count} ${unitWord(item)}` : unitWord(item)}${range ? ` · ${range}` : ''}`;
  };
  async function openDigest() {
    const { items } = await loadDigest();
    ctx.openSheet((body) => {
      body.append(el('h2', 'digest-title', 'الموجز'), el('p', 'digest-sub', items.length ? 'الجديد في مفضلتك ومكتبتك منذ آخر مرة' : 'لا جديد في مفضلتك ومكتبتك منذ آخر مرة'));
      if (!items.length) return;
      const list = el('div', 'digest-list');
      for (const item of items) {
        const row = el('button', 'digest-row');
        row.type = 'button';
        const art = el('span', 'digest-cover');
        if (item.cover) { const img = new Image(); img.alt = ''; img.loading = 'lazy'; img.src = item.cover; art.append(img); }
        const text = el('span', 'digest-text');
        text.append(el('strong', null, item.title ?? item.ref), el('small', null, digestLine(item)));
        row.append(art, text);
        row.onclick = () => { ctx.leaveSheet(); void openWork(ctx.workFromRef(item.ref, item.title, item.cover)); };
        list.append(row);
      }
      body.append(list);
    });
    if (ctx.latestStore) await markDigestSeen(ctx.latestStore).catch(() => {});
    digestCount = 0;
    ctx.q('drawerContent')?.querySelectorAll('.drawer-item[data-key="digest"]').forEach(paintDigestBadge);
  }

  function buildDrawer() {
    const scroll = ctx.q('drawerContent');
    const scrollTop = scroll.scrollTop;
    const profile = sync.rows('profiles', (p) => p.user_id === ctx.me())[0];
    const who = ctx.q('drawerMe');
    const name = profile?.display_name || sync.user?.displayName || sync.user?.username || 'حسابي';
    // أسفل الشريط: اسمك وصورتك، وتحته «الملف الشخصي» (قرار المالك: أوضح وأرتب من كلمة «حسابي»)
    const texts = el('div');
    texts.append(el('strong', null, name), el('small', null, 'الملف الشخصي'));
    who.replaceChildren(avatarNode({ avatarKey: profile?.avatar_key ?? sync.user?.avatarKey, displayName: name }, 40), texts);
    who.setAttribute('aria-label', `ملفّك: ${name}`);
    ctx.q('drawerVersion').textContent = deps.version ? `VANTARA ${deps.version}` : 'VANTARA';

    const unread = unreadNotifications();
    const here = ctx.currentPage() === 'insightsPerson' ? 'insights' : ctx.currentPage();
    // في الوضع المحلي المستقل نُخفي قسم «الاجتماع» بالكامل ونضع زر «حسابي» بصورتك الحية (يدعم GIF)
    const groups = sync.localMode
      ? drawerGroups.filter(([label]) => label !== 'الاجتماع')
      : drawerGroups;
    syncLocalBottomNav(profile, name);
    // الأقسام الثلاثة في رأس القائمة: التبديل من حيث تتنقّل، لا من الشعار وحده
    const sections = sectionRow();
    const laterLabel = (ctx.root.dataset.section ?? 'manga') === 'manga' ? 'أقرأ لاحقًا' : 'شاهد لاحقًا';
    const renderedGroups = groups.map(([label, items]) => {
        const g = el('div', 'drawer-group');
        if (label) g.append(el('div', 'drawer-label', label));
        for (const [text, key, ic] of items) {
          const b = el('button', 'drawer-item');
          b.type = 'button';
          if (key === 'majlisFeed') {
            // المجلس باسمه وصورته كما سمّيتموه، كخوادم ديسكورد، لا «المجلس» ونبضًا ثابتين
            const meta = sync.rows('majlis_meta', (m) => m.id === 'main')[0];
            const roomName = meta?.name || text;
            const pic = el('span', 'drawer-room-pic');
            if (meta?.avatar_key) {
              const img = new Image();
              img.alt = '';
              img.src = mediaUrl(meta.avatar_key);
              pic.append(img);
            } else pic.textContent = roomInitial(roomName);
            b.append(pic, el('span', null, roomName));
          } else {
            b.innerHTML = glyph(key === 'downloads' ? 'download' : ic, { solid: true });
            b.append(el('span', null, key === 'later' ? laterLabel : text));
          }
          b.title = b.textContent;
          if (key === 'notifications' && unread) b.append(el('span', 'badge', unread > 99 ? '99+' : String(unread)));
          b.dataset.key = key;
          if (key === 'digest') paintDigestBadge(b);
          if (key === 'settings') paintUpdateMark(b);
          if (key === here) {
            b.classList.add('active');
            b.setAttribute('aria-current', 'page');
          }
          b.onclick = () => drawerNavigate(key);
          g.append(b);
        }
        return g;
      });
    const footer = renderedGroups.pop();
    if (footer) {
      // Account switch remains an independent, accessible footer action.
      footer.lastElementChild?.remove();
      ctx.q('drawerFooter').replaceChildren(footer);
    }
    // صف الأقسام يبقى في مكانه؛ ما بعده وحده يُستبدل
    if (scroll.firstElementChild !== sections) scroll.replaceChildren(sections, ...renderedGroups);
    else {
      while (sections.nextSibling) sections.nextSibling.remove();
      scroll.append(...renderedGroups);
    }
    scroll.scrollTop = scrollTop;
    refreshDigestCount();
  }

  // ‹2› stateful statements in between stay in shell.js
  // الشاشة العريضة (كمبيوتر، آيباد بالعرض): القائمة نفسها شريط ثابت بجانب
  // المحتوى بدل الشريط السفلي، فتُرسم مع كل تنقّل ليبقى «أنت هنا» صحيحًا
  function paintRail() {
    if (ctx.railReady && (ctx.wideScreen?.matches || ctx.q('drawerBackdrop')?.classList.contains('open'))) buildDrawer();
  }

  // مطويّ: أيقونات وشعار فقط. يُحفظ على الجهاز كاختيار شخصي
  const RAIL_KEY = 'vantara.rail.collapsed';

  // ‹3› stateful statements in between stay in shell.js
  function drawerNavigate(key) {
    // فتح صفحة: القائمة تغيب معها (showPage). وورقة، أو الصفحة التي أنت فيها: تُغلق كما فُتحت. والتحميلات والإضافات تفتح بعد لحظة
    const done = drawerGo(key);
    if (typeof done?.then === 'function') void done.finally(() => closeDrawer()).catch(() => {});
    else closeDrawer();
  }
  function drawerGo(key) {
    if (['home', 'library', 'discover', 'settings', 'majlis'].includes(key)) return navTo(key, { root: true });
    if (key === 'favorites' || key === 'later' || key === 'history') {
      ctx.state.libraryFilter = key === 'favorites' ? 'favorite' : key;
      return navTo('library', { root: true });
    }
    if (key === 'downloads') return ctx.downloadsUI.open();
    if (key === 'insights') return showPage('insights');
    if (key === 'digest') return void openDigest();
    if (key === 'addons') return openAddons();
    if (key === 'switchAccount') return confirmSwitchAccount();
    if (key === 'notifications') return openSocial('notifications');
    if (key === 'majlisFeed') return openRoom();
    if (key === 'profile') return openProfile(ctx.me());
    // التوصيات والنشاط صارا في المجلس نفسه: لا شاشة قديمة موازية
    if (key === 'recommendations') return openSocial('recs');
    if (key === 'friends') return openSocial('friends');
    if (key === 'activity') return openSocial('friends');
  }

  // ‹4› stateful statements in between stay in shell.js
  function closeAddonSource() {
    ctx.addonNavigation.cancel();
    if(ctx.addonHubView?.snapshot)ctx.addonHubState={context:ctx.addonHubContext,value:ctx.addonHubView.snapshot()};
    ctx.addonHubView?.close?.(); ctx.addonHubView=null;
    ctx.sourceView?.close?.(); ctx.sourceView=null;
    ctx.sourceSnapshot?.release(); ctx.sourceSnapshot=null;
  }

  /** تعذّر فتح شاشة إضافات: حالة الخطأ التي تعرفها بقية الشاشات (‎.empty--error)، وزرها يعيد المحاولة. */
  function addonProblem(title, text, retry) {
    const box = el('div', 'empty empty--error'), inner = el('div');
    inner.innerHTML = `<div class="empty-art">${glyph('offline')}</div>`;
    const button = el('button', 'btn btn-primary', 'أعد المحاولة');
    button.type = 'button';
    button.onclick = () => { void retry(); };
    inner.append(el('h3', null, title), el('p', null, text), button);
    box.append(inner);
    ctx.q('utilityBody').replaceChildren(box);
  }

  function addonSourceError(error, retry) {
    addonProblem('تعذّر فتح المصدر', error?.code?.endsWith('TIMEOUT') ? 'انتهت المهلة قبل أن يستجيب.' : error?.message ?? 'لم يستجب المصدر الآن.', retry);
  }

  async function openAddons() {
    closeAddonSource();
    ctx.addonSourcePending=false;
    ctx.addonHubContext=`${sync.user?.userId??"local"}|${ctx.root.dataset.section??"all"}`;
    const run=++ctx.addonViewGeneration;
    const profile=sync.user?.userId??'local';
    ctx.q('utilityTitle').textContent = 'الإضافات';
    showPage('utility');
    // هيكل الشاشة بمقاسها وعنوانها حتى يصل المدير، لا سطر يُستبدل
    const waiting = el('div', 'addons-waiting');
    waiting.setAttribute('role', 'status'); waiting.setAttribute('aria-label', 'يقرأ الإضافات');
    waiting.append(...Array.from({ length: 4 }, () => el('i')));
    ctx.q('utilityBody').replaceChildren(waiting);
    let addonLoadPhase = 'runtime';
    try {
      const addons = await getAddonRuntime();
      addonLoadPhase = 'ready'; await addons.ready;
      addonLoadPhase = 'profile'; await addons.registry.setProfile(profile);
      if(run!==ctx.addonViewGeneration || ctx.currentPage()!=='utility')return;
      // معاينة كل مصدر: آخر أعماله من لقطة «آخر التحديثات» المشتركة (بلا طلب جديد على المصدر)
      const shots = legacyUpdatesAllowed('manga') ? sync.latestSnapshots().then((d) => new Map((d?.sources ?? []).map((r) => [r.sourceId, r.value]))).catch(() => new Map()) : Promise.resolve(new Map());
      const latestOf = async (addon) => {
        if (!addon.bundled || !addon.sourceId) return [];
        // معاينة مصدر مانجا: المختلط لا تُعرض أعماله أبدًا، ولا عمل للكبار من أي مصدر (قرار المالك، 22 نوفمبر)
        const manga = addon.contentTypes?.includes('manga');
        if (manga && !['arabic', 'foreign'].includes(await mangaSourceTier(addon.sourceId))) return [];
        // لقطة مشتركة أولًا؛ مصدر بلا لقطة (إضافة ثبّتها المستخدم للتو) يُسأل مباشرة
        const value = (await shots).get(addon.sourceId) ?? await addons.sourceLatest?.(addon.sourceId).catch(() => null);
        const list = value?.mangas ?? value?.items ?? (Array.isArray(value) ? value : []);
        const out = [];
        for (const item of list) {
          if (out.length >= 5) break;
          if (manga && adultManga(item)) continue;
          try { out.push({ work: sourceWorkModel(item, { addon, episodes: [] }) }); } catch { /* عمل بلا نوع مؤكد */ }
        }
        return out;
      };
      // UX06: كل انتظار قبل الرسم يعقبه فحص الجيل والصفحة والحساب، فلا تحل واجهة متأخرة مكان وجهة أحدث
      addonLoadPhase = 'repositories';
      const cloudstreamRepos = await addons.cloudstreamRepositories?.();
      if(run!==ctx.addonViewGeneration || ctx.currentPage()!=='utility' || (sync.user?.userId??'local')!==profile)return;
      addonLoadPhase = 'render';
      ctx.addonHubView = renderAddonsHub({ profile, initialState: ctx.addonHubState?.context===ctx.addonHubContext ? ctx.addonHubState.value : {}, registry: addons.registry, verification: ctx.sourceVerification, repositories: engine.repositories?.() ?? null, /* صفر مصادر مدمجة (قرار المالك 27 نوفمبر): لا «مصادر جاهزة» في أي منصة؛ التثبيت من المستودع في أندرويد وويندوز، والمتصفح للتتبع فقط */ readySources: null, animeRepositories: animeRepositories(), cloudstreamRepositories: cloudstreamRepos, sites: engine.sites?.() ?? null, onSourcesChanged: async ({preserveAddonsView=false}={}) => { if((sync.user?.userId??'local')!==profile)return; /* SRC2: المصدر المثبت يدخل البحث وصفحة العمل ولو غادرت صفحة الإضافات قبل الإشعار؛ إعادة فتحها فقط إن بقيت فيها */ resetSources(); await withPhaseDeadline(Promise.resolve().then(()=>addons.reloadSources?.()),15_000,'ADDON_RELOAD_TIMEOUT').catch(()=>{}); void ctx.mangaSourcesCtrl?.syncSources?.(); if(run!==ctx.addonViewGeneration || ctx.currentPage()!=='utility')return; if(run===ctx.addonViewGeneration && ctx.currentPage()==='utility' && (sync.user?.userId??'local')===profile && !preserveAddonsView)void openAddons(); }, filter: ['manga', 'anime', 'cinema'].includes(ctx.root.dataset.section) ? ctx.root.dataset.section : 'all', pulse: addons.pulse, latestOf, mountCover: (box, work) => mountImage(box, work), onProbe: (addon, options) => addons.diagnose(addon.key, options), onOpenSource: openAddonSource, onOpenNativeSource: openNativeAddonSource, onBack: goBack, onCheck: (addon, options) => diagnoseManagedAddon(addon, {runtime:addons,...options}), playbackHealth: (section) => sync.translation('/v1/diag/sources?days=7').then((r) => (r.status === 200 ? playbackHealth(r.body?.rows ?? [], { section }) : null)) });
      ctx.q('utilityBody').replaceChildren(ctx.addonHubView);
    } catch (error) {
      if(run!==ctx.addonViewGeneration || ctx.currentPage()!=='utility')return;
      // لا تطبع رسالة الاستثناء أو روابط الإضافات (قد تحوي أسرارًا).
      console.warn('[VANTARA addons] load failed', addonLoadPhase, ['TypeError', 'ReferenceError', 'SyntaxError', 'AbortError', 'TimeoutError', 'Error'].includes(error?.name) ? error.name : 'UnknownError');
      // UX10: الفشل له زر إعادة محاولة، لا نص وحده
      addonProblem('تعذّرت قراءة الإضافات', 'مكتبتك وتقدّمك محفوظان.', openAddons);
    }
  }

  // ‹5› stateful statements in between stay in shell.js
  async function openAddonSource(addon, sourceState = {}, {adapter: nativeAdapter,lookup: continuedLookup,generation} = {}) {
    if(!continuedLookup)closeAddonSource();
    const run=continuedLookup?generation:++ctx.addonViewGeneration;
    const lookup=continuedLookup??ctx.addonNavigation.begin();
    const profile=sync.user?.userId??'local';
    const active=()=>run===ctx.addonViewGeneration && ctx.currentPage()==='utility' && (sync.user?.userId??'local')===profile;
    ctx.addonSourcePending=true;
    // شريط الصفحة: VANTARA وحدها (طلب المالك)، واسم المصدر في رأس الصفحة وحده (لا تكرار)
    ctx.q('utilityTitle').textContent='VANTARA';
    showPage('utility');
    ctx.q('utilityBody').replaceChildren(el('p','work-meta','جارٍ فتح المصدر…'));
    try{
    const addons=await lookup.wait(()=>getAddonRuntime(),'ADDON_RUNTIME_TIMEOUT');
    await lookup.wait(()=>addons.ready,'ADDON_READY_TIMEOUT');
    if(!active())return;
    await lookup.wait(()=>addons.registry.setProfile(profile),'ADDON_PROFILE_TIMEOUT');
    if(!active())return;
    ctx.sourceSnapshot=addons.registry.snapshot();
    ctx.addonSourcePending=false;
    // مصدر مانجا مختلط (أو محظور): لا يُتصفح مباشرة. وظيفته إثراء الأعمال الموجودة من المصادر الآمنة فقط (قرار المالك، 22 نوفمبر)
    if(addon.sourceId && addon.contentTypes?.includes('manga') && !addon.contentTypes.some(t=>t!=='manga')){
      const tier=await mangaSourceTier(addon.sourceId);
      if(!active())return;
      if(tier!=='arabic'&&tier!=='foreign'){
        ctx.q('utilityBody').replaceChildren(el('p','work-meta',tier==='blocked'?'هذا المصدر غير متاح في VANTARA.':'هذا مصدر مختلط: لا يُتصفّح مباشرة. يُستعمل لإكمال فصول الأعمال الموجودة من المصادر الآمنة، وتظهر فصوله داخل بطاقة العمل.'));
        return;
      }
    }
    const adapter = nativeAdapter ?? addons.adapter(addon.key);
    const verify = nativeAdapter && addon.sourceId || nativeVerificationPlugin() ? (error, retry) => ctx.sourceVerification.beginSource({
      host: error?.data?.verificationHost ?? error?.verificationHost
        ?? /^Cloudflare wants a human check for ([^;]+);/.exec(error?.message ?? '')?.[1],
      domains: [addon.homepage, addon.domain, ...(addon.domains ?? [])].filter(Boolean),
      sourceId: addon.sourceId, sourceName: addon.name, retry, isActive: active,
    }) : null;
    const openSelectedWork = async function openSelectedWork(item, replay = false) {
      if(!active())return;
      const workLookup=ctx.addonNavigation.begin();
      try {
        const sourceId = addon.sourceId ?? `addon|${addon.key}`;
        const source = addons.sources.source(sourceId);
        if (!source || (item.type && !addon.contentTypes.includes(item.type))) throw new Error('يمكن تصفح هذا النوع من المحتوى، لكن فتحه غير مدعوم في هذا الإصدار.');
        let copy = { ...item, url: item.url ?? item.id, type: item.type };
        if(sourceId.startsWith('addon|cs3|') && !copy._nativeDetailsLoaded && nativeAdapter?.series){
          const details=await workLookup.wait(signal=>nativeAdapter.series(copy,{signal}),'SOURCE_DETAILS_TIMEOUT');if(!active())return;
          copy={...copy,...details.work,_nativeDetailsLoaded:true};
        }
        if (promptSourceWorkType(copy, addon, { el, openSheet: ctx.openSheet, closeSheet: ctx.closeSheet, sheetItem, active: () => active() && !workLookup.signal.aborted, onChoose: openSelectedWork })) return;
        if(sourceId.startsWith('addon|cs3|') && copy.hasSeasons && copy.requestedSeason==null){
          if(!nativeAdapter?.seasons)throw new Error('اختيار مواسم هذا المصدر غير متاح في نسخة التطبيق الحالية.');
          const seasons=await workLookup.wait(signal=>nativeAdapter.seasons(copy,{signal}),'SOURCE_SEASONS_TIMEOUT');if(!active())return;
          if(!seasons.length)throw new Error('لم يُرجع المصدر مواسم قابلة للفتح.');
          ctx.openSheet(body=>{
            body.append(el('h3',null,'اختر الموسم'));
            for(const season of seasons)body.append(sheetItem('layers',season.title,()=>{
              ctx.closeSheet();if(active())void openSelectedWork({...copy,...season,_nativeDetailsLoaded:true});
            }));
          });return;
        }
        const episodes = addon.contentTypes.includes('manga') ? [] : await workLookup.wait(signal=>source.episodes(copy,{signal}),'SOURCE_EPISODES_TIMEOUT');
        if(!active())return;
        // بطاقة العمل الأصلية (هوية AniList/IMDb المحسومة غالبًا من رسم الشبكة) وسيرفرات هذا المصدر وحده
        const identity = addon.contentTypes.includes('manga') && !addon.contentTypes.some(t => t !== 'manga') ? null
          : await Promise.race([resolveSourceIdentity(copy, addon), new Promise(r => setTimeout(() => r(null), 1500))]);
        if(!active())return;
        const work = withOfficialIdentity(sourceWorkModel(sourceId.startsWith('addon|cs3|')?copy:item, { addon, episodes }), identity);
        // كل عمل يُفتح ببطاقة نوعه هو، لا بنوع الإضافة: مصدر متنوع قد يحمل مانجا داخل واجهة أنمي
        const itemType = String(item.type ?? '').toLowerCase();
        if (work._work || itemType === 'manga') { applySection('manga'); buildDrawer(); await workLookup.wait(()=>openWork(work),'SOURCE_WORK_TIMEOUT'); }
        else if (itemType === 'anime' || (!['movie', 'series', 'tv'].includes(itemType) && addon.contentTypes.includes('anime'))) { applySection('anime'); buildDrawer(); await workLookup.wait(()=>ctx.anime.openAnime(work),'SOURCE_WORK_TIMEOUT'); }
        else { applySection('cinema'); buildDrawer(); await workLookup.wait(()=>ctx.cinema.openWork(work),'SOURCE_WORK_TIMEOUT'); }
      } catch (error) {
        if(!active() || error?.name==='AbortError')return;
        if (replay) throw error;
        if (verify && isSourceChallenge(error)) {
          ctx.openSheet(body => {
            const message = el('p', 'work-meta', 'الموقع يطلب تحققًا قبل فتح العمل.');
            const check = sheetItem('shield', 'تحقق الآن', async () => {
              check.disabled = true;
              const result = await verify(error, async () => {
                if (!active()) return { ok: false, cancelled: true };
                return openSelectedWork(item, true);
              });
              if (check.isConnected && result.ok) ctx.closeSheet();
              else if (active() && check.isConnected) {
                check.disabled = false;
                message.textContent = result.error ?? message.textContent;
              }
            });
            body.append(message, check);
          });
          return;
        }
        toast(error.message);
        ctx.openSheet(body=>{body.append(el('p','work-meta',error.message??'تعذّر فتح العمل'),sheetItem('refresh','أعد المحاولة',()=>{ctx.closeSheet();void openSelectedWork(item);}));});
      } finally { workLookup.finish(); }
    };
    // صفحة المصدر واحدة (source-mode.js): بحث وأعمال المصدر، والرجوع إلى الإضافات من شريط الصفحة
    ctx.sourceView?.close?.();
    ctx.sourceView = renderSourceMode({ addon, adapter, clean: addon.sourceId ? (items, late) => cleanListing(addon.sourceId, items, late) : null, pulse: addons.pulse, state: sourceState ?? {}, onBack: openAddons, onOpenWork: (item) => openSelectedWork(item), onVerify: verify, trackRequests: Boolean(nativeAdapter) });
    ctx.q('utilityBody').replaceChildren(ctx.sourceView);
    }catch(error){if(active() && error?.name!=='AbortError')addonSourceError(error,()=>openAddonSource(addon,sourceState,{adapter:nativeAdapter}));}
    finally{lookup.finish();}
  }

  return { RAIL_KEY, addonSourceError, buildDrawer, closeAddonSource, drawerNavigate, openAddonSource, openAddons, paintRail, unreadNotifications };
}
