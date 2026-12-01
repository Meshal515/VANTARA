/**
 * «آخر التحديثات» الموحّد — مطابق 100% لتصميم VANTARA الأصلي (رئيسية المانجا + أرقام الأنمي المفرّغة + أشرطة المصادر النظيفة).
 *
 * 1. قسم «الكل»: مطابق حرفيًا لـ «آخر التحديثات» في رئيسية المانجا (`manga.css: .card-strip--grid .work-card`):
 *    4 أعمال فقط (العمل مرة واحدة فقط بأحدث فصل مجاني متاح، مرتبة زمنيًا) + زر «الكل ‹» لفتح القائمة الكاملة.
 * 2. أقسام المصادر (بلا حاوية خارجية ولا خلفية ولا حدود ولا شارات ولا تبديل أفقي/عمودي):
 *    - ترتيب المستخدم الفعلي 100% (`pinned` أولًا ← `installed` ثانيًا ← غير المثبّتة/المعطّلة أخيرًا).
 *    - رقم المصدر مفرّغًا بنفس أسلوب «الأفضل هذا الموسم» (`-webkit-text-stroke`) + شعار المصدر + اسمه + زر «الكل ‹».
 *    - صف أفقي ثابت بـ **4 أغلفة** نقية لكل مصدر (الـ 4 حد بصري فقط؛ كامل نتائج Latest محفوظة وموحّدة في SQLite).
 *    - أول 10 مصادر ثم زر «عرض جميع المصادر (N)».
 *    - المصدر الذي يحتاج تحقق Cloudflare يعرض «يتطلب التحقق» وزر «تحقق الآن» في منتصف قسمه فقط،
 *      وبعد نجاح التحقق يتحدث وحده (`refreshSource`) دون إعادة بناء الصفحة أو تحريك بقية المصادر.
 */
import { agoAr, latestGroups, mountTimeline, unitLabel } from './updates-view.js';
import { ARABIC, isLatestSafeSource, sourceTier } from '../lib/source-policy.js';

/**
 * ترتيب المصادر مطابق 100% لمدير الإضافات الفعلي (`vantara.addons.hub.v1:<profile>`) مع سياسة SAFE فقط:
 * - يستبعد MIXED وBLOCKED/NSFW نهائيًا (للإثراء فقط / محجوب).
 * - المثبّتة بدبوس (`pinned`) أولًا بترتيب المستخدم الدقيق.
 * - العربي SAFE أولًا، ثم الإنجليزي SAFE ثانيًا (وبداخل كل فئة: ترتيب مدير الإضافات المحفوظ، ثم الترتيب الأبجدي نفسه في مدير الإضافات).
 */
export function orderUserSources(sources, { profile = 'local', provider = 'mihon', storage = globalThis.localStorage, filterSafe = true } = {}) {
  const raw = Array.isArray(sources) ? sources : [];
  const list = filterSafe ? raw.filter((s) => isLatestSafeSource(s)) : raw;
  let pref = {};
  try {
    pref = JSON.parse(storage?.getItem(`vantara.addons.hub.v1:${profile}`) || 'null') || {};
  } catch { pref = {}; }
  const pins = new Set(pref?.pins?.[provider] ?? []);
  const savedOrder = pref?.order?.[provider] ?? [];
  const orderMap = new Map(savedOrder.map((id, i) => [String(id), i]));
  const pkgOf = (s) => String(s?.pkg || String(s?.id || '').split('#')[0]);
  const isPinned = (s) => Boolean(s?.pinned || pins.has(s?.id) || pins.has(pkgOf(s)));
  const isInstalled = (s) => s?.installed !== false && !s?.disabled;
  const isArabic = (s) => sourceTier(s) === ARABIC;
  const userIdx = (s) => {
    if (orderMap.has(String(s?.id))) return orderMap.get(String(s?.id));
    if (orderMap.has(pkgOf(s))) return orderMap.get(pkgOf(s));
    return 1e9;
  };
  return list
    .map((s, originalIdx) => ({
      s,
      originalIdx,
      pin: isPinned(s),
      inst: isInstalled(s),
      ar: isArabic(s),
      rank: userIdx(s),
      name: String(s?.name || s?.id || ''),
    }))
    .sort((a, b) =>
      Number(b.pin) - Number(a.pin)
      || Number(b.inst) - Number(a.inst)
      || Number(b.ar) - Number(a.ar)
      || a.rank - b.rank
      || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })
      || a.originalIdx - b.originalIdx,
    )
    .map((x) => ({ ...x.s, pinned: x.pin, installed: x.inst }));
}

