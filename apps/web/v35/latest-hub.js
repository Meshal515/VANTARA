/**
 * أقسام المصادر أسفل قسم «آخر التحديثات» في رئيسية المانجا — مبنية بالكامل على مرجع VANTARA الأصلي.
 *
 * - ترتيب المصادر مطابق 100% لمدير الإضافات (`vantara.addons.hub.v1:<profile>`) بعد تطبيق سياسة SAFE فقط
 *   (العربي SAFE + الإنجليزي SAFE فقط؛ MIXED للإثراء فقط وNSFW/BLOCKED محجوب نهائيًا).
 * - أول 10 مصادر ثم زر «عرض جميع المصادر (N)».
 * - صف أفقي ثابت بـ 4 أغلفة فقط بمقاس 2:3 مقفول لكل مصدر.
 * - الرقم المفرّغ (مطابق لأسلوب `.an-rank`) + شعار المصدر + اسمه + زر «الكل ‹» (يفتح صفحة المصدر
 *   الحالية العاملة على تبويب آخر تحديثات ذلك المصدر وحده).
 * - فصل صارم للحالات السبع: loading / success / empty / verification_required / error / cached_stale / revalidating.
 *   ممنوع Skeleton أبدي أو مستطيلات سوداء ثابتة.
 */
import { normalizeTitle } from '../lib/catalog.js';
import { ARABIC, isLatestSafeSource, sourceTier } from '../lib/source-policy.js';
import { imageLoadingNode } from './image-loading.js';
import { cardWork } from './card-life.js';
import { wideCards } from './plural.js';

/** أغلفة المصدر في رئيسية المانجا: أربعة على الجوال، وثمانية لما يتسع لها (card-life.css يخفي ما لا يكتمل به السطر). */
const coversShown = () => (wideCards() ? 8 : 4);
import { onSourceVerified, verificationCovers } from '../lib/source-verification.js';

export const SOURCE_STATES = Object.freeze({
  LOADING: 'loading',
  SUCCESS: 'success',
  EMPTY: 'empty',
  VERIFICATION_REQUIRED: 'verification_required',
  ERROR: 'error',
  CACHED_STALE: 'cached_stale',
  REVALIDATING: 'revalidating',
});

/**
 * ترتيب المصادر مطابق 100% لمدير الإضافات الفعلي (`vantara.addons.hub.v1:<profile>`) مع سياسة SAFE فقط:
 * 1. استبعاد MIXED وBLOCKED/NSFW نهائيًا (للإثراء فقط / محجوب).
 * 2. المثبّتة بالدبوس (`pinned`) أولًا حسب ترتيب المستخدم في مدير الإضافات.
 * 3. المثبّتة/المفعّلة غير المثبّتة بالدبوس حسب ترتيب المستخدم في مدير الإضافات،
 *    وعند عدم وجود ترتيب محفوظ: العربي SAFE ثم الإنجليزي SAFE، وأبجديًا داخل كل فئة كمدير الإضافات.
 * ممنوع إعادة الترتيب حسب السرعة أو النشاط أو ترتيب وصول النتائج.
 */
export function orderUserSources(sources, { profile = 'local', provider = 'mihon', storage = globalThis.localStorage, filterSafe = true } = {}) {
  const raw = Array.isArray(sources) ? sources : [];
  const list = filterSafe ? raw.filter((s) => isLatestSafeSource(s)) : raw;
  let pref = {};
  try {
    pref = JSON.parse(storage?.getItem(`vantara.addons.hub.v1:${profile}`) || 'null') || {};
  } catch { pref = {}; }
  // تفضيل قديم بشكل آخر كان يرمي خطأ فتختفي أقسام المصادر كلها
  const listOf = (v) => (Array.isArray(v) ? v : []);
  const pins = new Set(listOf(pref?.pins?.[provider]));
  const savedOrder = listOf(pref?.order?.[provider]);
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
      name: String(s?.name || s?.label || s?.id || ''),
    }))
    .sort((a, b) =>
      Number(b.pin) - Number(a.pin)
      || Number(b.inst) - Number(a.inst)
      || a.rank - b.rank
      || Number(b.ar) - Number(a.ar)
      || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })
      || a.originalIdx - b.originalIdx,
    )
    .map((x) => ({ ...x.s, name: x.name, pinned: x.pin, installed: x.inst }));
}

