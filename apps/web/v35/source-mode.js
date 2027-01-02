import { glyph, glyphNode } from './icons.js';
import { publicUrl } from "../addons/manifest.js";
import { isSourceChallenge, onSourceVerified, verificationCovers } from "../lib/source-verification.js";
import { pulseView } from "../addons/source-pulse.js";
import { adultManga, ecchiManga } from "../lib/adult-filter.js";
import { isNudeWork } from "../lib/nudity-gate.js";
import { nativeCover } from "./covers.js";
import { imageLoadingNode, imageFallbackNode } from "./image-loading.js";
import { identityKind, knownSourceIdentity, resolveSourceIdentity } from "./source-identity.js";

/** اسم القسم في شريط الصفحة: VANTARA Anime / Cinema / Manga (طلب المالك). */
export const SECTION_BRAND = { manga: "VANTARA Manga", anime: "VANTARA Anime", cinema: "VANTARA Cinema" };
const KIND_AR = { manga: "مانجا", anime: "أنمي", cinema: "أفلام ومسلسلات" };

/** القسم الغالب على أعمال مصدر: مصدر متنوع يأخذ اسم أغلب محتواه، وكل عمل يُفتح بنوعه هو. */
export function dominantKind(items, fallback = "manga") {
  const count = { manga: 0, anime: 0, cinema: 0 };
  for (const w of items ?? []) {
    const t = String(w?.type ?? "").toLowerCase();
    if (t === "manga") count.manga++;
    else if (t === "anime") count.anime++;
    else if (t === "movie" || t === "series" || t === "tv") count.cinema++;
  }
  const best = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
  return best[1] > 0 ? best[0] : fallback;
}

/** نوع المصدر من أنواعه المعلنة: الأفلام والمسلسلات تغلب «أنمي» المعلن بجانبها (أكوام مثلًا). */
export function declaredKind(addon) {
  const types = addon?.contentTypes ?? [];
  if (types.includes("manga")) return "manga";
  if (types.some((t) => t === "movie" || t === "series")) return "cinema";
  if (types.includes("anime")) return "anime";
  return "cinema";
}
const SEARCH_ICON = glyph('search', { size: 20 });
const node = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
export function sourceLogo(addon) {
  const mark = node("span", "addon-logo");
  mark.setAttribute("aria-hidden", "true");
  const fallback = () => {
    mark.replaceChildren(glyphNode('addons', { size: 28 }));
  };
  let url;
  for (const value of [addon.iconUrl, addon.logo, addon.icon, addon.imageUrl]) {
    if (typeof value !== "string") continue;
    if (value.length <= 90 * 1024 && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) {
      url = value;
      break;
    }
    try { url = publicUrl(value).href; break; } catch {}
  }
  if (url) {
    const image = node("img");
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    image.style.width = "100%";
    image.style.height = "100%";
    image.style.objectFit = "contain";
    image.onerror = fallback;
    image.src = url;
    mark.append(image);
  } else fallback();
  return mark;
}
const extraLabel = (name) =>
  ({
    genre: "التصنيف",
    search: "البحث",
    country: "البلد",
    language: "اللغة",
    sort: "الترتيب",
  })[name] ?? name;
