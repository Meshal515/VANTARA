/**
 * «آخر التحديثات» الموحّد (صفحة واحدة بلا تبويبات، بنفس التصميم البصري الحالي تمامًا):
 *
 * 1. الأعلى — قسم «الكل»: أحدث 4 أعمال محدّثة فعليًا (العمل مرة واحدة فقط بأحدث فصل متاح،
 *    مع دمج المصادر في حدث واحد) + زر «عرض الكل» للسجل الزمني الكامل.
 * 2. أسفله مباشرة — «آخر تحديثات المصادر»: أول 10 مصادر بترتيب مدير الإضافات، لكل مصدر
 *    رقمه + شعاره + اسمه + آخر 5 أعمال (حد بصري فقط؛ كل الـ 30 عملًا محفوظة وموحّدة في SQLite)،
 *    بالعرض الأفقي افتراضيًا (`------`) مع زر التبديل للعمودي، وزر «عرض جميع المصادر (N)».
 * 3. المصدر الذي يحتاج تحقق Cloudflare يبقى في مكانه بمحتواه المحفوظ وزر «تحقق الآن»، وفور
 *    نجاح التحقق يُحدّث نفسه وحده (`refreshSource`) دون إعادة بناء الصفحة.
 */
import { agoAr, groupEvents, latestGroups, mountTimeline, unitLabel } from './updates-view.js';

const LAYOUT_KEY = 'vantara.latest.layout.v1';

function readLayout() {
  try { return localStorage.getItem(LAYOUT_KEY) === 'vertical' ? 'vertical' : 'horizontal'; } catch { return 'horizontal'; }
}
function saveLayout(mode) {
  try { localStorage.setItem(LAYOUT_KEY, mode); } catch {}
}

/**
 * ترتيب المصادر مطابق 100% لترتيب المستخدم في مدير الإضافات (`vantara.addons.hub.v1:<profile>`):
 * 1. المثبّتة بدبوس (`pinned`) أولًا بترتيب المستخدم الدقيق.
 * 2. المثبّتة والمفعّلة (`installed`) ثانيًا بترتيب المستخدم الدقيق (بلا إعادة ترتيب عشوائية من النظام).
 * 3. غير المثبّتة أو المعطّلة أخيرًا.
 */
