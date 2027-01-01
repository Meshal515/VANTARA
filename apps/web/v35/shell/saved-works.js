// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { chapterKeyOf, chapterKeysAcross, isChapterRead } from '../reading.js';
import { compactEditions, describesMore } from '../work-ref.js';
import { isMediaRef } from '../anime-account.js';
import { workOf } from '../card-life.js';
import { leave, weave } from '../motion-system.js';
import { canonicalRefOf, refsOf } from '../../lib/manga-alias-store.js';

export function createSavedWorksSection(ctx) {
  const { sync, titleOf, workFromRef } = ctx;
  // live: me, savedWorks

  // ───────────────────────── الأعمال المحفوظة ─────────────────────────
  // المزامنة تحفظ عنوان العمل وغلافه؛ ونُسخه (أي مصدر يحمله) تُحفظ هنا ليُفتح
  // العمل من المكتبة بلا بحث جديد.

  /**
   * الجداول بمرجع العمل، تُبنى مرة وتبقى حتى يتغير سطر في الحساب (`sync.snapshot` نسخة جديدة مع كل تغيير). كان كل عمل في المكتبة
   * يمسح الجداول كلها نحو ثماني مرات في ستة تبويبات، والفرز يعيدها في كل مقارنة: مكتبة كبيرة تفتح بثقل.
   */
  let index = null;
  function byRef() {
    const stamp = sync.snapshot?.() ?? null, owner = ctx.me();
    if (index && stamp && index.stamp === stamp && index.owner === owner) return index;
    const next = { stamp, owner, library: new Map(), marks: { completed: new Set() }, collected: new Map(), works: new Map() };
    libraryRows().forEach((row, at) => { if (!next.library.has(row.series_ref)) next.library.set(row.series_ref, { row, at }); });
    for (const r of sync.rows('collections', (x) => x.user_id === owner)) {
      if (!next.collected.has(r.series_ref)) next.collected.set(r.series_ref, r);
      if (r.member) (next.marks[r.kind] ??= new Set()).add(r.series_ref);
    }
    for (const r of sync.rows('completions', (x) => x.user_id === owner && x.member)) next.marks.completed.add(r.series_ref);
    for (const w of sync.rows('works')) if (!next.works.has(w.series_ref)) next.works.set(w.series_ref, w);
    index = next;
    return next;
  }
  const serverWork = (ref) => byRef().works.get(ref) ?? null;

  // ‹2› stateful statements in between stay in shell.js
  /**
   * يحفظ نسخ العمل في الجهاز، ويخبر الخادم بما لا يعرفه منها: عملٌ فتحتَه
   * يُفتح بعدها على كل جهاز بنفس نسخه، بلا بحث.
   */
  function rememberWork(w) {
    // عمل فُتح من مصدر محدد: تُضاف نسخته إلى المحفوظ ولا تستبدل نسخ بقية المصادر
    const editions = w._pinnedSource ? [...(ctx.savedWorks.get(w.id)?.editions ?? []).filter((e) => e.sourceId !== w._pinnedSource), ...(w._work.editions ?? [])] : w._work.editions ?? [];
    ctx.savedWorks.put(w.id, { key: w._work.key, title: titleOf(w), thumbnailUrl: w._work.thumbnailUrl, editions });
    const facts = { title: titleOf(w), coverUrl: w._work.thumbnailUrl ?? null, editions };
    if (!editions.length || !describesMore(serverWork(String(w.id)), facts)) return;
    sync.enqueue('work.describe', { seriesRef: String(w.id), ...facts, editions: compactEditions(editions) });
  }

  // ‹3› stateful statements in between stay in shell.js
  /** مالك التطبيق (الشارة من الخادم): وحده يحذف الأعمال ويرى أرشيفها. */
  const iAmOwner = () => Boolean(ctx.me()) && sync.rows('accounts', (a) => a.user_id === ctx.me())[0]?.badge === 'owner';

  // ‹4› stateful statements in between stay in shell.js
  // الأنمي يشارك هذه الجداول بمرجع `anime:<id>`: شاشات المانجا لا تعرضه (له مكتبته)
  const libraryRows = () => sync.rows('library', (r) => r.user_id === ctx.me() && !r.removed && !isMediaRef(r.series_ref));

  // عمل صار جزءًا من عمل قانوني (نفس العمل باسم آخر): ما حُفظ باسمه القديم يُقرأ معه
  const inCollection = (kind, ref) => {
    const marked = byRef().marks[kind];
    return Boolean(marked?.size) && refsOf(ref).some((r) => marked.has(r));
  };

  function libraryEntry(ref) {
    // بأكثر من مرجع: الأسبق في الجدول، كما كان
    const { library } = byRef();
    const row = refsOf(ref).map((r) => library.get(r)).filter(Boolean).sort((a, b) => a.at - b.at)[0]?.row;
    const later = inCollection('read_later', ref);
    const favorite = inCollection('favorite', ref);
    const completed = inCollection('completed', ref);
    if (!row && !later && !favorite && !completed) return null;
    return { row, later, favorite, completed, addedAt: row?.added_at ?? 0 };
  }

  // ‹5› stateful statements in between stay in shell.js
  const descriptorOf = (w) => ({
    seriesRef: String(w.id),
    seriesTitle: titleOf(w),
    coverUrl: w.coverImage?.large ?? null,
    sourceId: w._work?.editions?.[0]?.sourceId ?? null,
  });

  // «آخر المشاهدات»: لا يكفي فتح بطاقة العمل. للعمل مكان هنا فقط بعد
  // قراءة 20% من فصل واحد أو تعليم فصل كمقروء. الفلتر ينظّف أيضًا السجلات
  // القديمة التي كانت تُنشأ بمجرد فتح صفحة العمل.
  function qualifiesOwnView(row) {
    if (row.chapter_number == null) return Boolean(row.chapter_label);
    const chapterKey = chapterKeyOf(String(row.series_ref), {
      sourceId: '',
      chapter: { chapterNumber: Number(row.chapter_number), name: row.chapter_label ?? '' },
    });
    // بحث بالمفتاح: السجل يُرسم كثيرًا، ومسح كل العلامات لكل صف كان يثقله. وبكل مراجع العمل (المرحلة 1، RD6)
    const keys = chapterKeysAcross(String(row.series_ref), chapterKey);
    if (isChapterRead(sync, String(row.series_ref), chapterKey)) return true;
    return keys.some((k) => Number(sync.row('progress', `${ctx.me()}/${k}`)?.ratio) >= 0.2);
  }

  const viewRows = (userId = ctx.me()) =>
    sync
      .rows('work_views', (r) => r.user_id === userId && !r.removed && !isMediaRef(r.series_ref))
      .filter((r) => userId !== ctx.me() || qualifiesOwnView(r))
      .sort((a, b) => (b.viewed_at ?? 0) - (a.viewed_at ?? 0));

  function recordChapterView(w, row) {
    if (!w || !row) return;
    const number = Number.isFinite(row.number) && row.number >= 0 ? row.number : null;
    sync.enqueue('view.add', {
      seriesRef: String(w.id),
      seriesTitle: titleOf(w),
      coverUrl: w.coverImage?.large ?? null,
      chapterLabel: row.chapter?.name?.trim() || (number !== null ? `الفصل ${number}` : null),
      chapterNumber: number,
      at: Date.now(),
    });
  }

  function removeView(ref) {
    sync.enqueue('view.remove', { seriesRef: ref });
  }
  const kindOf = (ref) => /^(anime|cinema):([^:\s]+)/.exec(String(ref ?? '')) ?? [];
  /** سجلات العمل في الحساب بكل مراجعه: قبل الدمج وبعده، وبحلقة أو بلا حلقة. */
  const viewsOf = (ref) => {
    const key = canonicalRefOf(String(ref)), [base] = kindOf(ref);
    return sync.rows('work_views', (r) => r.user_id === ctx.me() && !r.removed && (canonicalRefOf(r.series_ref) === key || Boolean(base && (r.series_ref === base || r.series_ref.startsWith(`${base}:`)))));
  };
  const watchSide = (ref) => { const [, kind, id] = kindOf(ref), side = kind === 'anime' ? ctx.anime : kind === 'cinema' ? ctx.cinema : null; return side?.watchOf?.(id) ? { side, id } : null; };
  /** هل هو في «آخر المشاهدات»؟ من الحساب أو من سجل هذا الجهاز. */
  const inHistory = (ref) => Boolean(ref) && (viewsOf(ref).length > 0 || Boolean(watchSide(ref)));
  /**
   * حذف عمل من «آخر المشاهدات» أينما ضُغط: الموحدة، والأقسام، ونافذة التكبير، والزر الأيمن. كان في الأنمي والسينما وحدهما، وفي
   * الموحدة يحذف مرجعًا واحدًا فيرجع العمل من سجل الجهاز أو من مرجعه الآخر (المالك، 31 ديسمبر 2026). لا يمس المكتبة ولا التقدم.
   */
  function forgetWork(ref) {
    const views = viewsOf(ref), local = watchSide(ref);
    if (!views.length && !local) return false;
    leave(historyCards(ref), () => {
      // كل مراجعه من الحساب أولًا، ثم سجل الجهاز عند قسمه، ثم ترسم الشاشات مرة واحدة: رسم قبل اكتمال الحذف كان يعيد البطاقة
      const base = local && kindOf(ref)[0], host = /^(anime|cinema):/.test(ref) ? null : ctx.root?.querySelector(`.page.active :is(${HISTORY})`);
      const drop = () => { for (const v of views) if (v.series_ref !== base) removeView(v.series_ref); if (local) local.side.forget(local.id); ctx.historyChanged(); };
      if (host) weave(host, drop); else drop(); // صفّا الأنمي والسينما يصلان نفسيهما (swapRow)
      ctx.toast('حُذف من آخر المشاهدات');
    });
    return true;
  }
  /** بطاقات العمل في شرائط السجل الظاهرة وحدها: بطاقته في صف آخر من الصفحة باقية. */
  const HISTORY = '[data-history], [data-kind="history"]';
  function historyCards(ref) {
    const key = canonicalRefOf(String(ref)), own = (n) => n.dataset.ref ?? n.dataset.workId ?? workOf(n)?.ref;
    return [...(ctx.root?.querySelectorAll(`.page.active :is(${HISTORY})`) ?? [])].flatMap((box) => [...box.querySelectorAll('[data-ref], [data-work-id], [data-world]')])
      .filter((n) => own(n) && canonicalRefOf(String(own(n))) === key && !n.parentElement?.closest('[data-ref], [data-work-id], [data-world]'));
  }

  // البطاقة تقول أين وقفت: «الفصل 47» من سجلّك نفسه
  // «222» وحده لا يقول شيئًا: رقم الفصل يُقرأ «الفصل 222»، والاسم الحرفي يبقى كما هو
  const chapterLabelAr = (label) => (label != null && /^\d+(\.\d+)?$/.test(String(label).trim()) ? `الفصل ${String(label).trim()}` : label ?? null);

  // سجلّان لعمل واحد بمرجعين (قبل الدمج وبعده، أو من «الأكثر قراءة» ومن البحث): بطاقة واحدة بأحدثهما
  const historyWorks = () => { const seen = new Set(); return viewRows().filter((v) => { const k = canonicalRefOf(v.series_ref); return !seen.has(k) && seen.add(k); }).map((v) => ({ ...workFromRef(v.series_ref, v.series_title, v.cover_url), _viewLabel: chapterLabelAr(v.chapter_label), _viewAt: v.viewed_at ?? null })); };

  return { byRef, descriptorOf, forgetWork, historyWorks, inHistory, iAmOwner, inCollection, libraryEntry, libraryRows, qualifiesOwnView, recordChapterView, rememberWork, removeView, serverWork, viewRows };
}
