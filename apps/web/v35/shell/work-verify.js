/**
 * صفحة عمل المانجا ومصدر يطلب موقعه تحققًا بيد المستخدم. ضغطة واحدة تفتح صفحة ذلك المصدر وحده؛ الإلغاء لا يفتح غيرها ولا
 * يعيدها. وبعد نجاح التحقق، من هنا أو من أي شاشة، يُسأل ذلك المصدر وحده (loadWork `only`) وتنضم فصوله لما هو معروض.
 */
import { onSourceVerified, verificationCovers } from '../../lib/source-verification.js';
import { displayName, loadWork } from '../works.js';

export function createWorkVerify(ctx) {
  const { emptyState, openWork, q, refreshDetailMeta, rememberWork, renderChapters, renderSources, setStoredCta, sourceVerification, state, toast } = ctx;
  // live: currentPage

  const challengedOf = (full) => (full?._failedSources ?? []).filter((f) => f.needsVerification);

  /** لا فصول: مصدرٌ ردّ بلا فصول ليس مصدرًا صامتًا، فيُقال ما حدث لكل مصدر، ومعه الزر الذي ينفع فعلًا. */
  function paintNoChapters(work, full) {
    const failed = full._failedSources ?? [];
    const [challenged] = challengedOf(full);
    const stopped = challenged ? null : failed.find((f) => f.networkBlocked);
    const none = !full._work?.editions?.length, { answered = 0, unanswered = 0 } = full._replies ?? {}; // لم نجده عند أحد: غير «وجدناه بلا فصول»
    emptyState(q('chapterPanel'), {
      icon: none && answered ? 'search' : 'offline',
      error: !(none && answered),
      title: !none ? 'تعذّر جلب الفصول' : answered ? 'لم نجده في مصادرك' : 'تعذّر الوصول إلى المصادر الآن',
      text: none && answered ? (unanswered ? `ردّ ${answered} من ${answered + unanswered} من مصادرك، وليس عندها. أعد المحاولة لنسأل البقية.` : 'سألنا مصادرك كلها بكل أسمائه، وليس عندها الآن.')
        : none && !failed.length ? 'لم يردّ أي مصدر. تحقّق من الاتصال ثم أعد المحاولة.' : failed.length
        ? failed.map((f) => `${displayName(f.label, f.sourceId)}: ${f.reason ?? 'لم يرد في الوقت'}`).join(' · ')
        : 'ردّت المصادر، ولا فصول فيها لهذا العمل الآن.',
      // «أعد المحاولة» لا تفيد مع التحقق: الموقع سيرد بالصفحة نفسها
      action: challenged
        ? { label: `تحقّق من ${displayName(challenged.label, challenged.sourceId)}`, icon: 'refresh', run: () => void verifyWorkSource(challenged) }
        : { label: 'أعد المحاولة', icon: 'refresh', run: () => (stopped ? void askAgain([stopped.sourceId]) : void openWork(work)) },
    });
    setStoredCta(work, { verify: challenged ? () => verifyWorkSource(challenged) : null });
  }

  async function askAgain(ids) {
    const work = state.current;
    if (!work || !ids.length) return;
    const full = await loadWork(work, { only: new Set(ids.map(String)), pinnedSource: work._pinnedSource ?? null, fresh: true });
    if (state.current?.id !== work.id) return;
    rememberWork(full);
    state.current = full;
    if (ctx.currentPage() !== 'detail') return;
    if (!full._chapters?.length) return paintNoChapters(work, full);
    refreshDetailMeta(full);
    renderSources(full);
    renderChapters(full);
  }

  let busy = false;
  async function verifyWorkSource(failed) {
    if (busy) return;
    busy = true;
    const work = state.current;
    const here = () => state.current?.id === work?.id;
    const begin = (f) => sourceVerification.beginSource({ host: f.verificationHost ?? undefined, sourceId: f.sourceId, sourceName: f.label, isActive: here });
    try {
      let out = await begin(failed);
      if (out?.missing && here()) {
        // سجل التحديات فرغ (أُعيد تشغيل التطبيق): فحص واحد للمصدر يعيد تسجيله، أو يكشف أن الموقع قبل
        await askAgain([failed.sourceId]);
        const still = here() ? challengedOf(state.current).find((f) => f.sourceId === failed.sourceId) : null;
        if (!still) return;
        out = await begin(still);
      }
      if (!out?.ok && !out?.cancelled && out?.error) toast(out.error);
      // محجوب على هذه الشبكة: التحقق لا يُفتح مهما ضُغط. بعد تغيير الشبكة يُسأل المصدر من جديد
      if (out?.reason === 'network_blocked' && here()) {
        const row = (state.current._failedSources ?? []).find((f) => f.sourceId === failed.sourceId);
        if (row) Object.assign(row, { needsVerification: false, networkBlocked: true, reason: 'محجوب على شبكتك' });
        if (!state.current._chapters?.length && ctx.currentPage() === 'detail') paintNoChapters(work, state.current);
      }
    } catch (error) {
      toast('تعذّر فتح صفحة التحقق. حاول من جديد');
      console.warn('[work-verify]', error?.message ?? error);
    } finally { busy = false; }
  }

  const stop = onSourceVerified((event) => {
    const ids = (state.current?._failedSources ?? []).filter((f) => f.needsVerification || f.networkBlocked).filter((f) => verificationCovers(event, { sourceId: f.sourceId, hosts: [f.verificationHost].filter(Boolean) })).map((f) => f.sourceId);
    void askAgain(ids).catch((error) => console.warn('[work-verify] إعادة السؤال', error?.message ?? error));
  });

  return { destroy: stop, paintNoChapters, verifyWorkSource };
}
