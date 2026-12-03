// Extracted from cinema.js (createCinema) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import * as engine from '../../lib/anime-engine.js';
import { displayTitle } from '../../lib/cinema-meta.js';

export function createCinemaPrewarm(ctx) {
  const { locateHandle, noteServer, playKey, routePending, routeSelectable, waitFor } = ctx;
  // live: WARM_TTL, memory, metrics, state

  const closeSession = session => { if (session) void Promise.resolve().then(() => engine.closeSession(session)).catch(() => {}); };

  function dropWarm() {
    const w = ctx.state.warm;
    if (!w) return;
    ctx.state.warm = null;
    w.closed = true;
    clearTimeout(w.deadline);
    clearTimeout(w.reconcileTimer);
    w.controller.abort();
    w.handle.cancel?.();
    if (ctx.state.works.get(w.key) === w.handle) ctx.state.works.delete(w.key);
    for (const f of w.off) f();
    w.off = [];
    w.copyOff?.();
    w.listeners.clear();
    w.run?.save();
    if (!w.launched) closeSession(w.session);
  }

  function warmUp(m, season, n) {
    const key = playKey(m, season);
    const episode = m.type === 'movie' ? -1 : n;
    const forPreparation = copies => m.type === 'series' ? copies.map(c => ({ ...c, requestedSeason: season })) : copies;
    const cur = ctx.state.warm;
    if (cur && !cur.closed && !cur.error && cur.key === key && cur.episode === episode && Date.now() - cur.at < ctx.WARM_TTL) return cur;
    dropWarm();
    const h = locateHandle(m, season);
    if (h.run.saved) {
      h.run = ctx.metrics.start({ key, title: displayTitle(m), kind: m.type });
      h.run.fastPath();
    }
    const session = `cn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const w = { key, episode, at: Date.now(), session: null, routes: [], done: false, missing: false, closed: false, launched: false, remembered: false, handle: h, copies: [], run: h.run, off: [], listeners: new Set(), controller: new AbortController() };
    ctx.state.warm = w;
    const notify = () => { if (!w.closed) for (const fn of w.listeners) fn(w); };
    w.notify = notify;
    const fail = error => {
      if (w.closed || w.expired || w.launched) return;
      w.expired = true;
      w.error = String(error?.message ?? error);
      w.done = true;
      w.routes = w.routes.map(route => routePending(route) ? { ...route, state: 'FAILED', reason: 'TIMEOUT' } : route);
      clearTimeout(w.deadline);
      clearTimeout(w.reconcileTimer);
      w.controller.abort(error);
      h.cancel?.();
      if (ctx.state.works.get(key) === h) ctx.state.works.delete(key);
      for (const off of w.off) off();
      w.off = [];
      w.copyOff?.();
      w.run.save();
      notify();
    };
    const armDeadline = () => {
      clearTimeout(w.deadline);
      w.deadline = setTimeout(() => fail(new Error('انتهت مهلة تجهيز السيرفرات')), 45000);
    };
    armDeadline();
    let recovered = false;
    const buffered = [];
    const adoptRoute = route => {
      w.routes = engine.upsertRoute(w.routes, route);
      w.run.route(route);
      if (route.state === 'READY' && route.probed === true && !w.remembered && !h.pinned) {
        w.remembered = true;
        ctx.memory.remember(key, h.found.copies, h.found.copies.find(copy => copy.sourceId === route.sourceId));
      }
    };
    // Re-read the current native session when a route event arrives before
    // Capacitor has installed its WebView listener. Keep real READY routes
    // monotonic and do not let a stale snapshot erase them.
    const reconcileEndsAt = Date.now() + 45_000;
    let reconciling = false;
    const reconcileNativeRoutes = async () => {
      if (w.closed || w.expired || w.launched || !w.session || reconciling) return;
      reconciling = true;
      const session = w.session;
      try {
        const snapshot = await engine.routes(session, { signal: w.controller.signal });
        if (w.closed || w.expired || w.launched || w.session !== session) return;
        for (const route of snapshot?.routes ?? []) {
          const current = w.routes.find(row => row.id === route.id);
          if (current?.state === 'READY' && current.probed === true && !(route.state === 'READY' && route.probed === true)) continue;
          adoptRoute(route);
        }
        w.done = w.done || Boolean(snapshot?.done);
        if (w.done) clearTimeout(w.deadline);
        notify();
      } catch {
        // A transient IPC snapshot error must not lose already visible routes.
      } finally {
        reconciling = false;
        if (!w.closed && !w.expired && !w.launched && Date.now() < reconcileEndsAt &&
            !(w.done && w.routes.some(routeSelectable) && !w.routes.some(routePending))) {
          w.reconcileTimer = setTimeout(reconcileNativeRoutes, 1200);
        }
      }
    };
    w.off.push(
      engine.on('route', event => {
        if (event.session !== session || w.closed || w.expired || !event.route) return;
        if (!recovered) buffered.push(event.route);
        adoptRoute(event.route);
        notify();
      }),
      engine.on('prepared', event => {
        if (event.session !== session || w.closed || w.expired) return;
        w.done = true;
        if (recovered) clearTimeout(w.deadline);
        noteServer(w.routes);
        w.run.save();
        notify();
      }),
    );
    void (async () => {
      try {
        const identity = {canonicalId:m.canonicalId??`cinema:${m.id}`,kind:m.type,externalIds:m.externalIds??{imdb:/^tt\d+$/.test(m.id)?m.id:null},season,episode:n};
        // مصدر محدد: نسخته وحدها، بلا اكتشاف إضافات من الهوية (لا Torrentio في ورقة مصدر آخر)
        const found = await waitFor(h.pinned ? h.first : engine.firstAvailableCopies(h.first, engine.withAddonCopies([], identity)), w.controller.signal);
        if (w.closed || w.expired) return;
        if (!found.copies.length) {
          if (!found.answered && Object.values(found.sources ?? {}).some(source => source.error || source.skipped)) throw new Error('تعذّر البحث في المصادر');
          w.missing = true;
          w.done = true;
          clearTimeout(w.deadline);
          w.run.save();
          notify();
          return;
        }
        const pref = ctx.memory.server(key);
        w.run.prepared();
        const initial = [...found.copies];
        engine.warmArt([m.background, m.logo]);
        const preparing = Promise.resolve(engine.prepare({ session, copies: forPreparation(initial), identity, pinned: Boolean(h.pinned), episode, preferredSourceId: pref?.sourceId ?? null, preferredServer: pref?.server ?? null, probe: true, signal: w.controller.signal }));
        void preparing.then(out => { if (w.closed || w.expired) closeSession(out?.session); }, () => {});
        const out = await waitFor(preparing, w.controller.signal);
        if (w.closed || w.expired) return;
        if (!out?.session) throw new Error('لم تبدأ جلسة تجهيز السيرفرات');
        w.session = out.session;
        w.copies = out.copies ?? forPreparation(initial);
        for (const route of out.routes ?? []) if (!w.routes.some(old => old.id === route.id)) adoptRoute(route);
        w.done = w.done || Boolean(out.done);
        notify();
        const snapshot = await waitFor(engine.routes(w.session, { signal: w.controller.signal }), w.controller.signal);
        if (w.closed || w.expired) return;
        for (const route of snapshot?.routes ?? []) adoptRoute(route);
        for (const route of buffered) adoptRoute(route);
        buffered.length = 0;
        w.done = w.done || Boolean(snapshot?.done);
        recovered = true;
        if (w.done) clearTimeout(w.deadline);
        notify();
        w.reconcileTimer = setTimeout(reconcileNativeRoutes, 1200);
        const extend = fresh => {
          if (w.closed || w.expired || w.launched || !w.session) return;
          const prepared = forPreparation(fresh);
          for (const copy of prepared) if (!w.copies.some(old => old.sourceId === copy.sourceId && old.url === copy.url)) w.copies.push(copy);
          void engine.extend(w.session, prepared).then(added => {
            if (added && !w.closed && !w.expired && !w.launched) { w.done = false; armDeadline(); notify(); }
          }, fail);
        };
        w.copyOff = h.onCopies(extend);
        void h.done.then(() => { w.copyOff?.(); notify(); }, fail);
        const late = h.found.copies.filter(copy => !initial.includes(copy));
        if (late.length) extend(late);
      } catch (error) {
        fail(error);
      }
    })();
    return w;
  }

  return { dropWarm, warmUp };
}
