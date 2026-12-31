// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { isDurableArtUrl } from '../../lib/art.js';
import { cinemaPositionKey, overlayAllPositions } from '../../lib/watch-position.js';

export function createCinemaStorage(ctx) {
  const { currentUser, deps, markAccount, readJson, slim, userKey, writeJson } = ctx;
  // live: completeOnce, renderDetail, state

  // ───────────── التخزين المحلي ─────────────

  // سجل الجهاز، وفوقه موضع التوقف الأحدث من أجهزتك الأخرى (ANX1). الكتابة دائمًا في سجل الجهاز نفسه.
  // يُفك من التخزين مرة لكل مهمة متزامنة: صف واحد في المكتبة كان يفك السجل كله، ومع كل تبويب. المفتاح النص الخام، فكتابة في
  // المهمة نفسها تُقرأ جديدة (كما في anime.js: localWatch)
  let memo = null, memoRaw = null, memoKey = null;
  const watchAll = () => {
    const key = userKey('watch', currentUser());
    let raw = null;
    try { raw = globalThis.localStorage?.getItem(key) ?? null; } catch { raw = null; }
    if (memo && raw === memoRaw && key === memoKey) return memo;
    memoRaw = raw;
    memoKey = key;
    memo = overlayAllPositions(readJson(key, {}), deps.sync, 'cinema');
    queueMicrotask(() => { memo = null; });
    return memo;
  };

  // ‹2› stateful statements in between stay in cinema.js
  const positionClock = new Map();

  // خلفية صفحة العمل التي ظهرت فعلًا لكل عمل: الفتح التالي يرسمها من أول إطار (لا ملصق ثم خلفية)
  const HERO_PICK_KEY = 'vantara.cinema.heroPick.v1';

  // يُحفظ رابط ويب حقيقي فقط، ويُتجاهل عند القراءة ما سواه (رابط blob: من عمل محمّل كان يُحفظ فيموت بإغلاق التطبيق)
  const heroPick = {
    get: (id) => { const src = readJson(HERO_PICK_KEY, {})[id] ?? null; return isDurableArtUrl(src) ? src : null; },
    drop(id) {
      const all = readJson(HERO_PICK_KEY, {});
      if (!(id in all)) return;
      delete all[id];
      writeJson(HERO_PICK_KEY, all);
    },
    set(id, src) {
      if (!id || !isDurableArtUrl(src)) return;
      const all = readJson(HERO_PICK_KEY, {});
      if (all[id] === src) return;
      all[id] = src;
      const keys = Object.keys(all);
      for (const k of keys.slice(0, Math.max(0, keys.length - 300))) delete all[k];
      writeJson(HERO_PICK_KEY, all);
    },
  };

  /** `at`: وقت قياس سابق (lib/watch-recovery.js)؛ لا يجعل حلقته «آخر حلقة» إن شوهد بعدها غيرها. */
  function recordWatch(m, season, n, position, duration, watchedRatio = null, at = null) {
    const all = watchAll();
    const w = all[m.id] ?? { ...slim(m), episodes: {} };
    Object.assign(w, slim(m));
    delete w._remoteOnly; // شُغّل هنا فعلًا: سجل جهاز كامل
    const ep = `${season ?? 0}:${n}`;
    const was = Boolean(w.episodes[ep]?.done);
    const effectiveRatio = Number.isFinite(watchedRatio) ? watchedRatio : (duration > 0 ? position / duration : 0);
    const done = was || (duration > 0 && effectiveRatio >= 0.8);
    // `at` لكل حلقة: وقت القياس هنا، فيُقارن بموضع الحساب (الأحدث يفوز، ANX1)
    w.episodes[ep] = { ...w.episodes[ep], position, duration, done, at: at ?? Date.now() };
    // اكتمال التشغيل علامة «شوهدت» في الحساب أيضًا (تتغلّب على إلغاء قديم من جهاز آخر)
    if (done && !was) markAccount(m, [[season ?? 0, n]], true);
    if (at === null || !(w.at > at)) {
      w.season = season;
      w.episode = n;
      w.at = at ?? Date.now();
    }
    all[m.id] = w;
    writeJson(userKey('watch', currentUser()), all);
  }

  const deviceWatch = (userId) => readJson(userKey('watch', userId), {});
  /**
   * موضع شوهد والواجهة ميتة خلف المشغّل (lib/watch-recovery.js). مفتاح المشغّل للمسلسل «المعرّف:الموسم» وعنوانه ينتهي
   * بالموسم نفسه (openAndPlay)؛ ومعرّف فيلم قد يحمل «:رقم» أيضًا، فالعنوان هو الفاصل.
   */
  const watchRecovery = {
    locate(item, userId) {
      const [, id, season] = /^(.+):(\d+)$/.exec(item.animeId) ?? [];
      const suffix = ` · الموسم ${season}`;
      const series = id != null && String(item.title ?? '').endsWith(suffix);
      const key = series ? id : item.animeId;
      const m = deviceWatch(userId)[key] ?? { id: key, type: series ? 'series' : 'movie', title: series ? item.title.slice(0, -suffix.length) : item.title, poster: item.poster ?? null };
      const s = series ? Number(season) : 0, n = series ? item.episode : 1;
      return { userId, m, season: s, n, seriesRef: `cinema:${key}`, positionKey: cinemaPositionKey(key, s, n) };
    },
    saved: ({ userId, m, season, n }) => deviceWatch(userId)[m.id]?.episodes?.[`${season}:${n}`] ?? null,
    save({ m, season, n }, item, at, before) {
      recordWatch(m, season, n, item.position, item.duration, item.watchedRatio, at);
      if (item.watchedRatio >= 0.8 && !before?.done) ctx.completeOnce(m, m.type === 'series' ? season : null, n);
      if (deps.currentPage?.() === 'cinema' && ctx.state.detail?.id === m.id) ctx.renderDetail(ctx.state.detail);
    },
  };

  return { heroPick, positionClock, recordWatch, watchAll, watchRecovery };
}
