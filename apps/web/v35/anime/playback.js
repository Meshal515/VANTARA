// Extracted from anime.js (createAnime) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { placeLabel, placeUnit } from '../../lib/moment.js';
import * as engine from '../../lib/anime-engine.js';
import { usageLedgerOf } from '../usage-ledger.js';
import { animePositionKey } from '../../lib/watch-position.js';

/** صورة الفريم من المشغّل (`data:image/jpeg;base64,…`) ← بايتاتها. null: المشغّل لم يلتقطها. */
function stillOf(it) {
  const found = /^data:(image\/(?:jpeg|webp|png));base64,([A-Za-z0-9+/=]+)$/.exec(it.still ?? '');
  return found ? { bytes: Uint8Array.from(atob(found[2]), (c) => c.charCodeAt(0)), type: found[1], width: Number(it.stillWidth) || 16, height: Number(it.stillHeight) || 9 } : null;
}
/** «اللحظة» من المشغّل ← ترشيح بالعقد نفسه الذي تكتبه ورقة «رشّح»: لكل شخص رسالته، أو رسالة واحدة في المجموعة. */
export function deliverMoment(it, recommend) {
  const cinema = it.section === 'cinema';
  const number = Number(it.episode) || 1;
  const season = cinema ? Number(String(it.animeId).split(':')[1]) || null : null;
  const place = { episode: number, season, movie: Boolean(it.movie) };
  const label = it.kind === 'whole' ? (it.movie ? null : placeUnit(place)) : placeLabel(place, it.startMs, it.kind === 'frame' ? it.startMs : it.endMs);
  const work = { ref: `${cinema ? 'cinema' : 'anime'}:${it.animeId}`, title: it.title || (cinema ? 'عمل' : 'أنمي'), cover: it.poster ?? null, at: label ? { label, number, ...(it.kind === 'whole' ? {} : { start: it.startMs, end: it.kind === 'frame' ? it.startMs : it.endMs }) } : null };
  const ids = (it.toIds ?? []).filter(Boolean);
  return recommend(ids.length ? { userIds: ids } : { conv: it.conv ?? 'server' }, { work, body: it.note ?? '', stars: Number(it.stars) || 0, still: it.kind === 'whole' ? null : stillOf(it) });
}

export function createAnimePlayback(ctx) {
  const { account, currentUser, deps, readJson, readWatch, recordWatch, repaintRows, state, writeJson } = ctx;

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

  const ledgerOf = usageLedgerOf({ sync: deps.sync ?? {}, account: currentUser, scope: 'anime' });
  /** `final`: أُغلق المشغّل أو بدأت حلقة أخرى، فيُرسل ما جُمع. */
  const flushWatch = ({ final = false } = {}) => {
    if (!deps.sync) return;
    const cur = state.playing;
    if (cur && cur.userId === currentUser() && watchClock.acc >= 1000) {
      const ms = Math.round(watchClock.acc);
      const day = new Date().toISOString().slice(0, 10);
      ledgerOf().add(`day:${day}`, 'usage.watch', { section: 'anime', day }, ms);
      ledgerOf().add(`anime:${cur.m.id}`, 'usage.work', {
        section: 'anime', seriesRef: `anime:${cur.m.id}`, seriesTitle: cur.m.title, coverUrl: cur.m.posterSmall ?? cur.m.poster ?? null,
      }, ms);
      watchClock.acc = 0;
    } else if (cur && cur.userId !== currentUser()) watchClock.acc = 0;
    if (final) ledgerOf.leave();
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
        if (it.kind && deps.recommend) { await deliverMoment(it, deps.recommend); continue; }
        const ep = Number(it.episode) || 1;
        const label = it.type === 'moment' ? engine.momentLabel(ep, it.startMs, it.endMs) : `الحلقة ${ep}`;
        deps.sync.enqueue('recommendation.send', {
          toId: it.toId ?? null,
          // مشغّل السينما يمرّ من هنا كذلك: كان ترشيحه يُكتب «anime:tt…» فلا يُفتح عند أحد
          seriesRef: `${it.section === 'cinema' ? 'cinema' : 'anime'}:${it.animeId}`,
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

  /** موضع شوهد والواجهة ميتة خلف المشغّل (lib/watch-recovery.js): المسار نفسه الذي يسلكه حدث المشغّل، بوقته الأصلي. */
  const watchRecovery = {
    locate(item, userId) {
      const id = /^\d+$/.test(item.animeId) ? Number(item.animeId) : item.animeId;
      const episode = item.episode > 0 ? item.episode : 1;
      const w = readWatch(userId)[id];
      const m = { ...w, id, title: w?.title ?? item.title, poster: w?.poster ?? item.poster ?? null, episodes: w?.total ?? null };
      return { userId, m, episode, seriesRef: `anime:${id}`, positionKey: animePositionKey(id, episode) };
    },
    saved: ({ userId, m, episode }) => readWatch(userId)[m.id]?.episodes?.[episode] ?? null,
    save({ userId, m, episode }, item, at, before) {
      recordWatch(m, episode, item.position, item.duration, userId, item.watchedRatio, at);
      if (!before) account?.recordView(m, episode, at);
      if (item.watchedRatio >= 0.8 && account && !before?.done) {
        if (!account.isSeen(m.id, episode)) account.markEpisode(m, episode, true);
        account.completeEpisode(m, episode);
      }
      if (state.view?.id === m.id && state.detail?.id === m.id) repaintRows(state.detail);
    },
  };

  return { watchRecovery, WORKING_SERVER_KEY, flushOutbox, flushWatch, preferredCode, rememberCode, unlisten, watchClock, workingServer };
}
