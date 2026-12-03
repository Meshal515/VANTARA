// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { promptSourceWorkType } from '../addon-navigation.js';
import { createNativeCatalog, diagnoseManagedAddon } from '../../addons/native-catalog.js';
import { isSourceChallenge } from '../../lib/source-verification.js';
import { renderAddonsHub } from '../addons-hub.js';
import { renderSourceMode } from '../source-mode.js';
import { resolveSourceIdentity, withOfficialIdentity } from '../source-identity.js';
import { getAddonRuntime } from '../../addons/runtime.js';
import { sourceWorkModel } from '../../addons/work-view.js';
import { glyph } from '../icons.js';
import { mangaSourceTier, resetSources } from '../works.js';
import engine from '../../lib/extension-engine.js';
import { SECTIONS } from '../sections.js';
import { repositories as animeRepositories, withPhaseDeadline } from '../../lib/anime-engine.js';
import { adultManga } from '../../lib/adult-filter.js';
import { roomInitial } from '../social-kit.js';
import { legacyUpdatesAllowed } from '../../lib/update-engine.js';
import { playbackHealth } from '../../lib/source-report.js';
import { ACCENTS, accentOf } from '../appearance.js';

export function createDrawerNav(ctx) {
  const { applySection, avatarNode, closeDrawer, confirmSwitchAccount, deps, drawerGroups, el, goBack, mediaUrl, mountImage, navTo, openProfile, openRoom, openSocial, openWork, selectSection, sheetItem, showPage, sync, toast } = ctx;
  // live: addonHubContext, addonHubState, addonHubView, addonNavigation, addonSourcePending, addonViewGeneration, anime, cinema, closeSheet, currentPage, downloadsUI, me, openSheet, q, railReady, root, sourceSnapshot, sourceVerification, sourceView, state, wideScreen

  // ───────────────────────── الدرج والتنقّل ─────────────────────────

  const unreadNotifications = () => sync.rows('notifications', (r) => r.user_id === ctx.me() && !r.read).length;

  function buildDrawer() {
    const profile = sync.rows('profiles', (p) => p.user_id === ctx.me())[0];
    const who = ctx.q('drawerMe');
    const name = profile?.display_name || sync.user?.displayName || sync.user?.username || 'حسابي';
    const texts = el('div');
    texts.append(el('strong', null, name), el('small', null, 'ملفّك الشخصي'));
    who.replaceChildren(avatarNode({ avatarKey: profile?.avatar_key, displayName: name }), texts);
    who.insertAdjacentHTML('beforeend', glyph('chevron'));
    who.setAttribute('aria-label', `ملفّك: ${name}`);
    ctx.q('drawerVersion').textContent = deps.version ? `VANTARA ${deps.version}` : 'VANTARA';

    const unread = unreadNotifications();
    const here = ctx.currentPage();
    // «رفيق» أُخفي من القائمة نهائيًا بقرار المالك (15 نوفمبر)، ومكانه «التحميلات»
    const groups = drawerGroups;
    // الأقسام الثلاثة في رأس القائمة: التبديل من حيث تتنقّل، لا من الشعار وحده
    const sections = el('div', 'drawer-sections');
    sections.setAttribute('role', 'radiogroup');
    sections.setAttribute('aria-label', 'أقسام VANTARA');
    for (const id of ['manga', 'anime', 'cinema']) {
      const b = el('button', `drawer-section drawer-section--${id}`);
      b.type = 'button';
      b.dataset.arg = id;
      b.dataset.short = id[0].toUpperCase();
      b.title = { manga: 'مانجا', anime: 'أنمي', cinema: 'سينما' }[id];
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(ctx.root.dataset.section === id));
      // لون كل خانة = لون قسمها كما اختاره المستخدم في المظهر (أنمي أحمر؟ خانته حمراء)
      b.style.setProperty('--tone', accentOf(id) ?? ACCENTS.find((c) => c.id === id)?.hex ?? '#8f5cff');
      const word = el('b', null, SECTIONS[id]?.word ?? id.toUpperCase());
      word.dir = 'ltr';
      b.append(word);
      b.onclick = () => {
        closeDrawer();
        selectSection(b.dataset.arg);
      };
      sections.append(b);
    }
    const laterLabel = (ctx.root.dataset.section ?? 'manga') === 'manga' ? 'أقرأ لاحقًا' : 'شاهد لاحقًا';
    ctx.q('drawerContent').replaceChildren(
      sections,
      ...groups.map(([label, items]) => {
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
            b.innerHTML = glyph(ic);
            b.append(el('span', null, key === 'later' ? laterLabel : text));
          }
          b.title = b.textContent;
          if (key === 'notifications' && unread) b.append(el('span', 'badge', unread > 99 ? '99+' : String(unread)));
          if (key === here) {
            b.classList.add('active');
            b.setAttribute('aria-current', 'page');
          }
          b.onclick = () => drawerNavigate(key);
          g.append(b);
        }
        return g;
      }),
    );
  }

  // ‹2› stateful statements in between stay in shell.js
  // الشاشة العريضة (كمبيوتر، آيباد بالعرض): القائمة نفسها شريط ثابت بجانب
  // المحتوى بدل الشريط السفلي، فتُرسم مع كل تنقّل ليبقى «أنت هنا» صحيحًا
  function paintRail() {
    if (ctx.railReady && ctx.wideScreen?.matches) buildDrawer();
  }

  // مطويّ: أيقونات وشعار فقط. يُحفظ على الجهاز كاختيار شخصي
  const RAIL_KEY = 'vantara.rail.collapsed';

  // ‹3› stateful statements in between stay in shell.js
  function drawerNavigate(key) {
    closeDrawer();
    if (['home', 'library', 'discover', 'settings', 'majlis'].includes(key)) return navTo(key);
    if (key === 'favorites' || key === 'later' || key === 'history') {
      ctx.state.libraryFilter = key === 'favorites' ? 'favorite' : key;
      return navTo('library');
    }
    if (key === 'downloads') return void ctx.downloadsUI.open();
    if (key === 'insights') return showPage('insights');
    if (key === 'addons') return void openAddons();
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

  function addonSourceError(error, retry) {
    const message = error?.code?.endsWith('TIMEOUT') ? 'انتهت مهلة فتح المصدر. أعد المحاولة.' : error?.message ?? 'تعذّر فتح المصدر';
    const button = el('button', 'addon-button', 'أعد المحاولة');
    button.onclick = () => { void retry(); };
    ctx.q('utilityBody').replaceChildren(el('p', 'work-meta', message), button);
  }

  async function openAddons() {
    closeAddonSource();
    ctx.addonSourcePending=false;
    ctx.addonHubContext=`${sync.user?.userId??"local"}|${ctx.root.dataset.section??"all"}`;
    const run=++ctx.addonViewGeneration;
    const profile=sync.user?.userId??'local';
    ctx.q('utilityTitle').textContent = 'الإضافات';
    showPage('utility');
    ctx.q('utilityBody').replaceChildren(el('p', 'work-meta', 'جارٍ قراءة الإضافات…'));
    try {
      const addons = await getAddonRuntime(); await addons.ready; await addons.registry.setProfile(profile);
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
      const cloudstreamRepos = await addons.cloudstreamRepositories?.();
      if(run!==ctx.addonViewGeneration || ctx.currentPage()!=='utility' || (sync.user?.userId??'local')!==profile)return;
      ctx.addonHubView = renderAddonsHub({ profile, initialState: ctx.addonHubState?.context===ctx.addonHubContext ? ctx.addonHubState.value : {}, registry: addons.registry, verification: ctx.sourceVerification, repositories: engine.repositories?.() ?? null, /* صفر مصادر مدمجة (قرار المالك 27 نوفمبر): لا «مصادر جاهزة» في أي منصة؛ التثبيت من المستودع في أندرويد وويندوز، والمتصفح للتتبع فقط */ readySources: null, animeRepositories: animeRepositories(), cloudstreamRepositories: cloudstreamRepos, sites: engine.sites?.() ?? null, onSourcesChanged: async ({preserveAddonsView=false}={}) => { if((sync.user?.userId??'local')!==profile)return; /* SRC2: المصدر المثبت يدخل البحث وصفحة العمل ولو غادرت صفحة الإضافات قبل الإشعار؛ إعادة فتحها فقط إن بقيت فيها */ resetSources(); await withPhaseDeadline(Promise.resolve().then(()=>addons.reloadSources?.()),15_000,'ADDON_RELOAD_TIMEOUT').catch(()=>{}); if(run!==ctx.addonViewGeneration || ctx.currentPage()!=='utility')return; if(run===ctx.addonViewGeneration && ctx.currentPage()==='utility' && (sync.user?.userId??'local')===profile && !preserveAddonsView)void openAddons(); }, filter: ['manga', 'anime', 'cinema'].includes(ctx.root.dataset.section) ? ctx.root.dataset.section : 'all', pulse: addons.pulse, latestOf, mountCover: (box, work) => mountImage(box, work), onProbe: (addon, options) => addons.diagnose(addon.key, options), onOpenSource: openAddonSource, onOpenNativeSource: openNativeAddonSource, onBack: goBack, onCheck: (addon, options) => diagnoseManagedAddon(addon, {runtime:addons,...options}), playbackHealth: (section) => sync.translation('/v1/diag/sources?days=7').then((r) => (r.status === 200 ? playbackHealth(r.body?.rows ?? [], { section }) : null)) });
      ctx.q('utilityBody').replaceChildren(ctx.addonHubView);
    } catch {
      if(run!==ctx.addonViewGeneration || ctx.currentPage()!=='utility')return;
      // UX10: الفشل له زر إعادة محاولة، لا نص وحده
      const box=el('div','addons-load-failed');
      const retry=el('button','v7-simple-btn','إعادة المحاولة');
      retry.type='button';
      retry.onclick=()=>{ void openAddons(); };
      box.append(el('p', 'work-meta', 'تعذّر قراءة الإضافات. مكتبتك وتقدّمك محفوظان.'), retry);
      ctx.q('utilityBody').replaceChildren(box);
    }
  }

  async function openNativeAddonSource(record, sourceId) {
    closeAddonSource();
    const generation=++ctx.addonViewGeneration, lookup=ctx.addonNavigation.begin();
    const profile=sync.user?.userId??'local';
    const active=()=>generation===ctx.addonViewGeneration && ctx.currentPage()==='utility' && (sync.user?.userId??'local')===profile;
    ctx.addonSourcePending=true;showPage('utility');
    ctx.q('utilityTitle').textContent=record.name??'المصدر';
    ctx.q('utilityBody').replaceChildren(el('p','work-meta','جارٍ فتح المصدر…'));
    try{
      const result=await lookup.wait(signal=>createNativeCatalog(record,{sourceId,signal}),'SOURCE_DISCOVERY_TIMEOUT');
      if(!active())return;
      if(result.status==='select-source'){
        const list=el('div','addon-source-choices');
        for(const source of result.sources){const b=el('button','addon-button',source.name);b.disabled=source.enabled===false;b.onclick=()=>{void openNativeAddonSource(record,source.sourceId);};list.append(b);}
        ctx.q('utilityBody').replaceChildren(list);return;
      }
      if(result.status!=='ready')throw new Error(result.reason??'محرك المصدر غير متاح على هذه المنصة');
      const addons=await lookup.wait(()=>getAddonRuntime(),'ADDON_RUNTIME_TIMEOUT');
      await lookup.wait(()=>addons.ready,'ADDON_READY_TIMEOUT');
      if(!active())return;
      await lookup.wait(()=>addons.registry.setProfile(profile),'ADDON_PROFILE_TIMEOUT');
      await lookup.wait(signal=>addons.reloadSources?.({signal}),'ADDON_RELOAD_TIMEOUT');
      if(!active())return;
      const canonical=addons.registry.list().find(addon=>addon.sourceId===result.sourceId);
      if(!canonical)throw new Error('المصدر مثبت، لكن المحرك لم يربطه بكتالوج صالح بعد. أعد فتح الإضافات.');
      await openAddonSource({...canonical,name:result.addon.name,homepage:result.addon.homepage??canonical.homepage,iconUrl:result.addon.iconUrl??canonical.iconUrl},undefined,{adapter:result.adapter,lookup,generation});
    }catch(error){if(active() && error?.name!=='AbortError')addonSourceError(error,()=>openNativeAddonSource(record,sourceId));}
    finally{lookup.finish();}
  }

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
    const verify = nativeAdapter && addon.sourceId ? (error, retry) => ctx.sourceVerification.beginSource({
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
    ctx.sourceView = renderSourceMode({ addon, adapter, pulse: addons.pulse, state: sourceState ?? {}, onBack: openAddons, onOpenWork: (item) => openSelectedWork(item), onVerify: verify, trackRequests: Boolean(nativeAdapter) });
    ctx.q('utilityBody').replaceChildren(ctx.sourceView);
    }catch(error){if(active() && error?.name!=='AbortError')addonSourceError(error,()=>openAddonSource(addon,sourceState,{adapter:nativeAdapter}));}
    finally{lookup.finish();}
  }

  return { RAIL_KEY, buildDrawer, closeAddonSource, drawerNavigate, openAddons, paintRail, unreadNotifications };
}
