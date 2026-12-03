// Extracted from anime.js (createAnime) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import * as engine from '../../lib/anime-engine.js';

export function createAnimePlayback(ctx) {
  const { currentUser, deps, readJson, state, writeJson } = ctx;

  // ───────────── التشغيل: ورقة السيرفرات ثم المشغّل الأصلي ─────────────

  /** الرابط خاص بالحلقة؛ هوية المصدر والسيرفر الناجح تصلح لترجيح الأعمال الأخرى. */
  const SERVER_KEY = 'vantara.anime.servers';

  const WORKING_SERVER_KEY = 'vantara.anime.working-server';

  const preferredCode = (id) => readJson(SERVER_KEY, {})[id] ?? null;

  const workingServer = (id) => {
    const known = readJson(WORKING_SERVER_KEY, {});
    return known[id] ?? known.lastWorking ?? null;
  };

  const rememberCode = (id, code) => {
    if (!id || !code) return;
    const all = readJson(SERVER_KEY, {});
    all[id] = code;
    writeJson(SERVER_KEY, all);
  };

  // تقدّم المشغّل الأصلي ← سجل المشاهدة (الاستئناف و«آخر المشاهدات»). الحلقة
  // من الحدث نفسه: التبديل لحلقة أخرى داخل المشغّل يُسجَّل لها لا للأولى.
  // وقت المشاهدة لقسم الأنمي في ملفك: تقدّم الموضع الفعلي فقط (قفزة أو توقف لا تُحسب)
  const watchClock = { pos: null, at: null, acc: 0 };

  const flushWatch = () => {
    if (watchClock.acc < 1000 || !deps.sync) return;
    const cur = state.playing;
    if (!cur || cur.userId !== currentUser()) { watchClock.acc = 0; return; }
    const ms = Math.round(watchClock.acc);
    deps.sync.enqueue('usage.watch', { section: 'anime', day: new Date().toISOString().slice(0, 10), activeMs: ms });
    deps.sync.enqueue('usage.work', {
      section: 'anime', seriesRef: `anime:${cur.m.id}`, seriesTitle: cur.m.title,
      coverUrl: cur.m.posterSmall ?? cur.m.poster ?? null, activeMs: ms,
    });
    watchClock.acc = 0;
  };

  // ‹2› stateful statements in between stay in anime.js
  /**
   * اللحظات والترشيحات من المشغّل ← المجلس. المشغّل يحفظها في صندوق صادر
   * أصلي فلا تضيع إن كانت الواجهة نائمة خلفه؛ هنا تُسحب وتدخل طابور المزامنة
   * (الذي يعيد المحاولة وحده حتى تصل).
   */
  const outboxInFlight = new Set();

  async function flushOutbox() {
    if (!engine.available() || !deps.sync) return;
    const userId = currentUser();
    if (!userId || outboxInFlight.has(userId)) return;
    outboxInFlight.add(userId);
    try {
      const key = `vantara.anime.native-outbox.v1.${encodeURIComponent(userId)}`;
      let items = [];
      try {
        items = await engine.outbox(userId);
      } catch {
        // Still deliver items that made it to the account-bound web handoff.
      }
      // Persist the native handoff for its original owner before touching the active session.
      const pending = [...readJson(key, []), ...items.filter((it) => it.userId === userId)];
      const unique = [...new Map(pending.map((it) => [it.id, it])).values()];
      writeJson(key, unique);
      if (currentUser() !== userId) return;
      for (const it of unique) {
        const ep = Number(it.episode) || 1;
        const label = it.type === 'moment' ? engine.momentLabel(ep, it.startMs, it.endMs) : `الحلقة ${ep}`;
        deps.sync.enqueue('recommendation.send', {
          toId: it.toId ?? null,
          seriesRef: `anime:${it.animeId}`,
          seriesTitle: it.title || 'أنمي',
          coverUrl: it.poster ?? null,
          message: null,
          hiddenFrom: [],
          chapterLabel: label,
          chapterNumber: ep,
        });
      }
      writeJson(key, []);
    } finally {
      outboxInFlight.delete(userId);
    }
  }

  // كل اشتراك يُحفظ إلغاؤه ويُفك في destroy (#311 D-013): كانت مستمعات مجهولة تبقى بعد تدمير القشرة،
  // فتتراكم مع كل تركيب ويُستدعى flushOutbox لوحدات قديمة
  const unlisten = [];

  return { WORKING_SERVER_KEY, flushOutbox, flushWatch, preferredCode, rememberCode, unlisten, watchClock, workingServer };
}