export function orderUserSources(sources, { profile = 'local', provider = 'mihon', storage = globalThis.localStorage } = {}) {
  const list = Array.isArray(sources) ? sources : [];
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
  const userIdx = (s) => {
    if (orderMap.has(String(s?.id))) return orderMap.get(String(s?.id));
    if (orderMap.has(pkgOf(s))) return orderMap.get(pkgOf(s));
    return 1e9;
  };
  return list
    .map((s, originalIdx) => ({ s, originalIdx, pin: isPinned(s), inst: isInstalled(s), rank: userIdx(s) }))
    .sort((a, b) =>
      Number(b.pin) - Number(a.pin)
      || Number(b.inst) - Number(a.inst)
      || a.rank - b.rank
      || a.originalIdx - b.originalIdx,
    )
    .map((x) => ({ ...x.s, pinned: x.pin, installed: x.inst }));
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
  const root = el('div', 'up-hub');
  let layout = readLayout();
  let showAllSources = false;
  let showingFullTimeline = false;
  let orderedSources = [];
  const sourceNodes = new Map();
  const sourceFeeds = new Map();
  const unsubs = [];

  // ── شريط الأدوات (تحديث يدوي + أفقي/عمودي) ──
  const bar = el('div', 'up-hub__bar');
  const statusEl = el('span', 'up-status');
  const actions = el('div', 'up-hub__actions');
  const layoutBtn = el('button', 'up-hub__btn', layout === 'horizontal' ? 'عرض عمودي' : 'عرض أفقي');
  layoutBtn.type = 'button';
  const refreshBtn = el('button', 'up-hub__btn up-hub__btn--primary', 'تحديث');
  refreshBtn.type = 'button';
  actions.append(layoutBtn, refreshBtn);
  bar.append(statusEl, actions);

  // ── 1. قسم «الكل» (أحدث 4 أعمال + زر عرض الكل) ──
  const allSec = el('section', 'up-hub__section');
  const allHead = el('div', 'up-hub__head');
  allHead.append(el('h3', 'up-hub__title', 'الكل'));
  const viewAllBtn = el('button', 'up-hub__more', 'عرض الكل');
  viewAllBtn.type = 'button';
  allHead.append(viewAllBtn);
  const allGrid = el('div', 'up-list up-hub__top4');
  allSec.append(allHead, allGrid);

  // ── 2. قسم «آخر تحديثات المصادر» ──
  const sourcesSec = el('section', 'up-hub__section');
  const sourcesHead = el('div', 'up-hub__head');
  sourcesHead.append(el('h3', 'up-hub__title', 'آخر تحديثات المصادر'));
  const sourcesList = el('div', 'up-hub__sources');
  const showMoreBtn = el('button', 'up-more', '');
  showMoreBtn.type = 'button';
  showMoreBtn.hidden = true;
  sourcesSec.append(sourcesHead, sourcesList, showMoreBtn);

  // ── عرض السجل الزمني الكامل عند ضغط «عرض الكل» ──
  const fullHost = el('div', 'up-hub__full');
  fullHost.hidden = true;

  root.append(bar, allSec, sourcesSec, fullHost);
  host.append(root);

  function renderTop4(groups) {
    allGrid.innerHTML = '';
    const top4 = (groups ?? []).slice(0, 4);
    if (!top4.length) {
      allGrid.append(el('p', 'up-hub__empty', 'لا توجد تحديثات محفوظة بعد — ستظهر فور وصول نتائج المصادر.'));
      return;
    }
    const nowTs = Date.now();
    for (const g of top4) {
      const card = el('button', 'up-card');
      card.type = 'button';
      const art = el('div', 'up-art');
      if (mountCover) mountCover(art, g);
      else if (g.cover && image) {
        const img = el('img');
        img.loading = 'lazy';
        img.decoding = 'async';
        img.src = image(g.cover, g.coverSource);
        art.append(img);
      }
      const line = el('div', 'up-line');
      const unit = el('span', 'up-unit', unitLabel(g));
      const when = el('span', 'up-when', agoAr(g.at, nowTs));
      line.append(unit, when);
      if ((g.sources?.length ?? 0) > 1) {
        line.append(el('span', 'up-plus', `${g.sources.length} مصادر`));
      }
      card.append(art, el('div', 'up-title', g.title), line);
      card.onclick = () => open?.(g);
      allGrid.append(card);
    }
  }

  async function refreshTop4() {
    try {
      const groups = await latestGroups(section, 16, canonical);
      if (!visible()) return;
      renderTop4(groups);
    } catch { /* يحافظ على آخر عرض ناجح */ }
  }

  function paintSourceCard(src, rank) {
    let wrap = sourceNodes.get(src.id);
    if (!wrap) {
      wrap = el('div', 'up-src');
      wrap.dataset.sourceId = src.id;
      sourceNodes.set(src.id, wrap);
    }
    const feed = sourceFeeds.get(src.id);
    const items = (feed?.items ?? []).slice(0, 5);
    const needsVerify = feed?.status === 'verification' || Boolean(sourceVerification?.hasPending?.(src.host));

    wrap.innerHTML = '';
    const head = el('div', 'up-src__head');
    const idBox = el('div', 'up-src__id');
    idBox.append(el('span', 'up-src__rank', `#${rank}`));
    if (src.icon) {
      const ico = el('img', 'up-src__icon');
      ico.loading = 'lazy';
      ico.alt = '';
      ico.src = src.icon;
      idBox.append(ico);
    }
    idBox.append(el('span', 'up-src__name', src.name || src.id));
    if (src.pinned) idBox.append(el('span', 'up-src__pin', 'مثبّت'));
    head.append(idBox);

    const headBtns = el('div', 'up-src__btns');
    if (openSource) {
      const allBtn = el('button', 'up-hub__more', 'عرض الكل');
      allBtn.type = 'button';
      allBtn.onclick = () => openSource(src);
      headBtns.append(allBtn);
    }
    head.append(headBtns);
    wrap.append(head);

    // حالة تحقق Cloudflare داخل قسم هذه الإضافة وحدها (مع زر «تحقق الآن» واضح في المنتصف وبقاء الإضافة في مكانها الطبيعي)
    if (needsVerify) {
      const verifyBox = el('div', 'up-src__verify');
      verifyBox.append(el('p', 'up-src__verify-text', `تحتاج إضافة «${src.name || src.id}» إلى تحقق Cloudflare لتحديث أعمالها.`));
      const verifyBtn = el('button', 'up-hub__btn up-hub__btn--warn up-src__verify-btn', 'تحقق الآن');
      verifyBtn.type = 'button';
      verifyBtn.onclick = async () => {
        if (!src.host || !sourceVerification?.begin) return;
        verifyBtn.disabled = true;
        verifyBtn.textContent = 'جاري التحقق…';
        const res = await sourceVerification.begin(src.host).catch(() => null);
        if (res?.state === 'verified') {
          await runner?.refreshSource?.(src.id);
        } else {
          verifyBtn.disabled = false;
          verifyBtn.textContent = 'تحقق الآن';
        }
      };
      verifyBox.append(verifyBtn);
      wrap.append(verifyBox);
    }

    if (items.length || !needsVerify) {
      const rail = el('div', `up-src__rail up-src__rail--${layout}`);
      if (!items.length) {
        rail.append(el('p', 'up-hub__empty', 'جاري جلب آخر الأعمال…'));
      } else {
        for (const item of items) {
          const card = el('button', 'up-card up-card--src');
          card.type = 'button';
          const art = el('div', 'up-art');
          if (mountCover) mountCover(art, { title: item.title, cover: item.cover, coverSource: src.id, sources: [{ s: src.id, u: item.url, t: item.title }] });
          else if (item.cover && image) {
            const img = el('img');
            img.loading = 'lazy';
            img.decoding = 'async';
            img.src = image(item.cover, src.id);
            art.append(img);
          }
          card.append(art, el('div', 'up-title', item.title));
          card.onclick = () => open?.({
            work: item.work ?? null,
            section,
            title: item.title,
            cover: item.cover ?? null,
            coverSource: src.id,
            sources: [{ s: src.id, u: item.url, t: item.title }],
          });
          rail.append(card);
        }
      }
      wrap.append(rail);
    }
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

  // ── أزرار التفاعل ──
  layoutBtn.onclick = () => {
    layout = layout === 'horizontal' ? 'vertical' : 'horizontal';
    saveLayout(layout);
    layoutBtn.textContent = layout === 'horizontal' ? 'عرض عمودي' : 'عرض أفقي';
    for (const rail of sourcesList.querySelectorAll('.up-src__rail')) {
      rail.className = `up-src__rail up-src__rail--${layout}`;
    }
  };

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
      const back = el('button', 'up-hub__btn', '← رجوع لآخر التحديثات');
      back.type = 'button';
      back.onclick = () => { viewAllBtn.click(); };
      const tl = el('div');
      fullHost.append(back, tl);
      if (timelineOptions) mountTimeline(tl, timelineOptions());
    }
  };

  // ── الاشتراكات الحية (تدفّق تدريجي بلا انتظار وبلا إعادة بناء الصفحة) ──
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
      statusEl.textContent = p.done
        ? (p.unifiedWorks ? `محدّث · ${p.unifiedWorks} عمل` : '')
        : `جاري التحديث ${p.completed} / ${p.total}…`;
    }));
  }

  // ── التهيئة الفورية (< 50ms من SQLite المحلي) ──
  void (async () => {
    orderedSources = await Promise.resolve(getSources()).catch(() => []);
    if (!visible()) return;
    if (runner?.getCachedSourceFeeds) {
      const cached = await runner.getCachedSourceFeeds(orderedSources.map((s) => s.id));
      for (const [id, feed] of cached) sourceFeeds.set(id, feed);
    }
    renderSourcesList();
    await refreshTop4();
    // إذا كانت التدفئة المبكرة جارية أصلًا، لا يطلق طلبًا مكررًا (Single-Flight)
    if (runner && !runner.running && sourceFeeds.size === 0 && orderedSources.length > 0) {
      void runner.manualRefresh?.(orderedSources.slice(0, 10).map((s) => s.id));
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
