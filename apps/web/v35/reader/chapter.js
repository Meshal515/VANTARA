// Extracted from reader.js (openSmartReader) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { isChapterRead, positionFor, progressFor } from '../reading.js';
import { sourceRank } from '../works.js';
import { PRIORITY, chapterLabel, chapterShort, neighbors, nextChapterPlan, readRatio } from '../reader-core.js';
import { readNetwork } from '../../lib/netpolicy.js';
import { packs } from '../../lib/lettering.js';

const CLOCKS_MS = 60_000;
/**
 * قرأ أبعد من موضع هذا الجهاز، على جهاز آخر وبعده: حسابه أصدق. الشرطان معًا: تقدّم الحساب لا ينقص أبدًا، فمن يعيد
 * قراءة فصل أنهاه نسبته في الحساب كاملة وموضعه هنا أحدث منها، ويرجع إلى صفحته هنا. والدقيقة لفرق الساعات بين الجهازين.
 */
export const readElsewhere = (local, account) =>
  (account?.ratio ?? 0) > (local?.ratio ?? 0) + 0.02 && (Number(account?.updated_at) || 0) > (Number(local?.at) || 0) + CLOCKS_MS;

export function createReaderChapter($ctx) {
  const { MAX_CACHED_IMAGES, chapterId, closeSheet, ctx, deps, el, engine, exit, imageKey, labelOf, nextOf, openChapter, openSheet, openSourceSheet, otherSources, reach, readerTogetherSection, ref, reportScroll, scheduler, scrollToFrame, sequence, settings, sharedPages, sheetItem, sync, tickActive, toast } = $ctx;
  // live: POS_KEY, autoAlternates, fingerDown, followResize, keyOf, nativeAnchoring, observer, q, root, scroll, segSeq, settleTimer, stallRecorder, tl

  /** اسم الحزمة كما يسميها الخطّاط. */
  const packLabel = (p) => (p ? `${p.name}: ${p.hint}` : '');

  const nav = () => neighbors(reach(readerTogetherSection().state.row), readerTogetherSection().state.row);

  const sameRow = (a, b) => a === b || (a && b && chapterId(a) === chapterId(b));

  function openChapters() {
    openSheet((body) => {
      body.classList.add('rd-chapter-sheet');
      const head = el('div', 'rd-chapter-sheet__head');
      head.append(el('h3', null, 'الفصول'), el('span', null, String(sequence.length)));
      const list = el('div', 'rd-chapter-sheet__list');
      const currentId = chapterId(readerTogetherSection().state.row);
      let current = null;
      for (const row of sequence) {
        const b = el('button', 'rd-chapter-choice');
        b.type = 'button';
        const active = chapterId(row) === currentId;
        if (active) {
          b.classList.add('is-current');
          b.setAttribute('aria-current', 'true');
          current = b;
        }
        b.append(el('span', 'rd-chapter-choice__number', chapterLabel(row)));
        // RD4: «مقروء» كما في صفحة العمل (عبر كل مراجع العمل، المرحلة 1)
        if (!active && isChapterRead(sync, ref, $ctx.keyOf(row))) {
          b.classList.add('is-read');
          const seen = el('span', 'rd-chapter-read');
          seen.innerHTML = glyph('check', { size: 16 });
          seen.setAttribute('aria-label', 'مقروء');
          b.append(seen);
        }
        // محمّل على الجهاز: يُقرأ بلا إنترنت
        if (engine.hasLocal?.(row.sourceId, row.chapter)) { const mark = el('span', 'rd-chapter-local'); mark.innerHTML = glyph('downloaded', { size: 16 }); mark.setAttribute('aria-label', 'على الجهاز'); b.append(mark); }
        if (row.label) b.append(el('span', 'rd-chapter-choice__title', row.label));
        b.onclick = () => {
          closeSheet();
          if (!active) void openChapter(row, { startAt: 0 });
        };
        list.append(b);
      }
      body.append(head, list);
      requestAnimationFrame(() => current?.scrollIntoView({ block: 'center', behavior: 'instant' }));
      return () => body.classList.remove('rd-chapter-sheet');
    });
  }

  const pagesOf = (row) => sharedPages(engine, row);

  // ‹2› stateful statements in between stay in reader.js
  /**
   * صفحات الفصل، ومن مصدر آخر تلقائيًا إن تعذّر مصدره: المستخدم لا يختار
   * بديلًا بيده. نفس الفصل (بالرقم) من المصادر الأخرى بترتيبها.
   * @returns {Promise<{ row: object, pages: object[] }>}
   */
  async function pagesFor(row) {
    try {
      return { row, pages: await pagesOf(row) };
    } catch (error) {
      // اخترت مصدرًا بنفسك؟ فصوله من عنده أو خطأٌ صريح، لا بديل صامت
      for (const alt of ctx.sourceLocked ? [] : $ctx.autoAlternates(row)) {
        try {
          return { row: alt, pages: await pagesOf(alt) };
        } catch {
          // التالي
        }
      }
      throw error;
    }
  }

  /**
   * من أين يُكمَل الفصل حين تفتحه بنفسك.
   *
   * رقم الصفحة يخصّ مصدرًا بعينه: الفصل ٧٠ عند المصدر العربي ٣٣ صفحة وعند
   * الإنجليزي ٧٠، ورقمٌ من هذا لا يعني شيئًا عند ذاك. فالموضع الدقيق يُحفظ
   * على الجهاز مع مصدره وعدد صفحاته (`POS_KEY`)، ويُستعمل حين يطابق المصدر
   * والعدد. وإلا فالتقدم المتزامن (نسبة لا رقم) يعطي موضعًا تقريبيًا بنسبة
   * ما قُرئ. فصلٌ أنهيته يبدأ من أوله.
   */
  function savedPage(row, pageCount) {
    const key = $ctx.keyOf(row);
    // بكل مراجع العمل (المرحلة 1، RD6): موضع حُفظ قبل تغيّر مفتاح البطاقة لا يضيع
    const local = positionFor(readPositions(), ref, key), account = progressFor(sync, ref, key);
    if (local && !readElsewhere(local, account) && local.sourceId === row.sourceId && local.pages === pageCount) {
      return local.ratio >= 0.98 ? 0 : Math.min(pageCount - 1, Math.max(0, Math.floor(local.page)));
    }
    // والمفتاح القديم للفصل العشري (ذيل Float قبل #323 U-28)
    const saved = account;
    if (!saved || (saved.ratio ?? 0) >= 0.98 || !(saved.ratio > 0)) return 0;
    return Math.min(pageCount - 1, Math.max(0, Math.floor(saved.ratio * pageCount) - 1));
  }

  // ‹3› stateful statements in between stay in reader.js
  function readPositions() {
    try {
      return JSON.parse(localStorage.getItem($ctx.POS_KEY) ?? '{}') ?? {};
    } catch {
      return {};
    }
  }

  // يُكتب الموضع حين يتغير فقط، ووقت القراءة (pageMs) كل 30 ثانية على الأكثر (#323 U-08): المؤقت كل 5 ثوانٍ
  // كان يقرأ ويكتب الخريطة كاملة (~250 KB) لكل فصل محمّل حتى بلا حركة.
  const POSITION_REFRESH_MS = 30_000;

  function writePosition(seg) {
    const sig = `${seg.current}|${readRatio(seg.furthest, seg.pages.length)}|${seg.pages.length}`;
    const now = Date.now();
    if (seg.positionSig === sig && now - (seg.positionAt ?? 0) < POSITION_REFRESH_MS) return;
    try {
      const all = readPositions();
      all[$ctx.keyOf(seg.row)] = { sourceId: seg.row.sourceId, pages: seg.pages.length, page: seg.current, ratio: readRatio(seg.furthest, seg.pages.length), pageMs: seg.pageMs, at: Date.now() };
      const keys = Object.keys(all);
      if (keys.length > 400) for (const k of keys.sort((a, b) => (all[a].at ?? 0) - (all[b].at ?? 0)).slice(0, keys.length - 400)) delete all[k];
      localStorage.setItem($ctx.POS_KEY, JSON.stringify(all));
      // بعد الحفظ: تخزين رفض مرة يُعاد بعد ثوانٍ، لا بعد نصف دقيقة
      seg.positionSig = sig;
      seg.positionAt = now;
    } catch {
      // تفضيل لا حقيقة
    }
  }

  // ‹4› stateful statements in between stay in reader.js
  /** العنوان في الشريط والحضور: مجرد فتح الفصل لا يضيفه لآخر المشاهدات. */
  function announce(row) {
    $ctx.q('rdWork').textContent = ctx.title;
    $ctx.q('rdChapter').textContent = [chapterLabel(row), row.label].filter(Boolean).join(' · ');
    const { prev, next } = neighbors(reach(row), row);
    $ctx.root.querySelector('.rd-prev').disabled = !prev;
    $ctx.root.querySelector('.rd-next').disabled = !next;
    const number = Number.isFinite(row.number) && row.number >= 0 ? row.number : null;
    deps.setReading?.({ seriesTitle: ctx.title, chapterLabel: chapterLabel(row), chapterNumber: number });
  }

  function makeSegment(row, pages) {
    const saved = readPositions()[$ctx.keyOf(row)];
    const pageMs = saved?.sourceId === row.sourceId && saved.pages === pages.length ? { ...saved.pageMs } : {};
    const seg = {
      id: ++$ctx.segSeq,
      row,
      pages,
      slots: [],
      current: 0,
      furthest: 0,
      marked: isChapterRead(sync, ref, $ctx.keyOf(row)),
      historyRecorded: false,
      completed: false,
      preloaded: null,
      activeMs: 0,
      pageMs,
      requested: false,
      next: null,
      nextError: null,
      el: el('div', 'rd-chapter'),
      end: null,
    };
    seg.el.dataset.seg = String(seg.id);
    seg.slots = pages.map((page, index) => {
      const frame = el('div', 'rd-page');
      frame.dataset.index = String(index);
      frame.dataset.seg = String(seg.id);
      // «صفحتان معًا»: الغلاف وحده، ثم أول كل صفحتين. صفحة بلا أخت تأخذ الشاشة
      frame.dataset.side = index === 0 || (index % 2 === 1 && index === pages.length - 1) ? 'one' : index % 2 ? 'lead' : 'mate';
      frame.setAttribute('aria-label', `${chapterLabel(row)} — صفحة ${index + 1} من ${pages.length}`);
      frame.append(el('div', 'skeleton'));
      seg.el.append(frame);
      $ctx.followResize?.observe(frame);
      return { page, frame, loaded: false };
    });
    seg.frames = seg.slots.map(s => s.frame);
    seg.end = el('section', 'rd-end');
    seg.el.append(seg.end);
    paintBoundary(seg);
    $ctx.tl.attach(seg);
    return seg;
  }

  /** كل صفحات الفصل في الطابور: ما تبدأ منه، ثم ما يليه، ثم البقية. */
  function requestSegment(seg, start = 0, priority = null) {
    seg.slots.forEach((_, i) => {
      const p = priority ?? (i === start ? PRIORITY.VISIBLE : i > start && i <= start + 3 ? PRIORITY.NEAR : PRIORITY.CHAPTER);
      void loadSlot(seg, i, p);
    });
    if (priority === null) seg.requested = true;
  }

  /**
   * زرّ الترجمة: واحد في الشريط العلوي (لا زرّ عائم — كان يحجب الصفحة ويكرّر
   * الشريط). يظهر فقط حين الترجمة مفعّلة من الإعدادات وفي فصل يحتاجها
   * (إنجليزي)، ويقول حالته: «عربي» وهي شغّالة، «ترجم» وهي موقفة.
   */
  function syncTranslateButtons() {
    const needs = Boolean(readerTogetherSection().state.row) && $ctx.tl.needs(readerTogetherSection().state.row) && $ctx.tl.enabled();
    const on = $ctx.tl.isOn();
    const b = $ctx.q('rdTlBtn');
    b.hidden = !needs;
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', on ? 'الترجمة العربية شغّالة — اضغط لعرض الأصل' : 'ترجم هذا العمل للعربي');
    b.querySelector('span').textContent = on ? 'عربي' : 'ترجم';
  }

  /** «ترجم»: تختار ذكية أو سريعة (المختار مسبقًا من الإعدادات)، أو تعرض الأصل. */
  function openTranslateChoice() {
    if (!$ctx.tl.enabled()) return;
    const on = $ctx.tl.isOn();
    const speed = $ctx.tl.speed();
    openSheet((body) => {
      body.append(el('h3', null, 'الترجمة العربية'));
      const pick = (value) => () => {
        closeSheet();
        $ctx.tl.start(readerTogetherSection().segs, readerTogetherSection().state.seg, value);
        syncTranslateButtons();
      };
      body.append(sheetItem('spark', 'ذكية', pick('smart'), { pressed: on ? speed === 'smart' : undefined, trail: 'الأدق، وتأخذ ثواني أكثر' }));
      body.append(sheetItem('flame', 'سريعة', pick('fast'), { pressed: on ? speed === 'fast' : undefined, trail: 'أسرع، وأحيانًا تغلط' }));
      // خطوط العمل: ما اخترته له، وإلا ما يناسب طابعه. التغيير يعيد رسم المترجَم ولا يعيد ترجمته
      if (on) {
        const now = $ctx.tl.pack();
        body.append(sheetItem('edit', 'خط الترجمة', () => {
          openSheet((list) => {
            list.append(el('h3', null, 'خط الترجمة لهذا العمل'));
            for (const p of packs) list.append(sheetItem('edit', packLabel(p), () => { closeSheet(); $ctx.tl.setPack(readerTogetherSection().segs, readerTogetherSection().state.seg, p.id); }, { pressed: p.id === now }));
          });
        }, { trail: packLabel(packs.find((p) => p.id === now)) }));
      }
      if (on) {
        body.append(
          sheetItem('eye', 'اعرض الأصل', () => {
            closeSheet();
            $ctx.tl.toggle(readerTogetherSection().segs, readerTogetherSection().state.seg);
            syncTranslateButtons();
          }),
        );
      }
    });
  }

  // ‹5› stateful statements in between stay in reader.js
  /**
   * الفصل التالي يُلحق تحت هذا مباشرة: قائمة صفحاته الآن، وصوره حسب الشبكة
   * وإعدادك وبأولوية لا تنافس ما تقرؤه. التمرير يدخل فيه بلا زرّ.
   */
  function appendNext(seg) {
    const { next, skipped } = nextOf(seg.row);
    // لا إلحاق صامت لفصل بعيد: فصول تُخطّت (غير محمّلة بلا اتصال) = زر صريح في حد الفصل لا تمرير
    if (!next || skipped || seg.next || seg.appending) return;
    const plan = nextChapterPlan({ mode: settings.prefetch, network: readNetwork() });
    seg.appending = true;
    seg.nextError = null;
    paintBoundary(seg);
    const token = readerTogetherSection().state.token;
    pagesFor(next)
      .then(({ row: used, pages }) => {
        if (token !== readerTogetherSection().state.token || !readerTogetherSection().segs.includes(seg)) return;
        const nseg = makeSegment(used, pages);
        seg.next = nseg;
        readerTogetherSection().segs.splice(readerTogetherSection().segs.indexOf(seg) + 1, 0, nseg);
        seg.el.after(nseg.el);
        $ctx.stallRecorder?.note('append', `${chapterLabel(used)} (${pages.length} صفحة)`);
        for (const s of nseg.slots) $ctx.observer?.observe(s.frame);
        const count = plan.pageList ? Math.min(pages.length, plan.images) : 0;
        for (let i = 0; i < count; i++) void loadSlot(nseg, i, PRIORITY.NEXT_CHAPTER);
        scheduler.trim(MAX_CACHED_IMAGES);
        paintBoundary(seg);
      })
      .catch((error) => {
        if (token !== readerTogetherSection().state.token) return;
        seg.nextError = error;
        paintBoundary(seg);
      })
      .finally(() => {
        seg.appending = false;
      });
  }

  /**
   * ثلاثة فصول قبلك تكفي للرجوع بالتمرير. الأقدم يُترك (صوره تبقى في الطابور
   * فرجوعك إليه بالزرّ سريع)، والتمرير يثبت على ما أمامك.
   */
  function trimSegments() {
    const at = readerTogetherSection().segs.indexOf(readerTogetherSection().state.seg);
    while (at > 3 && readerTogetherSection().segs.indexOf(readerTogetherSection().state.seg) > 3) {
      const old = readerTogetherSection().segs.shift();
      const anchor = readerTogetherSection().state.seg.slots[readerTogetherSection().state.seg.current]?.frame;
      const before = anchor?.getBoundingClientRect().top ?? 0;
      for (const sl of old.slots) { $ctx.observer?.unobserve(sl.frame); $ctx.followResize?.unobserve(sl.frame); }
      old.el.remove();
      const after = anchor?.getBoundingClientRect().top ?? 0;
      if (settings.mode !== 'paged' && Math.abs(after - before) > 1) $ctx.scroll.scrollTop += after - before;
    }
  }

  function segById(id) {
    return readerTogetherSection().segs.find((x) => x.id === Number(id)) ?? null;
  }

  function loadingBlock() {
    const d = el('div', 'rd-loading');
    d.setAttribute('aria-busy', 'true');
    d.innerHTML = '<span class="rd-spinner"></span>';
    d.append(el('span', null, 'جارٍ فتح الفصل'));
    return d;
  }

  function chapterError(row, error) {
    const d = el('div', 'rd-error');
    d.innerHTML = `<div class="empty-art">${glyph('offline')}</div>`;
    d.append(el('h3', null, 'تعذّر فتح الفصل'));
    d.append(el('p', null, readableError(error)));
    const actions = el('div', 'rd-error-actions');
    const retry = el('button', 'btn btn-primary');
    retry.type = 'button';
    retry.innerHTML = `${glyph('refresh')}<span>أعد المحاولة</span>`;
    retry.onclick = () => void openChapter(row);
    actions.append(retry);
    if (otherSources(row).length) {
      const change = el('button', 'btn btn-secondary');
      change.type = 'button';
      change.innerHTML = `${glyph('layers')}<span>مصدر آخر</span>`;
      change.onclick = openSourceSheet;
      actions.append(change);
    }
    d.append(actions);
    return d;
  }

  function readableError(error) {
    const text = String(error?.message ?? error ?? '');
    const http = text.match(/HTTP (\d{3})/);
    if (http) return `المصدر ردّ بخطأ (HTTP ${http[1]}).`;
    if (/timeout|timed out/i.test(text)) return 'المصدر تأخّر في الرد.';
    if (/Unable to resolve|UnknownHost|network/i.test(text)) return 'لا اتصال بالإنترنت، أو المصدر لا يستجيب.';
    return text.slice(0, 140) || 'خطأ من المصدر.';
  }

  /**
   * صفحة واحدة = تحميل واحد: التمرير والفصل التالي والمراقب يطلبونها معًا. كان كل نداء يفكّها ويضعها وحده، وفشلٌ
   * متأخر من أحدها يستبدل صفحة عُرضت ببطاقة خطأ. النداء الثاني يرفع أولويتها فقط وينتظر الأول.
   */
  function loadSlot(seg, index, priority) {
    const slot = seg.slots[index];
    if (!slot || slot.loaded) return Promise.resolve();
    slot.priority = Math.min(slot.priority ?? priority, priority);
    if (slot.loading) {
      scheduler.bump(imageKey(seg.row, index), priority);
      return slot.loading;
    }
    const mine = fetchSlot(seg, index, priority).finally(() => { if (slot.loading === mine) slot.loading = null; });
    slot.loading = mine;
    return mine;
  }

  async function fetchSlot(seg, index, priority) {
    const slot = seg.slots[index];
    if (!slot || slot.loaded) return;
    const row = seg.row;
    const token = readerTogetherSection().state.token;
    try {
      const asked = performance.now();
      const src = await scheduler.request(imageKey(row, index), { sourceId: row.sourceId, page: slot.page }, priority);
      if (token !== readerTogetherSection().state.token) return;
      slot.waitMs = performance.now() - asked;
      await placeImage(slot, src);
      // فُتح فصل آخر أثناء فك الصورة: لا ترجمة لما غادرته
      if (token !== readerTogetherSection().state.token) return;
      $ctx.tl.onImage(seg, index);
    } catch (error) {
      if (error?.cancelled || token !== readerTogetherSection().state.token) return;
      // نتيجة الجلب نجحت والعرض فشل: الإعادة تجلب من جديد لا الرابط الميت نفسه
      scheduler.forget(imageKey(row, index));
      // مرة ثانية بهدوء: انقطاعٌ لحظي لا يستحق رسالة
      if (!slot.retried) {
        slot.retried = true;
        await new Promise((r) => setTimeout(r, 900));
        if (token !== readerTogetherSection().state.token) return;
        return fetchSlot(seg, index, slot.priority);
      }
      // الموقع يحدّ الطلبات أو ردّ بصفحة حجب بدل الصورة (القارئ يطلب عدة صفحات معًا، والتنزيل واحدة واحدة فينجح):
      // مهلة أطول مرة واحدة قبل الحكم بالفشل
      if (!slot.retriedSlow && ['SITE_NOT_IMAGE', 'SITE_HTTP_429', 'HOST_COOLING', 'SITE_TIMEOUT', 'SITE_NETWORK'].includes(error?.code)) {
        slot.retriedSlow = true;
        await new Promise((r) => setTimeout(r, 2500 + Math.random() * 1500));
        if (token !== readerTogetherSection().state.token) return;
        return fetchSlot(seg, index, slot.priority);
      }
      // المصدر نفسه لا يعطي الصفحة (تحدّي Cloudflare على خادم صوره مثلًا): نفس الصفحة من مصدر ثانٍ
      // في مكانها. كان يُعاد فتح الفصل كله من المصدر الثاني: تُحذف الفصول السابقة ويرجع التمرير للأعلى،
      // فيبدو القارئ وكأنه «طرد» القارئ وهو ينزل للفصل التالي (بلاغ المالك).
      if (await pageFromOtherSource(seg, index, token)) return;
      if (token !== readerTogetherSection().state.token) return;
      slot.frame.replaceChildren(pageError(seg, index, error));
      slot.frame.classList.add('rd-page--error');
    }
  }

  /**
   * صفحة واحدة من مصدر آخر عنده نفس الفصل بنفس عدد الصفحات (فالرقم يعني الصفحة نفسها)، توضع في إطارها
   * دون إعادة فتح شيء: موضعك وما فوقك وما تحتك كما هو. مصدرٌ اخترته بنفسك لا يُستبدل.
   */
  async function pageFromOtherSource(seg, index, token) {
    if (ctx.sourceLocked) return false;
    const alts = $ctx.autoAlternates(seg.row).sort((a, b) => sourceRank(a.sourceId) - sourceRank(b.sourceId));
    for (const alt of alts) {
      try {
        const pages = await pagesOf(alt);
        if (token !== readerTogetherSection().state.token) return false;
        if (pages.length !== seg.pages.length) continue;
        const src = await scheduler.request(imageKey(alt, index), { sourceId: alt.sourceId, page: pages[index] }, seg.slots[index].priority ?? PRIORITY.VISIBLE);
        if (token !== readerTogetherSection().state.token) return false;
        await placeImage(seg.slots[index], src);
        // الترجمة تقرأ الصورة المعروضة نفسها، لا الصفحة التي فشلت من مصدرها
        seg.slots[index].from = { row: alt, page: pages[index] };
        $ctx.tl.onImage(seg, index);
        return true;
      } catch (error) {
        if (error?.cancelled) return false;
        scheduler.forget(imageKey(alt, index));
      }
    }
    return false;
  }

  /**
   * صفحةٌ أو فصلٌ ما يتحمّل من مصدره: ننتقل للمصدر التالي بالأولوية ممن عنده
   * نفس الفصل، مرة لكل مصدر (لا ذهاب وإياب)، ونكمل من نفس الصفحة.
   */
  const badSources = new Map();

  function switchSource(seg, index) {
    // اخترت مصدرًا بنفسك؟ لا نبدّله عليك؛ الخطأ يُعرض وفيه زرّ التبديل إن أردت
    if (ctx.sourceLocked) return false;
    const row = seg.row;
    const key = String(row.number);
    const bad = badSources.get(key) ?? new Set();
    bad.add(row.sourceId);
    badSources.set(key, bad);
    const next = $ctx.autoAlternates(row)
      .filter((r) => !bad.has(r.sourceId))
      .sort((a, b) => sourceRank(a.sourceId) - sourceRank(b.sourceId))[0];
    if (!next) return false;
    toast(`لم تُحمّل الصفحة من المصدر، فأكملنا من ${labelOf(next) ?? 'مصدر آخر'}`);
    void openChapter(next, { startAt: index });
    return true;
  }

  // ‹6› stateful statements in between stay in reader.js
  // والتعويض لا يُكتب والإصبع أو الزخم يحرّك الصفحة: كتابة scrollTop أثناءهما توقف زخم سفاري وتقفز الصفحة
  // («يمشي سلس ثم يوقف جزء من الثانية ويكمل بقفزة»). صفحة فوقك اكتملت وأنت تمرّر تبقى بمقاسها المؤقت
  // حتى يهدأ التمرير، ثم توضع بالتعويض نفسه وأنت ثابت فلا ترى شيئًا.
  const SCROLL_SETTLE_MS = 160;

  let scrollMoving = false;

  // ‹7› stateful statements in between stay in reader.js
  const heldAbove = [];

  function scrollActivity() {
    scrollMoving = true;
    clearTimeout($ctx.settleTimer);
    $ctx.settleTimer = setTimeout(() => {
      scrollMoving = false;
      if (!$ctx.fingerDown) {
        for (const held of heldAbove.splice(0)) {
          held.resolve(holdReadingPlace(held.frame, held.change));
        }
      }
    }, SCROLL_SETTLE_MS);
  }

  function holdReadingPlace(frame, change) {
    // إطار خارج الصفحة (فصل قُلّم أو لم يُركّب بعد): توضع بلا حساب تمرير. كانت تُعدّ محمّلة وهي لم توضع
    if (!frame?.isConnected) return change();
    if ($ctx.nativeAnchoring || settings.mode === 'paged') return change();
    const top = $ctx.scroll.getBoundingClientRect().top;
    const before = frame.getBoundingClientRect();
    if (before.bottom > top + 1) return change(); // في الشاشة أو تحتها: لا يزيح ما تقرؤه
    if (scrollMoving || $ctx.fingerDown) return new Promise((resolve) => heldAbove.push({ frame, change, resolve }));
    change();
    const delta = frame.getBoundingClientRect().height - before.height;
    if (Math.abs(delta) > 0.5) $ctx.scroll.scrollTop += delta;
  }

  /** الصورة تُفكّ قبل أن توضع: الإطار يأخذ مقاسها الحقيقي دفعةً واحدة. */
  async function placeImage(slot, src) {
    const img = new Image();
    img.decoding = 'async';
    img.alt = '';
    img.draggable = false;
    img.src = src;
    const decodeFrom = performance.now();
    try {
      await img.decode();
    } catch {
      // فكٌّ فاشل لصورة سليمة يحدث مع بعض الصيغ؛ onerror هو الحكم
      await new Promise((resolve, reject) => {
        if (img.complete && img.naturalWidth) return resolve();
        // اكتملت بلا مقاس: تالفة، وحدث الخطأ فات قبل أن نستمع له. كانت الصفحة تنتظره للأبد بلا رسالة ولا إعادة
        if (img.complete) return reject(new Error('الصورة تالفة'));
        // ولا حدث إطلاقًا (محرك صور معلّق): لا انتظار بلا نهاية
        const late = setTimeout(() => reject(new Error('timeout: الصورة لم تُعرض')), 20_000);
        img.addEventListener?.('load', () => clearTimeout(late), { once: true });
        img.onload = resolve;
        img.onerror = () => reject(new Error('الصورة تالفة'));
      });
    }
    const decodeMs = performance.now() - decodeFrom;
    await holdReadingPlace(slot.frame, () => {
      if (img.naturalWidth && img.naturalHeight) {
        slot.frame.style.aspectRatio = `${img.naturalWidth} / ${img.naturalHeight}`;
      }
      slot.frame.classList.remove('rd-page--error');
      slot.frame.replaceChildren(img);
    });
    if ($ctx.stallRecorder) {
      const index = Number(slot.frame.dataset.index);
      const here = String(readerTogetherSection().state.seg?.id) === slot.frame.dataset.seg;
      const away = here ? index - (readerTogetherSection().state.current ?? 0) : null;
      $ctx.stallRecorder.note('img', `p${index + 1} (${away === null ? 'فصل آخر' : `${away >= 0 ? '+' : ''}${away} من موضعك`}) ${img.naturalWidth}×${img.naturalHeight} انتظار ${Math.round(slot.waitMs ?? 0)}ms فكّ ${Math.round(decodeMs)}ms`);
    }
    tickActive();
    slot.loaded = true;
    reportScroll();
    tickActive();
    slot.src = src;
  }

  function pageError(seg, index, error) {
    const box = el('div', 'rd-page-error');
    box.innerHTML = glyph('image');
    box.append(el('span', null, `لم تُحمّل الصفحة ${index + 1}`));
    box.append(el('small', null, readableError(error)));
    const retry = el('button', 'btn btn-secondary');
    retry.type = 'button';
    retry.innerHTML = `${glyph('refresh')}<span>أعد</span>`;
    retry.onclick = (e) => {
      e.stopPropagation();
      const slot = seg.slots[index];
      if (slot) {
        slot.retried = false;
        slot.retriedSlow = false;
        slot.frame.replaceChildren(el('div', 'skeleton'));
      }
      void loadSlot(seg, index, PRIORITY.VISIBLE);
    };
    box.append(retry);
    return box;
  }

  /**
   * الحدّ بين فصلين: شريط واحد بارتفاع ثابت، لا شاشة. «انتهى الفصل 620» ثم
   * «الفصل التالي 621» — والتمرير يكمل فيه مباشرة، واللمس يقفز إليه.
   *
   * يُرسم من حالة الفصل التالي نفسها: يُجهَّز، جاهز، تعذّر (مع إعادة)، أو لا
   * شيء بعده — وعندها وحدها يقول «وصلت إلى آخر فصل متاح حاليًا».
   */
  function paintBoundary(seg) {
    const { next, skipped } = nextOf(seg.row);
    const end = seg.end;
    end.replaceChildren();
    end.classList.toggle('rd-end--last', !next);
    end.setAttribute('aria-label', next ? `نهاية ${chapterLabel(seg.row)}، التالي ${chapterLabel(next)}` : 'آخر فصل متاح');
    const done = el('p', 'rd-end-done');
    done.innerHTML = glyph('check', { size: 16 });
    done.append(document.createTextNode('انتهى '), el('bdi', null, chapterLabel(seg.row)));
    end.append(done);
    if (!next) {
      end.append(el('strong', 'rd-end-last', 'وصلت إلى آخر فصل متاح حاليًا'));
      const back = el('button', 'btn btn-secondary rd-end-back');
      back.type = 'button';
      back.innerHTML = `${glyph('back')}<span>صفحة العمل</span>`;
      back.onclick = (e) => {
        e.stopPropagation();
        exit();
      };
      end.append(back);
      return;
    }
    if (skipped) end.append(el('p', 'rd-end-state', `${chapterLabel(skipped)} غير محمّل على الجهاز`));
    const go = el('button', 'rd-end-next');
    go.type = 'button';
    go.append(el('span', 'rd-end-kicker', skipped ? 'التالي المحمّل' : 'الفصل التالي'));
    const no = el('bdi', 'rd-end-no', chapterShort(next));
    go.append(no);
    const name = next.chapter?.name?.trim();
    if (name && name !== chapterLabel(next) && !/^\s*(ال)?فصل\s*[\d.]+\s*$/.test(name)) go.append(el('bdi', 'rd-end-name', name));
    if (seg.nextError) {
      go.append(el('span', 'rd-end-state rd-end-state--error', 'لم يجهز. المس لإعادة المحاولة'));
    } else if (!seg.next && !skipped) {
      const wait = el('span', 'rd-end-state');
      wait.append(el('i', 'rd-spinner rd-spinner--sm'), document.createTextNode('يتجهّز…'));
      go.append(wait);
    }
    go.setAttribute('aria-label', `افتح ${chapterLabel(next)}`);
    go.onclick = (e) => {
      e.stopPropagation();
      if (seg.nextError) return void appendNext(seg);
      goNext(seg);
    };
    end.append(go);
  }

  /** «التالي» باللمس: إلى أول صفحته إن كان تحتك، وإلا يُفتح من الصفر. */
  function goNext(seg = readerTogetherSection().state.seg) {
    if (!seg) return;
    const { next, skipped } = nextOf(seg.row);
    if (!next) return;
    if (skipped) toast(`${chapterLabel(skipped)} غير محمّل، فتحنا ${chapterLabel(next)} المحمّل`);
    if (seg.next) {
      seg.next.current = 0;
      scrollToFrame(seg.next.slots[0]?.frame, true);
      return;
    }
    void openChapter(next, { startAt: 0 });
  }

  return { announce, appendNext, chapterError, goNext, loadSlot, loadingBlock, makeSegment, nav, openChapters, openTranslateChoice, pagesFor, pagesOf, requestSegment, sameRow, savedPage, scrollActivity, segById, switchSource, syncTranslateButtons, trimSegments, writePosition };
}