function chevronSvg() {
  return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>';
}

function refreshSvg() {
  return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>';
}

export function mountLatestHub(host, {
  section = 'manga',
  el,
  open,
  openSource = null,
  image,
  mountCover = null,
  canonical = null,
  runner = null,
  getSources = async () => [],
  profile = 'local',
  sourceVerification = null,
  timelineOptions = null,
  visible = () => host.isConnected,
} = {}) {
  host.innerHTML = '';
  host.classList.add('up-feed');
  const root = el('div', 'lh-root');
  let showAllSources = false;
  let showingFullTimeline = false;
  let orderedSources = [];
  let lastEventGroups = [];
  const sourceNodes = new Map();
  const sourceFeeds = new Map();
  const unsubs = [];

  // ── 1. قسم «الكل» (مطابق 100% لـ «آخر التحديثات» في رئيسية المانجا: 4 أعمال فقط + زر «الكل ‹») ──
  const allSec = el('section', 'lh-sec');
  const allHead = el('div', 'lh-head');
  const allTitleWrap = el('div', 'lh-head__right');
  allTitleWrap.append(el('h2', 'lh-sec-title', 'آخر التحديثات'));
  const statusEl = el('span', 'lh-status');
  allTitleWrap.append(statusEl);

  const allLeft = el('div', 'lh-head__left');
  const refreshBtn = el('button', 'lh-icon-btn');
  refreshBtn.type = 'button';
  refreshBtn.setAttribute('aria-label', 'تحديث');
  refreshBtn.innerHTML = refreshSvg();
  const viewAllBtn = el('button', 'lh-more-link');
  viewAllBtn.type = 'button';
  viewAllBtn.innerHTML = `<span>الكل</span>${chevronSvg()}`;
  allLeft.append(refreshBtn, viewAllBtn);
  allHead.append(allTitleWrap, allLeft);

  const allList = el('div', 'lh-updates-list');
  allSec.append(allHead, allList);

  // ── 2. أقسام المصادر (نظيفة تمامًا بلا حاوية ولا خلفية ولا حدود، 4 أغلفة أفقية ثابتة) ──
  const sourcesSec = el('section', 'lh-sources');
  const sourcesList = el('div', 'lh-sources__list');
  const showMoreBtn = el('button', 'lh-show-all', '');
  showMoreBtn.type = 'button';
  showMoreBtn.hidden = true;
  sourcesSec.append(sourcesList, showMoreBtn);

  // ── عرض القائمة الكاملة عند ضغط «الكل ‹» ──
  const fullHost = el('div', 'lh-full');
  fullHost.hidden = true;

  root.append(allSec, sourcesSec, fullHost);
  host.append(root);

  const normKey = (t) => String(t ?? '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '').trim();

  function buildTop4(groups) {
    const out = [];
    const seen = new Set();
    for (const g of groups ?? []) {
      const k = normKey(g?.title) || String(g?.work || '');
      if (k && seen.has(k)) continue;
      if (k) seen.add(k);
      out.push(g);
      if (out.length >= 4) return out;
    }
    // أول تثبيت أو قبل اكتشاف فصول جديدة: املأ الباقي حتى 4 أعمال فورًا من نتائج Latest الحية للمصادر
    // (عمل واحد فقط مهما تعددت المصادر، بترتيب المصادر الفعلي)
    for (const src of orderedSources) {
      const feed = sourceFeeds.get(src.id);
      for (const item of feed?.items ?? []) {
        const k = normKey(item?.title);
        if (!k || seen.has(k)) continue;
        seen.add(k);
        out.push({
          work: item.work || `ext:${k}`,
          section,
          title: item.title,
          cover: item.cover ?? null,
          coverSource: src.id,
          sourceName: src.name || src.id,
          at: feed.fetchedAt || Date.now(),
          publishedAt: 0,
          _fromLatestFeed: true,
          sources: [{ s: src.id, u: item.url, t: item.title }],
        });
        if (out.length >= 4) return out;
      }
    }
    return out;
  }

  function renderTop4(groups = lastEventGroups) {
    allList.innerHTML = '';
    const top4 = buildTop4(groups);
    if (!top4.length) {
      allList.append(el('p', 'lh-empty', 'ستظهر أحدث الفصول هنا فور وصول نتائج المصادر.'));
      return;
    }
    const nowTs = Date.now();
    for (const g of top4) {
      const row = el('div', 'work-card lh-row');
      row.setAttribute('role', 'button');
      row.tabIndex = 0;

      const frame = el('div', 'work-card-frame');
      const poster = el('div', 'poster');
      if (mountCover) {
        mountCover(poster, g);
      } else if (g.cover && image) {
        const img = el('img');
        img.loading = 'lazy';
        img.decoding = 'async';
        img.alt = '';
        img.src = image(g.cover, g.coverSource);
        poster.append(img);
      }
      frame.append(poster);

      const title = el('div', 'work-title', g.title);
      const meta = el('div', 'work-meta');
      const mainLabel = g._fromLatestFeed ? (g.sourceName || 'تحديث جديد') : unitLabel(g);
      const whenLabel = g._fromLatestFeed
        ? agoAr(g.at, nowTs)
        : (g.publishedAt > 0 ? agoAr(g.at, nowTs) : `رُصد ${agoAr(g.at, nowTs)}`);
      meta.append(
        el('span', 'work-meta-main', mainLabel),
        el('span', 'work-meta-when', whenLabel),
      );

      row.append(frame, title, meta);
      row.onclick = () => open?.(g);
      row.onkeydown = (e) => { if (e.key === 'Enter') open?.(g); };
      allList.append(row);
    }
  }

  async function refreshTop4() {
    try {
      const groups = await latestGroups(section, 16, canonical);
      if (!visible()) return;
      lastEventGroups = Array.isArray(groups) ? groups : [];
      renderTop4(lastEventGroups);
    } catch {
      if (visible()) renderTop4(lastEventGroups);
    }
  }

  function paintSourceCard(src, rank) {
    let wrap = sourceNodes.get(src.id);
    if (!wrap) {
      wrap = el('section', 'lh-src');
      wrap.dataset.sourceId = src.id;
      sourceNodes.set(src.id, wrap);
    }
    const feed = sourceFeeds.get(src.id);
    const items = (feed?.items ?? []).slice(0, 4);
    const needsVerify = feed?.status === 'verification' || Boolean(sourceVerification?.hasPending?.(src.host));

    wrap.innerHTML = '';

    // رأس المصدر النظيف (بلا حاوية ولا خلفية ولا شارة «مثبّت» ولا تفاصيل/يعمل):
    // رقم مفرّغ بأسلوب «الأفضل هذا الموسم» + شعار المصدر + اسمه + زر «الكل ‹»
    const head = el('div', 'lh-src__head');
    const idBox = el('div', 'lh-src__id');
    idBox.append(el('span', 'lh-src__num', String(rank)));
    if (src.icon) {
      const ico = el('img', 'lh-src__icon');
      ico.loading = 'lazy';
      ico.alt = '';
      ico.src = src.icon;
      idBox.append(ico);
    } else {
      const fallback = el('span', 'lh-src__icon lh-src__icon--txt', (src.name || src.id).slice(0, 2).toUpperCase());
      idBox.append(fallback);
    }
    idBox.append(el('span', 'lh-src__name', src.name || src.id));
    head.append(idBox);

    if (openSource) {
      const allBtn = el('button', 'lh-more-link');
      allBtn.type = 'button';
      allBtn.innerHTML = `<span>الكل</span>${chevronSvg()}`;
      allBtn.onclick = () => openSource(src);
      head.append(allBtn);
    }
    wrap.append(head);

    // حالة تحقق Cloudflare داخل قسم هذا المصدر وحده (في المنتصف، نظيفة تمامًا)
    if (needsVerify) {
      const verify = el('div', 'lh-src__verify');
      verify.append(el('span', 'lh-src__verify-label', 'يتطلب التحقق'));
      const btn = el('button', 'lh-src__verify-btn', 'تحقق الآن');
      btn.type = 'button';
      btn.onclick = async () => {
        if (!src.host || !sourceVerification?.begin) return;
        btn.disabled = true;
        btn.textContent = 'جاري التحقق…';
        const res = await sourceVerification.begin(src.host).catch(() => null);
        if (res?.state === 'verified') {
          await runner?.refreshSource?.(src.id);
        } else {
          btn.disabled = false;
          btn.textContent = 'تحقق الآن';
        }
      };
      verify.append(btn);
      wrap.append(verify);
      return wrap;
    }

    // حالة تعذّر الجلب بدون عناصر محفوظة: زر إعادة محاولة نظيف في المنتصف بدل بقاء هياكل تحميل إلى الأبد
    if (!items.length && feed?.status === 'error') {
      const retryBox = el('div', 'lh-src__verify');
      retryBox.append(el('span', 'lh-src__verify-label', 'تعذّر جلب تحديثات هذا المصدر'));
      const btn = el('button', 'lh-src__verify-btn', 'إعادة المحاولة');
      btn.type = 'button';
      btn.onclick = async () => {
        btn.disabled = true;
        btn.textContent = 'جاري المحاولة…';
        await runner?.refreshSource?.(src.id);
      };
      retryBox.append(btn);
      wrap.append(retryBox);
      return wrap;
    }

    // شريط أفقي ثابت بـ 4 أغلفة نقية (بلا عناوين مزدحمة ولا حاوية ولا حدود)
    const row = el('div', 'lh-src__covers');
    if (!items.length) {
      for (let i = 0; i < 4; i++) {
        row.append(el('div', 'lh-src__cover lh-src__cover--skel'));
      }
    } else {
      for (const item of items) {
        const btn = el('button', 'lh-src__cover');
        btn.type = 'button';
        btn.setAttribute('aria-label', item.title || '');
        const workRef = item.work || `ext:${normKey(item.title) || item.url}`;
        const eventItem = {
          work: workRef,
          section,
          title: item.title,
          cover: item.cover ?? null,
          coverSource: src.id,
          sources: [{ s: src.id, u: item.url, t: item.title }],
        };
        if (mountCover) {
          mountCover(btn, eventItem);
        } else if (item.cover && image) {
          const img = el('img');
          img.loading = 'lazy';
          img.decoding = 'async';
          img.alt = item.title || '';
          img.src = image(item.cover, src.id);
          btn.append(img);
        }
        btn.onclick = () => open?.(eventItem);
        row.append(btn);
      }
    }
    wrap.append(row);
    return wrap;
  }

  function renderSourcesList() {
    sourcesList.innerHTML = '';
    const limit = showAllSources ? orderedSources.length : Math.min(10, orderedSources.length);
    for (let i = 0; i < limit; i++) {
      sourcesList.append(paintSourceCard(orderedSources[i], i + 1));
    }
    if (!showAllSources && orderedSources.length > 10) {
      showMoreBtn.hidden = false;
      showMoreBtn.textContent = `عرض جميع المصادر (${orderedSources.length})`;
    } else {
      showMoreBtn.hidden = true;
    }
  }

  async function hydrateFromCache() {
    if (!runner?.getCachedSourceFeeds || !orderedSources.length) return;
    const cached = await runner.getCachedSourceFeeds(orderedSources.map((s) => s.id)).catch(() => new Map());
    let changed = false;
    for (const [id, feed] of cached) {
      if (feed?.items?.length && !sourceFeeds.get(id)?.items?.length) {
        sourceFeeds.set(id, feed);
        changed = true;
      }
    }
    if (changed && visible()) {
      renderSourcesList();
      if (!showingFullTimeline) renderTop4(lastEventGroups);
    }
  }

  // ── أزرار التفاعل ──
  refreshBtn.onclick = () => {
    const top10Ids = orderedSources.slice(0, 10).map((s) => s.id);
    void runner?.manualRefresh?.(top10Ids);
  };

  showMoreBtn.onclick = () => {
    showAllSources = true;
    renderSourcesList();
  };

  viewAllBtn.onclick = () => {
    showingFullTimeline = !showingFullTimeline;
    allSec.hidden = showingFullTimeline;
    sourcesSec.hidden = showingFullTimeline;
    fullHost.hidden = !showingFullTimeline;
    if (showingFullTimeline) {
      fullHost.innerHTML = '';
      const back = el('button', 'lh-more-link lh-back', '← رجوع لآخر التحديثات');
      back.type = 'button';
      back.onclick = () => viewAllBtn.click();
      const tl = el('div');
      fullHost.append(back, tl);
      if (timelineOptions) mountTimeline(tl, timelineOptions());
    }
  };

  // ── الاشتراكات الحية (تحديث كل مصدر وحده دون إعادة بناء الصفحة أو تحريك البقية) ──
  if (runner?.onSourceUpdate) {
    unsubs.push(runner.onSourceUpdate((update) => {
      if (!visible() || !update?.sourceId) return;
      const prev = sourceFeeds.get(update.sourceId);
      sourceFeeds.set(update.sourceId, {
        ...(prev ?? {}),
        ...update,
        items: update.items ?? prev?.items ?? [],
      });
      const idx = orderedSources.findIndex((s) => s.id === update.sourceId);
      if (idx !== -1 && (showAllSources || idx < 10)) {
        paintSourceCard(orderedSources[idx], idx + 1);
      }
      if (!showingFullTimeline && lastEventGroups.length < 4) {
        renderTop4(lastEventGroups);
      }
    }));
  }

  if (runner?.onEvents) {
    unsubs.push(runner.onEvents(() => {
      if (visible() && !showingFullTimeline) void refreshTop4();
    }));
  }

  if (runner?.onProgress) {
    unsubs.push(runner.onProgress((p) => {
      if (!visible()) return;
      refreshBtn.disabled = !p.done;
      refreshBtn.classList.toggle('is-spinning', !p.done);
      statusEl.textContent = p.done ? '' : `جاري التحديث ${p.completed}/${p.total}`;
      if (p.done) {
        void hydrateFromCache();
        if (!showingFullTimeline) void refreshTop4();
      }
    }));
  }

  // ── التهيئة الفورية (< 50ms من SQLite المحلي) ──
  void (async () => {
    orderedSources = await Promise.resolve(getSources()).catch(() => []);
    if (!visible()) return;
    await hydrateFromCache();
    renderSourcesList();
    renderTop4(lastEventGroups);
    void refreshTop4();
    const missingTop10 = orderedSources
      .slice(0, 10)
      .filter((s) => !sourceFeeds.get(s.id)?.items?.length)
      .map((s) => s.id);
    if (runner && !runner.running && missingTop10.length > 0) {
      void runner.manualRefresh?.(missingTop10);
    }
  })();

  return {
    destroy() {
      for (const off of unsubs) { try { off(); } catch {} }
    },
    async syncSources() {
      orderedSources = await Promise.resolve(getSources()).catch(() => []);
      if (visible()) renderSourcesList();
    },
  };
}