/** يحسم الحالة الفعلية للمصدر ضمن الحالات السبع بدقة تامة. */
export function resolveSourceState(feed, { pendingVerification = false, cycleActive = false, hydrated = false } = {}) {
  const hasItems = Boolean(feed?.items?.length);
  const raw = feed?.status ?? null;
  if (raw === SOURCE_STATES.VERIFICATION_REQUIRED || raw === 'verification' || pendingVerification) {
    return SOURCE_STATES.VERIFICATION_REQUIRED;
  }
  if (raw === SOURCE_STATES.REVALIDATING && hasItems) return SOURCE_STATES.REVALIDATING;
  if (raw === SOURCE_STATES.CACHED_STALE && hasItems) return SOURCE_STATES.CACHED_STALE;
  // آخر تحديث فشل وعنده أعمال محفوظة: تُعرض محفوظةً لا كأنها جديدة
  if (raw === SOURCE_STATES.ERROR && hasItems) return SOURCE_STATES.CACHED_STALE;
  if (hasItems) return SOURCE_STATES.SUCCESS;
  if (raw === SOURCE_STATES.EMPTY) return SOURCE_STATES.EMPTY;
  if (raw === SOURCE_STATES.ERROR) return SOURCE_STATES.ERROR;
  if (raw === SOURCE_STATES.LOADING || !hydrated || cycleActive) return SOURCE_STATES.LOADING;
  return SOURCE_STATES.ERROR;
}

function chevronSvg() {
  return '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>';
}

const normKey = (t) => normalizeTitle(t);

/**
 * يُركّب أقسام المصادر أسفل قسم «آخر التحديثات» مباشرة داخل رئيسية المانجا.
 */
