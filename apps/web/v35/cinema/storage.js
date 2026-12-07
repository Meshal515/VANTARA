// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { isDurableArtUrl } from '../../lib/art.js';
import { overlayAllPositions } from '../../lib/watch-position.js';

export function createCinemaStorage(ctx) {
  const { currentUser, deps, markAccount, readJson, slim, userKey, writeJson } = ctx;

  // ───────────── التخزين المحلي ─────────────

  // سجل الجهاز، وفوقه موضع التوقف الأحدث من أجهزتك الأخرى (ANX1). الكتابة دائمًا في سجل الجهاز نفسه.
  const watchAll = () => overlayAllPositions(readJson(userKey('watch', currentUser()), {}), deps.sync, 'cinema');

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

  function recordWatch(m, season, n, position, duration, watchedRatio = null) {
    const all = watchAll();
    const w = all[m.id] ?? { ...slim(m), episodes: {} };
    Object.assign(w, slim(m));
    delete w._remoteOnly; // شُغّل هنا فعلًا: سجل جهاز كامل
    const ep = `${season ?? 0}:${n}`;
    const was = Boolean(w.episodes[ep]?.done);
    const effectiveRatio = Number.isFinite(watchedRatio) ? watchedRatio : (duration > 0 ? position / duration : 0);
    const done = was || (duration > 0 && effectiveRatio >= 0.8);
    // `at` لكل حلقة: وقت القياس هنا، فيُقارن بموضع الحساب (الأحدث يفوز، ANX1)
    w.episodes[ep] = { ...w.episodes[ep], position, duration, done, at: Date.now() };
    // اكتمال التشغيل علامة «شوهدت» في الحساب أيضًا (تتغلّب على إلغاء قديم من جهاز آخر)
    if (done && !was) markAccount(m, [[season ?? 0, n]], true);
    w.season = season;
    w.episode = n;
    w.at = Date.now();
    all[m.id] = w;
    writeJson(userKey('watch', currentUser()), all);
  }

  return { heroPick, positionClock, recordWatch, watchAll };
}