export function renderSourceMode({
  addon,
  adapter,
  state = { query: "", page: 1, scroll: 0 },
  onOpenWork = () => {},
  onBack = () => {},
  onKind = () => {},
  /** فتح التحقق ثم استئناف طلب هذه الشاشة بعينه. */
  onVerify = null,
  trackRequests = false,
  pulse = null,
  /** مانجا: `(items, late) ⇒ items` بلا ما عُرف أنه وسخ؛ `late` ما عُرف بعد الرسم (works.js: cleanListing). */
  clean = null,
}) {
  const root = node("div", "addon-hub addon-source"),
    tabs = node("div", "addon-catalog-tabs"),
    form = node("form", "addon-source-search"),
    input = node("input", "addon-input"),
    filters = node("div", "addon-catalog-filters"),
    grid = node("div", "addon-source-grid up-list"),
    note = node("p", "addon-source-note");
  root.dir = "rtl";
  state.page ??= 1;
  state.query ??= "";
  const fullCatalogue = (addon.contentTypes ?? []).includes("manga") && typeof adapter.catalogue === "function";

  note.setAttribute("role", "status");
  note.setAttribute("aria-live", "polite");
  let controller = null,
    closed = false,
    generation = 0,
    pending = false,
    failures = 0,
    autoMore = true,
    resumeLoad = null,
    activeLoad = null,
    retryTimer = null;
  const btn = (text, fn, cls = "btn btn-secondary") => {
    const b = node("button", cls, text);
    b.type = "button";
    b.onclick = fn;
    return b;
  };
  // رأس المصدر: شعاره واسمه ونوعه وحالته الفعلية الآن (من نبضه). الاسم هنا وحده؛ شريط الصفحة يحمل VANTARA القسم
  const header = node("section", "addon-source-head"),
    heading = node("div", "addon-source-title"),
    mark = sourceLogo(addon),
    status = node("p", "addon-pulse"),
    eyebrow = node("p", "addon-eyebrow");
  const name = node("h2", null, addon.name);
  name.dir = "auto";
  let kind = declaredKind(addon);
  const paintKind = () => { eyebrow.textContent = `مصدر ${KIND_AR[kind]}`; onKind(kind, SECTION_BRAND[kind]); };
  paintKind();
  heading.append(eyebrow, name, status);
  header.append(mark, heading);
  let verifying = false;
  // الصفحة تنتظر تحقق موقعها: أُكمل من شاشة أخرى؟ يُعاد الطلب نفسه هنا بلا ضغطة ثانية
  let waiting = null;
  const paintStatus = () => {
    if (!pulse || !addon.key) return void (status.hidden = !verifying);
    status.hidden = false;
    const st = verifying ? { level: "checking", label: "جارٍ التحقق" }
      : pulseView(pulse.get(addon.key), { checking: pending && !grid.querySelector(".up-card") });
    status.className = `addon-pulse addon-pulse--${st.level}`;
    status.replaceChildren(node("i", "addon-pulse-dot"), node("b", null, st.label));
    if (st.detail) status.append(node("span", null, st.detail));
  };
  // البحث أولًا (أعلى الصفحة ويلتصق بها)، ثم رأس المصدر، ثم الأقسام والشبكة. الرجوع من شريط الصفحة وحده.
  const bar = node("div", "addon-source-bar");
  bar.append(form);
  root.append(bar, header, tabs, filters, note, grid);
  input.type = "search";
  input.enterKeyHint = "search";
  input.autocomplete = "off";
  input.value = state.query ?? "";
  input.placeholder = `ابحث في ${addon.name}`;
  input.setAttribute("aria-label", input.placeholder);
  const searchButton = node("button", "addon-source-go");
  searchButton.type = "submit";
  searchButton.innerHTML = SEARCH_ICON;
  searchButton.setAttribute("aria-label", "بحث");
  const clear = node("button", "addon-source-clear");
  clear.type = "button";
  clear.innerHTML = glyph('close', { size: 18 });
  clear.setAttribute("aria-label", "امسح البحث");
  clear.hidden = !input.value;
  input.addEventListener("input", () => { clear.hidden = !input.value; });
  clear.onclick = () => {
    input.value = "";
    clear.hidden = true;
    if (state.query) {
      state.query = "";
      state.page = 1;
      state.skip = 0;
      if (!adapter.catalog && state.tab === "search") state.tab = choices[0]?.[0] ?? "home";
      paintFilters();
      void load();
    }
    input.focus?.();
  };
  form.append(searchButton, input, clear);
  const catalogs = addon.catalogs ?? [];
  const selectedCatalog = () =>
    catalogs.find((c) => `${c.type}|${c.id}` === state.tab) ?? catalogs[0];
  state.catalogExtras ??= {};
  function supportsExtra(extra) {
    return (
      extra.name === "search" ||
      extra.name === "skip" ||
      (Array.isArray(extra.options) && extra.options.length > 0)
    );
  }
  function paintFilters() {
    filters.replaceChildren();
    const catalog = adapter.catalog ? selectedCatalog() : null;
    const key = catalog ? `${catalog.type}|${catalog.id}` : null;
    const values = key ? (state.catalogExtras[key] ??= {}) : {};
    form.hidden = catalog
      ? !(catalog.extra ?? []).some((x) => x.name === "search")
      : !(addon.capabilities ?? []).includes("search");
    for (const b of tabs.children)
      b.setAttribute("aria-pressed", String(b.dataset.tab === state.tab));
    for (const extra of catalog?.extra ?? []) {
      if (
        extra.name === "search" ||
        extra.name === "skip" ||
        !Array.isArray(extra.options) ||
        !extra.options.length
      )
        continue;
      const label = node("label", "addon-catalog-control"),
        select = node("select", "addon-input");
      select.setAttribute("aria-label", extraLabel(extra.name));
      select.dataset.extra = extra.name;
      const empty = node("option", null, extra.isRequired ? "اختر…" : "الكل");
      empty.value = "";
      select.append(empty);
      for (const value of extra.options) {
        const option = node("option", null, String(value));
        option.value = String(value);
        select.append(option);
      }
      for (const option of select.children)
        if (option.value === (values[extra.name] ?? "")) option.selected = true;
      select.onchange = () => {
        values[extra.name] = select.value;
        state.page = 1;
        state.skip = 0;
        void load();
      };
      label.append(
        node(
          "span",
          null,
          `${extraLabel(extra.name)}${extra.isRequired ? " · مطلوب" : ""}`,
        ),
        select,
      );
      filters.append(label);
    }
  }
  // أقسام المصدر كما يقدمها هو (طلب المالك): آخر التحديثات، الرائج، والكل للمانجا. أزرار تتنقل بينها.
  const choices = catalogs.length
    ? catalogs.map((c) => [`${c.type}|${c.id}`, c.name ?? c.id])
    : [
        // المانجا: «الكل» أولًا كما كانت (الفهرس الكامل)، ثم آخر التحديثات والرائج
        ...(fullCatalogue ? [["catalogue", "الكل"]] : []),
        ...((addon.capabilities ?? []).includes("home") && typeof adapter.home === "function"
          ? [["home", "آخر التحديثات"]]
          : []),
        ...(typeof adapter.popular === "function" ? [["popular", "الرائج"]] : []),
      ];
  // القسم الأول للمصدر يفتح أولًا (آخر التحديثات إن قدّمها)، والمحفوظ من زيارة سابقة يبقى
  if (!catalogs.length && state.tab !== "search" && !choices.some(([tab]) => tab === state.tab))
    state.tab = choices[0]?.[0] ?? (fullCatalogue ? "catalogue" : "home");
  // قسم واحد (آخر التحديثات مثلًا) عنوانٌ هادئ لا زر؛ أكثر من قسم = شريط أقسام
  const paintTabs = () => {
  tabs.replaceChildren();
  tabs.classList.toggle("is-single", choices.length < 2);
  for (const [tab, label] of choices) {
    const b = btn(
      label,
      () => {
        state.tab = tab;
        state.page = 1;
        state.skip = 0;
        state.query = "";
        input.value = "";
        grid.replaceChildren();
        paintFilters();
        void load();
      },
      "addon-filter",
    );
    b.dataset.tab = tab;
    b.dir = "auto";
    tabs.append(b);
  }
  };
  paintTabs();
  // أقسام المصدر كما يعلنها هو (طلب المالك): أقسام CloudStream الرئيسية بأسمائها وترتيبها، و«آخر التحديثات»
  // لإضافة Aniyomi فقط إن أعلنته. تُقرأ بلا طلب شبكة، ثم يُطلب القسم المختار وحده. محرك أقدم بلا هذه القدرة
  // يبقى على الأقسام العامة أعلاه.
  let searchOnly = false;
  const sectionsReady = !catalogs.length && typeof adapter.sections === "function"
    ? Promise.resolve().then(() => adapter.sections()).then((list) => {
        if (closed || !Array.isArray(list)) return;
        const own = list.filter((x) => x && typeof x.key === "string" && typeof x.name === "string").map((x) => [x.key, x.name]);
        choices.splice(0, choices.length, ...(fullCatalogue ? [["catalogue", "الكل"]] : []), ...own);
        searchOnly = !choices.length;
        if (state.tab !== "search" && !choices.some(([tab]) => tab === state.tab)) state.tab = choices[0]?.[0] ?? "search";
        paintTabs();
      }).catch(() => {})
    : null;
  if (adapter.catalog && selectedCatalog())
    state.tab = `${selectedCatalog().type}|${selectedCatalog().id}`;
  const more = btn("تحميل المزيد", () => {
    if (pending) return;
    const previousPage = state.page ?? 1;
    state.page = previousPage + 1;
    void load({ append: true, previousPage });
  });
  more.hidden = true;
  more.classList.add("addon-source-more");
  root.append(more);
  // المزيد تلقائيًا عند الاقتراب من آخر الشبكة؛ الزر يبقى لمن يفضّله
  const io = typeof IntersectionObserver === "undefined" ? null
    : new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting) && !more.hidden && !pending && autoMore) more.click(); }, { rootMargin: "500px" });
  io?.observe(more);
  // ذاكرة صفحات الأقسام: الرجوع لقسم فُتح يظهر فورًا، والأقسام الأخرى تُجلب مسبقًا بعد أول قسم.
  // النتيجة تبقى 5 دقائق؛ الفشل لا يُحفظ.
  const pageCache = state.pageCache ??= new Map();
  const PAGE_TTL = 5 * 60_000;
  // طلب أُلغي (رجوع، تبديل قسم) يُنسى فورًا: لا يُعاد استعمال طلب معلّق بعد العودة
  const cached = (key, fetch, signal) => {
    const hit = pageCache.get(key);
    if (hit && (hit.done || !hit.signal?.aborted) && Date.now() - hit.at < PAGE_TTL) return hit.value;
    const entry = { at: Date.now(), value: null, signal, done: false };
    entry.value = Promise.resolve().then(fetch);
    pageCache.set(key, entry);
    entry.value.then(() => { entry.done = true; }, () => { if (pageCache.get(key) === entry) pageCache.delete(key); });
    signal?.addEventListener("abort", () => { if (!entry.done && pageCache.get(key) === entry) pageCache.delete(key); }, { once: true });
    return entry.value;
  };
  const tabFetch = (tab, page, signal, onFetch = () => {}) => {
    const o = signal ? { signal } : {};
    const fetch = (run) => () => { onFetch(); return run(); };
    if (typeof adapter.section === "function" && /^(?:section:\d+|popular|latest)$/.test(tab))
      return cached(`${tab}|${page}`, fetch(() => adapter.section(tab, page, o)), signal);
    if (tab === "catalogue") return cached(`catalogue|${page}`, fetch(() => adapter.catalogue(page, o)), signal);
    if (tab === "popular") return cached(`popular|${page}`, fetch(() => adapter.popular(page, o)), signal);
    return cached(`home|${page}`, fetch(() => adapter.home(page, o)), signal);
  };
  let prefetched = false;
  const prefetchTabs = () => {
    if (prefetched || closed || catalogs.length || onVerify) return;
    prefetched = true;
    // القسمان التاليان فقط: مصدر CloudStream قد يعلن عشرة أقسام، وجلبها كلها مرة إغراق للموقع
    const at = choices.findIndex(([tab]) => tab === state.tab);
    for (const [tab] of choices.slice(at + 1, at + 3)) void tabFetch(tab, 1).catch(() => {});
  };
  const seen = new Set(), cards = new Map();
  const workKey = (work) => {
    const id = work.id ?? work.url;
    return id == null ? null : JSON.stringify([work.type ?? addon.contentTypes?.[0] ?? null, id]);
  };
  async function load({ append = false, previousPage, replay = false, replayResult } = {}) {
    clearTimeout(retryTimer);
    retryTimer = null;
    root.querySelector(":scope > .addon-source-error")?.remove();
    controller?.abort();
    controller = new AbortController();
    const activeController = controller,
      run = ++generation;
    pending = true;
    activeLoad = { append, previousPage };
    more.hidden = true;
    more.disabled = true;
    note.textContent = "جارٍ جلب المصدر…";
    if (!append) { seen.clear(); autoMore = true; }
    if (!append) grid.replaceChildren(...Array.from({ length: 9 }, () => node("div", "up-skel")));
    paintStatus();
    const started = performance.now(), requestedPage = state.page;
    let didFetch = false;
    const fetched = () => { didFetch = true; };
    try {
      let out;
      const options = { signal: activeController.signal };
      const nativeReplay = adapter.resumeVerifiedPage?.(replayResult, {
        tab: state.tab, page: state.page, query: state.query,
      });
      if (nativeReplay) { fetched(); out = nativeReplay; }
      else if (adapter.catalog) {
        const catalog = selectedCatalog();
        if (!catalog) {
          grid.replaceChildren();
          note.textContent = "هذه الإضافة لا تقدم كتالوجًا.";
          return;
        }
        state.tab = `${catalog.type}|${catalog.id}`;
        const values = state.catalogExtras[state.tab] ?? {};
        const extra = {};
        for (const x of catalog.extra ?? []) {
          if (x.isRequired && !supportsExtra(x)) {
            if (!append) grid.replaceChildren();
            note.textContent = `فلتر مطلوب غير مدعوم: ${extraLabel(x.name)}. لا يمكن تحميل هذا الكتالوج.`;
            return;
          }
          const value =
            x.name === "search"
              ? state.query
              : x.name === "skip"
                ? String(append ? (state.skip ?? 0) : 0)
                : values[x.name];
          if (x.isRequired && (value == null || value === "")) {
            if (!append) grid.replaceChildren();
            note.textContent = `اختر ${extraLabel(x.name)} أولًا لعرض هذا الكتالوج.`;
            return;
          }
          if (x.name === "skip") {
            if (append || x.isRequired)
              extra.skip = append ? (state.skip ?? 0) : 0;
          } else if (supportsExtra(x) && value) extra[x.name] = value;
        }
        out = {
          items: await adapter.catalog({
            type: catalog.type,
            id: catalog.id,
            extra,
            ...options,
          }),
        };
      } else if (
        (state.query || state.tab === "search") &&
        adapter.search &&
        (addon.capabilities ?? []).includes("search")
      ) {
        fetched();
        out = await adapter.search(state.query, state.page, options);
      } else if (searchOnly) {
        grid.replaceChildren();
        note.textContent = "هذا المصدر بلا صفحة رئيسية: اكتب اسم العمل للبحث فيه.";
        return;
      } else if (typeof adapter.section === "function" && /^(?:section:\d+|popular|latest)$/.test(state.tab))
        out = await tabFetch(state.tab, state.page, activeController.signal, fetched);
      else if (state.tab === "catalogue" && fullCatalogue)
        out = await tabFetch("catalogue", state.page, activeController.signal, fetched);
      else if (state.tab === "popular" && adapter.popular)
        out = await tabFetch("popular", state.page, activeController.signal, fetched);
      else if (adapter.home && (addon.capabilities ?? []).includes("home"))
        out = await tabFetch("home", state.page, activeController.signal, fetched);
      else {
        grid.replaceChildren();
        note.textContent = "اكتب اسم العمل للبحث في هذا المصدر.";
        return;
      }
      if (run !== generation || activeController.signal.aborted) return;
      const sent = out.mangas ?? out.items ?? (Array.isArray(out) ? out : []);
      // صفحة المصدر أو الكتالوج نفسه: ما في سجل العري لا يظهر فيها أيضًا
      // والمانجا: ما يصنّفه الموقع نفسه إباحيًا لا يظهر من أي مصدر (22 نوفمبر)، وبقية المصدر الآمن كما هي (المالك، 2 يناير 2027: «عادي آمن»)
      let items = kind === "manga" ? sent.filter((w) => !adultManga(w) && !ecchiManga(w)) : sent.filter((w) => !isNudeWork(w, { animated: kind === "anime" }));
      // الأغلفة تُطلب والفحص جارٍ، فتكون وصلت حين تُرسم البطاقات
      const viaEngine = Boolean(addon.sourceId && (addon.bundled || addon.protocol === "native") && (addon.contentTypes ?? []).includes("manga"));
      if (kind === "manga" && clean) {
        if (viaEngine) for (const w of items.slice(0, 12)) { const src = w.thumbnail ?? w.thumbnailUrl ?? w.poster; if (src) void nativeCover(src, addon.sourceId, { urgent: true }); }
        items = await clean(items, (gone) => { for (const w of gone) cards.get(w)?.remove(); });
        if (run !== generation || activeController.signal.aborted) return;
      }
      if (trackRequests && didFetch && addon.key) pulse?.record?.(addon.key, sent.length ? "ok" : "empty", {
        ms: performance.now() - started, items: sent.length, version: addon.version ?? null,
      });
      if (!append) {
        grid.replaceChildren();
        state.skip = 0;
      }
      state.skip = (state.skip ?? 0) + sent.length;
      const catalog = catalogs.find((c) => `${c.type}|${c.id}` === state.tab);
      more.hidden = !(
        out.hasNextPage ??
        out.hasNext ??
        (catalog?.extra?.some((x) => x.name === "skip") && sent.length > 0)
      );
      if (!append && items.length) {
        const seen = dominantKind(items, kind);
        if (seen !== kind) { kind = seen; paintKind(); }
      }
      // بطاقة «آخر التحديثات» نفسها: الغلاف كاملًا ثم الاسم، ورقم الفصل/الحلقة فقط إن ذكره المصدر
      for (const work of items) {
        const key = workKey(work);
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        const card = node("button", "up-card work-card"),
          art = node("span", "up-art"),
          title = node("b", "up-title", work.title ?? work.name ?? "عمل");
        card.type = "button";
        title.dir = "auto";
        cards.set(work, card);
        // الفتح قد يطول (تفاصيل وحلقات من الإضافة): البطاقة تُظهر أنها تعمل، ولا تُفتح مرتين
        card.onclick = async () => {
          if (card.dataset.opening) return;
          card.dataset.opening = "1";
          card.setAttribute("aria-busy", "true");
          state.scroll = globalThis.scrollY ?? state.scroll ?? 0;
          try { await onOpenWork(work, { addon, adapter, state }); }
          finally { delete card.dataset.opening; card.removeAttribute("aria-busy"); }
        };
        const imageState = (value, label) => {
          art.dataset.imageState = value;
          art.setAttribute("role", "img");
          art.setAttribute("aria-busy", String(value === "loading"));
          art.setAttribute("aria-label", label);
          art.title = label;
        };
        const imageFailed = () => {
          imageState("failed", "تعذّر تحميل الغلاف");
          art.replaceChildren(imageFallbackNode("—"));
        };
        const sourceImage = work.thumbnail ?? work.thumbnailUrl ?? work.poster;
        const paintImage = (image, official = false) => {
        if (image) {
          imageState("loading", "جارٍ تحميل الغلاف");
          art.style.position = "relative";
          art.append(imageLoadingNode());
          try {
            const img = node("img", "poster");
            const url = publicUrl(image).href;
            img.alt = "";
            img.loading = "lazy";
            img.referrerPolicy = "no-referrer";
            // Keep the placeholder in the host until the browser decodes the image.
            img.style.position = "absolute";
            img.style.inset = "0";
            img.style.opacity = "0";
            img.onload = () => {
              if (closed || !root.contains(art)) return;
              imageState("ready", `غلاف ${work.title ?? work.name ?? "العمل"}`);
              img.style.position = "";
              img.style.inset = "";
              img.style.opacity = "";
              art.replaceChildren(img);
            };
            // المتصفح لا يحمل جلسة تحقق المصدر: غلاف رُفض يُطلب مرة بالمحرك الأصلي، الذي يحملها لمضيف الموقع نفسه وحده
            const ownSource = !official && (addon.sourceId || addon.protocol === "stremio") ? addon.sourceId ?? `addon|${addon.key}` : null;
            let direct = true;
            img.onerror = () => {
              if (closed || !root.contains(art)) return;
              if (!direct || !ownSource) return imageFailed();
              direct = false;
              void nativeCover(url, ownSource, { section: "anime" }).then((local) => {
                if (closed || !root.contains(art)) return;
                if (local) img.src = local; else imageFailed();
              });
            };
            if (!official && addon.sourceId && (addon.bundled || addon.protocol === "native") && (addon.contentTypes ?? []).includes("manga")) {
              // Same source client, cookies, headers and persistent cover cache as the library.
              // A failed native request must stay in that pipeline (including verification).
              direct = false;
              // غلاف فشل في الدفعة الأولى (مهلة ست ثوانٍ وشبكة كاملة تُطلب معًا) يُعاد مرة بصبر قبل «—»: كان يبقى
              // فارغًا للأبد في صفحة المصدر وهو يظهر في Mihon (بلاغ المالك: أغلفة أغلب إضافات المانجا فارغة)
              void nativeCover(url, addon.sourceId, { urgent: true })
                .then((local) => local || (closed || !root.contains(art) ? null : nativeCover(url, addon.sourceId, { patient: true })))
                .then(local => {
                  if (closed || !root.contains(art)) return;
                  if (!local) return imageFailed();
                  img.src = local;
                  art.append(img);
                });
            } else {
              img.src = url;
              art.append(img);
            }
          } catch { imageFailed(); }
        } else {
          imageState("missing", "لا يوجد غلاف من المصدر");
          art.append(imageFallbackNode("—"));
        }
        };
        // الغلاف الرسمي (AniList/IMDb) للعمل الموجود هناك، وإلا غلاف المصدر. يُحسم مرة قبل الرسم: المعروف
        // فورًا، والمجهول ينتظر هويته قليلًا (هيكل بمقاسه) ثم يُرسم مرة واحدة؛ لا تبديل غلاف أمام العين.
        const officialKind = identityKind(work, addon);
        const known = officialKind ? knownSourceIdentity(work, addon) : null;
        const adopt = (identity) => {
          if (identity?.title) { title.textContent = identity.title; title.dir = "ltr"; }
          paintImage(identity?.poster ?? sourceImage, Boolean(identity?.poster));
        };
        if (!officialKind || known !== undefined) adopt(known);
        else {
          imageState("loading", "جارٍ تحميل الغلاف");
          art.append(imageLoadingNode());
          let settled = false;
          const settle = (identity) => {
            if (settled || closed || !root.contains(art)) return;
            settled = true;
            art.replaceChildren();
            adopt(identity);
          };
          void resolveSourceIdentity(work, addon).then(settle, () => settle(null));
          setTimeout(() => settle(null), 3000);
        }
        card.append(art, title);
        const unit = work.latestChapter ?? work.lastChapter ?? work.latestEpisode;
        if (unit) card.append(node("span", "up-unit", String(unit)));
        grid.append(card);
      }
      note.textContent = items.length
        ? ""
        : state.query
          ? `لا نتائج لـ«${state.query}» في ${addon.name}.`
          : state.tab === "catalogue" ? "الكتالوج استجاب بلا أعمال الآن."
          : state.tab === "home" ? "آخر التحديثات بلا أعمال الآن."
          : "المصدر استجاب بلا أعمال الآن.";
      failures = 0;
      waiting = null;
      autoMore = true;
      paintStatus();
      if (!append && !state.query) setTimeout(prefetchTabs, 400);
      return { ok: true };
    } catch (error) {
      // المصدر لا يقدّم «آخر التحديثات» (إضافات Aniyomi كثيرة): القسم يُحذف ويُفتح التالي بصمت، لا خطأ للمصدر كله
      if (run === generation && !activeController.signal.aborted && !append && !state.query && state.tab === "home"
        && /LATEST_UNSUPPORTED/.test(`${error?.code ?? ""} ${error?.message ?? ""}`) && choices.length > 1) {
        choices.splice(choices.findIndex(([tab]) => tab === "home"), 1);
        tabs.querySelector('[data-tab="home"]')?.remove();
        tabs.classList.toggle("is-single", choices.length < 2);
        state.tab = choices[0][0];
        paintFilters();
        pending = false;
        queueMicrotask(() => { if (!closed) void load(); });
        return;
      }
      if (run === generation && !activeController.signal.aborted) {
        if (append) {
          autoMore = false;
          if (previousPage != null) state.page = previousPage;
          more.hidden = false;
        }
        const challenge = isSourceChallenge(error);
        waiting = challenge ? { options: { append, previousPage }, page: requestedPage, host: error?.data?.verificationHost ?? error?.verificationHost ?? null } : null;
        if (trackRequests && didFetch && addon.key && error?.name !== "AbortError") pulse?.record?.(
          addon.key, challenge ? "verification" : "failed", {
            ms: performance.now() - started, error: error?.message, version: addon.version ?? null,
          },
        );
        if (replay) throw error;
        const text = String(error.message ?? "تعذر جلب المصدر").replace(/https?:\/\/[^\s]+/gi, "[رابط الخدمة]");
        paintStatus();
        if (challenge) {
          const box = node("div", "addon-source-error");
          box.append(node("b", null, "الموقع يطلب تحققًا قبل التصفح"));
          if (onVerify) {
            const verify = btn("تحقّق الآن", async () => {
              if (verifying) return;
              verify.disabled = true;
              verifying = true;
              paintStatus();
              let resumed = false;
              const resume = async (result) => {
                if (closed || run !== generation) return { ok: false, cancelled: true };
                resumed = true;
                state.page = requestedPage;
                return load({ append, previousPage, replay: true, replayResult: result });
              };
              const out = await Promise.resolve().then(() => onVerify(error, resume)).catch(() => ({ ok: false }));
              verifying = false;
              if (closed) return;
              paintStatus();
              if (out?.ok && !resumed && run === generation) {
                state.page = requestedPage;
                void load({ append, previousPage });
              } else if (!out?.ok && (run === generation || resumed && run + 1 === generation)) {
                verify.disabled = false;
                if (!append) grid.replaceChildren(box);
                else if (!box.isConnected) grid.after(box);
                note.textContent = out?.error || "لم يكتمل التحقق. يمكنك المحاولة من جديد.";
                // محجوب على هذه الشبكة: التحقق لا يُفتح مهما ضُغط؛ بعد تغيير الشبكة يعود الطلب نفسه
                if (out?.reason === "network_blocked") verify.replaceWith(btn("أعد المحاولة", () => {
                  state.page = requestedPage;
                  void load({ append, previousPage });
                }, "btn btn-primary"));
              }
            }, "btn btn-primary");
            box.append(node("p", null, "أكمل التحقق في صفحة الموقع، ثم نعيد الطلب هنا."), verify);
          } else box.append(node("p", null, "التحقق لهذا الموقع متاح داخل التطبيق عند دعمه."));
          if (append) { more.hidden = true; note.textContent = ""; grid.after(box); }
          else { grid.replaceChildren(box); note.textContent = ""; }
          return;
        }
        if (append) note.textContent = text;
        else {
          failures++;
          const box = node("div", "addon-source-error");
          box.append(
            node("b", null, failures > 1 ? "المصدر لا يستجيب الآن" : "تعذّر الجلب؛ نعيد المحاولة…"),
            node("p", null, text),
            btn("أعد المحاولة", () => { failures = 0; void load(); }, "btn btn-primary"),
          );
          grid.replaceChildren(box);
          note.textContent = "";
          if (failures === 1) retryTimer = setTimeout(() => { retryTimer = null; void load(); }, 2500);
        }
      }
    } finally {
      if (run === generation) {
        pending = false;
        more.disabled = false;
        paintStatus();
      }
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    state.query = input.value.trim();
    state.page = 1;
    state.skip = 0;
    if (!adapter.catalog) state.tab = "search";
    void load();
  };
  const stopLoading = () => {
    clearTimeout(retryTimer);
    retryTimer = null;
    io?.disconnect();
    generation++;
    controller?.abort();
    pending = false;
  };
  const siteHosts = () => [waiting?.host, ...[addon.homepage, addon.domain, ...(addon.domains ?? [])].map((value) => {
    try { return new URL(/^https?:/i.test(value) ? value : `https://${value}`).hostname; } catch { return null; }
  })].filter(Boolean);
  const stopWaiting = onSourceVerified((event) => {
    if (closed || verifying || !waiting || !verificationCovers(event, { sourceId: addon.sourceId, hosts: siteHosts() })) return;
    const again = waiting;
    waiting = null;
    state.page = again.page;
    void load(again.options);
  });
  root.close = () => {
    stopWaiting();
    closed = true;
    stopLoading();
  };
  root.reload = load;
  root.pause = () => {
    if (pending) resumeLoad = activeLoad;
    state.scroll = globalThis.scrollY ?? state.scroll ?? 0;
    stopLoading();
  };
  root.resume = () => {
    closed = false;
    io?.observe(more);
    if (resumeLoad) {
      const options = resumeLoad; resumeLoad = null; void load(options);
    } else if (!grid.children.length) void load();
    globalThis.requestAnimationFrame?.(() =>
      globalThis.scrollTo?.({ top: state.scroll ?? 0, behavior: "instant" }),
    );
  };
  const start = () => { if (closed) return; paintFilters(); void load(); };
  if (sectionsReady) void sectionsReady.then(start);
  else start();
  return root;
}