export function mountMangaSourceSections(host, {
  section = 'manga',
  el,
  open,
  openSource = null,
  image = null,
  mountCover = null,
  runner = null,
  getSources = async () => [],
  sourceVerification = null,
  visible = () => host.isConnected,
} = {}) {
  host.replaceChildren();
  const root = el('div', 'mg-sources');
  const listEl = el('div', 'mg-sources__list');
  const showMoreBtn = el('button', 'mg-sources__all', '');
  showMoreBtn.type = 'button';
  showMoreBtn.hidden = true;
  root.append(listEl, showMoreBtn);
  host.append(root);

  let showAll = false;
  let hydrated = false;
  let cycleActive = Boolean(runner?.running);
  let orderedSources = [];
  const sourceNodes = new Map();
  const sourceFeeds = new Map();
  const unsubs = [];
  const blockedHere = new Set();
  const verifying = new Set(); // أقسام تحققها جارٍ من زرها هي

  function hasPendingVerification(src, feed) {
    const hosts = [feed?.verificationHost, src?.host].filter(Boolean).map((h) => String(h).toLowerCase());
    const listFn = sourceVerification?.list ?? sourceVerification?.pending;
    if (!hosts.length || typeof listFn !== 'function') return false;
    const pending = listFn.call(sourceVerification) ?? [];
    return pending.some((p) => hosts.includes(String(p?.host ?? '').toLowerCase()));
  }

  function coverKeyOf(items) {
    return (items ?? []).slice(0, coversShown()).map((x) => `${x?.url || ''}|${x?.cover || ''}|${x?.title || ''}`).join('||');
  }

  function paintSource(src, rank) {
    let wrap = sourceNodes.get(src.id);
    if (!wrap) {
      wrap = el('section', 'mg-src');
      wrap.dataset.sourceId = src.id;
      sourceNodes.set(src.id, wrap);
    }

    const feed = sourceFeeds.get(src.id) ?? null;
    const items = (feed?.items ?? []).slice(0, coversShown());
    const state = resolveSourceState(feed, {
      pendingVerification: hasPendingVerification(src, feed),
      cycleActive,
      hydrated,
    });
    wrap.dataset.state = state;

    // إذا بقيت الأغلفة نفسها في cached_stale/revalidating/success فلا نهدم الـDOM ولا نُعيد وميض الصور
    const nextCoverKey = (state === SOURCE_STATES.SUCCESS || state === SOURCE_STATES.CACHED_STALE || state === SOURCE_STATES.REVALIDATING)
      ? `${state}:${rank}:${coverKeyOf(items)}`
      : `${state}:${rank}`;
    if (wrap.dataset.paintKey === nextCoverKey) return wrap;
    const reuseCovers = wrap.dataset.coverKey === coverKeyOf(items)
      && items.length > 0
      && (state === SOURCE_STATES.SUCCESS || state === SOURCE_STATES.CACHED_STALE || state === SOURCE_STATES.REVALIDATING)
      && wrap.querySelector('.mg-src__covers');
    if (reuseCovers) {
      wrap.dataset.paintKey = nextCoverKey;
      const rankNode = wrap.querySelector('.mg-src__rank');
      if (rankNode) rankNode.textContent = String(rank);
      return wrap;
    }

    wrap.dataset.paintKey = nextCoverKey;
    wrap.dataset.coverKey = items.length ? coverKeyOf(items) : '';
    wrap.replaceChildren();

    // رأس المصدر: الرقم المفرّغ + الشعار + الاسم + زر «الكل ‹»
    const head = el('div', 'mg-src__head');
    const idBox = el('div', 'mg-src__id');
    idBox.append(el('span', 'mg-src__rank', String(rank)));
    if (src.icon) {
      const ico = el('img', 'mg-src__icon');
      ico.loading = 'lazy';
      ico.decoding = 'async';
      ico.alt = '';
      ico.onerror = () => {
        ico.replaceWith(el('span', 'mg-src__icon mg-src__icon--txt', (src.name || src.id).slice(0, 2).toUpperCase()));
      };
      ico.src = src.icon;
      idBox.append(ico);
    } else {
      idBox.append(el('span', 'mg-src__icon mg-src__icon--txt', (src.name || src.id).slice(0, 2).toUpperCase()));
    }
    const nameEl = el('span', 'mg-src__name', src.name || src.id);
    nameEl.dir = 'auto';
    idBox.append(nameEl);
    head.append(idBox);

    if (openSource) {
      const allBtn = el('button', 'link');
      allBtn.type = 'button';
      allBtn.innerHTML = `<span>الكل</span>${chevronSvg()}`;
      allBtn.setAttribute('aria-label', `آخر تحديثات ${src.name || src.id}`);
      allBtn.onclick = () => openSource(src);
      head.append(allBtn);
    }
    wrap.append(head);

    // 1) Verification required: عبارة «يتطلب التحقق» + زر «تحقق الآن» في منتصف قسم المصدر فقط
    if (state === SOURCE_STATES.VERIFICATION_REQUIRED) {
      const box = el('div', 'mg-src__state');
      const stopped = blockedHere.has(src.id);
      const label = el('span', 'mg-src__state-label', stopped ? 'الموقع محجوب على شبكتك' : 'يتطلب التحقق');
      box.append(label);
      const btn = el('button', 'mg-src__state-btn', stopped ? 'أعد المحاولة' : 'تحقق الآن');
      btn.type = 'button';
      btn.onclick = async () => {
        if (blockedHere.delete(src.id)) {
          btn.disabled = true;
          btn.textContent = 'جارٍ المحاولة…';
          await Promise.resolve(runner?.refreshSource?.(src.id)).catch(() => {});
          btn.disabled = false;
          label.textContent = 'يتطلب التحقق';
          btn.textContent = 'تحقق الآن';
          return;
        }
        verifying.add(src.id); // إعادته من هنا (retry)، لا مرة ثانية من الحدث
        btn.disabled = true;
        btn.textContent = 'جارٍ التحقق…';
        let res = null;
        try {
          const targetHost = feed?.verificationHost || src.host || null;
          const domains = [src.domain, src.baseUrl, targetHost].filter(Boolean);
          if (typeof sourceVerification?.beginSource === 'function') {
            res = await sourceVerification.beginSource({
              host: targetHost,
              domains,
              sourceId: src.id,
              sourceName: src.name || src.id,
              retry: () => runner?.refreshSource?.(src.id),
              isActive: () => visible(),
            });
            // بعد إعادة تشغيل التطبيق تبقى needsVerification في SQLite بينما يبدأ سجل pending الأصلي فارغًا:
            // نجري فحصًا حيًا واحدًا للمصدر؛ إن نجح بالكوكيز المحفوظة اختفت الحالة تلقائيًا، وإلا سجّل تحديًا جديدًا ثم نفتح التحقق.
            if (res?.missing && runner?.refreshSource) {
              await runner.refreshSource(src.id).catch(() => null);
              const afterProbe = sourceFeeds.get(src.id);
              if (afterProbe && afterProbe.status !== SOURCE_STATES.VERIFICATION_REQUIRED && afterProbe.items?.length) {
                res = { ok: true, state: 'verified' };
              } else if (visible()) {
                res = await sourceVerification.beginSource({
                  host: afterProbe?.verificationHost || targetHost,
                  domains: [src.domain, src.baseUrl, afterProbe?.verificationHost, targetHost].filter(Boolean),
                  sourceId: src.id,
                  sourceName: src.name || src.id,
                  retry: () => runner?.refreshSource?.(src.id),
                  isActive: () => visible(),
                });
              }
            }
          } else if (targetHost && typeof sourceVerification?.begin === 'function') {
            res = await sourceVerification.begin(targetHost, { retry: () => runner?.refreshSource?.(src.id) });
          }
          if (res?.ok || res?.state === 'verified') {
            await runner?.refreshSource?.(src.id);
          }
        } catch {
          // الحالة من تحديث المصدر
        } finally {
          verifying.delete(src.id);
          // نجح التحقق والحالة لم تتغير: الزر كان يبقى «جارٍ التحقق…» معطّلًا
          btn.disabled = false;
          // محجوب على هذه الشبكة: صفحة التحقق لا تُفتح مهما ضُغط، فالزر يعيد السؤال
          const blocked = res?.reason === 'network_blocked';
          if (blocked) { blockedHere.add(src.id); label.textContent = 'الموقع محجوب على شبكتك'; }
          btn.textContent = blocked ? 'أعد المحاولة' : 'تحقق الآن';
        }
      };
      box.append(btn);
      wrap.append(box);
      return wrap;
    }

    // 2) Empty: استجابة فارغة صريحة — لا Skeleton أبدي ولا مستطيلات سوداء
    if (state === SOURCE_STATES.EMPTY) {
      const box = el('div', 'mg-src__state');
      box.append(el('span', 'mg-src__state-label', 'لا توجد تحديثات متاحة حاليًا'));
      const btn = el('button', 'mg-src__state-btn', 'إعادة المحاولة');
      btn.type = 'button';
      btn.onclick = async () => {
        btn.disabled = true;
        btn.textContent = 'جارٍ التحديث…';
        try {
          await runner?.refreshSource?.(src.id);
        } catch {
          // تُحسم الحالة من تحديث المصدر
        } finally {
          if (btn.isConnected) {
            btn.disabled = false;
            btn.textContent = 'إعادة المحاولة';
          }
        }
      };
      box.append(btn);
      wrap.append(box);
      return wrap;
    }

    // 3) Error / retry: فشل جلب صريح — لا Skeleton أبدي ولا مستطيلات سوداء
    if (state === SOURCE_STATES.ERROR) {
      const box = el('div', 'mg-src__state');
      box.append(el('span', 'mg-src__state-label', 'تعذّر جلب تحديثات هذا المصدر'));
      const btn = el('button', 'mg-src__state-btn', 'إعادة المحاولة');
      btn.type = 'button';
      btn.onclick = async () => {
        btn.disabled = true;
        btn.textContent = 'جارٍ المحاولة…';
        try {
          await runner?.refreshSource?.(src.id);
        } catch {
          // تُحسم الحالة من تحديث المصدر
        } finally {
          if (btn.isConnected) {
            btn.disabled = false;
            btn.textContent = 'إعادة المحاولة';
          }
        }
      };
      box.append(btn);
      wrap.append(box);
      return wrap;
    }

    // 4) Loading: تحميل نشط مؤقت بمقاس 2:3 مقفول (ينتهي حتميًا عند انتهاء الجلب)
    const row = el('div', 'mg-src__covers');
    if (state === SOURCE_STATES.LOADING) {
      for (let i = 0; i < coversShown(); i++) {
        const slot = el('div', 'mg-src__cover mg-src__cover--loading');
        slot.setAttribute('aria-hidden', 'true');
        slot.append(imageLoadingNode(host.ownerDocument ?? document, { fill: true }));
        row.append(slot);
      }
      wrap.append(row);
      return wrap;
    }

    // 5) Success / Cached stale / Revalidating: صف أفقي ثابت بـ 4 أغلفة حقيقية مقفولة المقاس
    for (const item of items) {
      const btn = el('button', 'mg-src__cover');
      btn.type = 'button';
      btn.setAttribute('aria-label', item.title || '');
      const workRef = item.work || `ext:${normKey(item.title) || item.url}`;
      cardWork(btn, { ref: workRef, work: { title: item.title, poster: item.cover ?? null } });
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
    wrap.append(row);
    return wrap;
  }

  function renderList() {
    const limit = showAll ? orderedSources.length : Math.min(10, orderedSources.length);
    const desired = [];
    for (let i = 0; i < limit; i++) {
      desired.push(paintSource(orderedSources[i], i + 1));
    }
    desired.forEach((node, i) => {
      if (listEl.children[i] !== node) listEl.insertBefore(node, listEl.children[i] ?? null);
    });
    const keep = new Set(desired);
    for (const child of [...listEl.children]) {
      if (!keep.has(child)) child.remove();
    }
    if (!showAll && orderedSources.length > 10) {
      showMoreBtn.hidden = false;
      showMoreBtn.textContent = `عرض جميع المصادر (${orderedSources.length})`;
    } else {
      showMoreBtn.hidden = true;
    }
  }

  let destroyed = false;

  async function hydrateFromCache() {
    if (destroyed || !runner?.getCachedSourceFeeds || !orderedSources.length) {
      hydrated = true;
      return;
    }
    const cached = await runner.getCachedSourceFeeds(orderedSources.map((s) => s.id)).catch(() => new Map());
    if (destroyed) return;
    for (const [id, feed] of cached) {
      const prev = sourceFeeds.get(id);
      if (!prev || (!prev.items?.length && feed?.items?.length) || !prev.status) {
        sourceFeeds.set(id, feed);
      }
    }
    hydrated = true;
  }

  showMoreBtn.onclick = () => {
    if (destroyed) return;
    showAll = true;
    renderList();
    // إذا كانت المصادر بعد العاشر لم تُفحص بعد، اطلب أولوية خفيفة دون هدم الظاهر
    const missingRest = orderedSources
      .slice(10)
      .filter((s) => !sourceFeeds.get(s.id)?.items?.length && sourceFeeds.get(s.id)?.status !== SOURCE_STATES.EMPTY)
      .map((s) => s.id);
    if (runner && !runner.running && missingRest.length) runCycle(missingRest.slice(0, 10));
  };

  if (runner?.onSourceUpdate) {
    unsubs.push(runner.onSourceUpdate((update) => {
      if (destroyed || !update?.sourceId) return;
      const prev = sourceFeeds.get(update.sourceId);
      const nextItems = Array.isArray(update.items)
        ? update.items
        : (prev?.items ?? []);
      sourceFeeds.set(update.sourceId, {
        ...(prev ?? {}),
        ...update,
        items: nextItems,
      });
      if (!visible()) return;
      const idx = orderedSources.findIndex((s) => s.id === update.sourceId);
      if (idx !== -1 && (showAll || idx < 10)) {
        paintSource(orderedSources[idx], idx + 1);
      }
    }));
  }

  if (runner?.onProgress) {
    unsubs.push(runner.onProgress((p) => {
      if (destroyed) return;
      cycleActive = !p?.done;
      if (p?.done) {
        void hydrateFromCache().then(() => {
          if (!destroyed && visible()) renderList();
        });
      }
    }));
  }

  // موقع مصدر تحقق منه المستخدم من أي شاشة: قسمه يُجلب من جديد وحده (كان يعاد رسمه بالحالة القديمة نفسها)
  unsubs.push(onSourceVerified((event) => {
    if (destroyed) return;
    for (const src of orderedSources) {
      const feed = sourceFeeds.get(src.id);
      if (verifying.has(src.id) || resolveSourceState(feed, { pendingVerification: hasPendingVerification(src, feed) }) !== SOURCE_STATES.VERIFICATION_REQUIRED) continue;
      if (verificationCovers(event, { sourceId: src.id, hosts: [feed?.verificationHost, src.host].filter(Boolean) })) void Promise.resolve(runner?.refreshSource?.(src.id)).catch(() => {});
    }
  }));

  if (typeof sourceVerification?.subscribe === 'function') {
    unsubs.push(sourceVerification.subscribe(() => {
      if (!destroyed && visible()) renderList();
    }));
  }

  /** دورة تنتهي بلا بثّ (رُفضت أو لم تبدأ): الهياكل تُحسم بدل أن تنبض للأبد. */
  function runCycle(ids) {
    cycleActive = true;
    void Promise.resolve().then(() => runner.manualRefresh?.(ids)).catch(() => null).then(() => {
      if (destroyed || runner.running) return;
      cycleActive = false;
      if (visible()) renderList();
    });
  }

  let syncSeq = 0;
  async function syncSources() {
    if (destroyed) return;
    const seq = ++syncSeq;
    const list = await Promise.resolve(getSources()).catch(() => []);
    // نداء أحدث بدأ: ترتيبه هو الصحيح، والأقدم لا يعيد القديم
    if (destroyed || seq !== syncSeq || !visible()) return;
    orderedSources = list;
    // مصدر أُزيل أو أُوقف: لا تبقى بطاقته وأغلفته في الذاكرة
    const kept = new Set(list.map((s) => s.id));
    for (const id of [...sourceNodes.keys()]) if (!kept.has(id)) { sourceNodes.get(id).remove(); sourceNodes.delete(id); }
    for (const id of [...sourceFeeds.keys()]) if (!kept.has(id)) sourceFeeds.delete(id);
    await hydrateFromCache();
    if (destroyed || seq !== syncSeq || !visible()) return;
    renderList();
    const missingTop10 = orderedSources
      .slice(0, 10)
      .filter((s) => {
        const f = sourceFeeds.get(s.id);
        return !f || (!f.items?.length && f.status !== SOURCE_STATES.VERIFICATION_REQUIRED && f.status !== SOURCE_STATES.EMPTY);
      })
      .map((s) => s.id);
    if (!destroyed && runner && !runner.running && missingTop10.length > 0) {
      runCycle(missingTop10);
      renderList();
    }
  }

  void syncSources();

  return {
    destroy() {
      destroyed = true;
      for (const off of unsubs) { try { off(); } catch {} }
    },
    syncSources,
    getSources: () => orderedSources,
  };
}
