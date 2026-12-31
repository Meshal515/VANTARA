/**
 * AniList وMyAnimeList وTrakt في الذاكرة، بأشكال ردودها في وثائقها. يرد على ما يكتبه lib/link/services.js، ويسجل كل طلب
 * ليُثبت الاختبار أن لا حذف وأن الرمز لا يُرسل إلا إلى خدمته.
 */
const TOKEN = 'aaa.bbb.ccc';
const media = (m) => ({ id: m.id, idMal: m.mal ?? null, format: m.format ?? 'TV', title: { romaji: m.title, english: m.title, native: null }, synonyms: [], coverImage: { extraLarge: `https://img.test/${m.id}.jpg`, large: null }, episodes: m.episodes ?? null, chapters: m.chapters ?? null });

export function listServices({ catalog = [], anilist = {}, mal = {}, trakt = {} } = {}) {
  const calls = [], tokens = { anilist: new Set([TOKEN]), mal: new Set(['mal-1']), trakt: new Set(['trakt-1']) };
  const lists = { anilist: { ANIME: {}, MANGA: {}, ...anilist }, mal: { anime: {}, manga: {}, ...mal }, trakt: { movies: {}, shows: {}, watchlist: [], ratings: {}, ...trakt } };
  const by = (field, id, type) => catalog.find((m) => m[field] === id && (m.type ?? 'ANIME') === type);
  const reply = (body, status = 200, extra = {}) => ({ status, text: JSON.stringify(body), ...extra });
  let renewals = 0;
  const world = { calls, lists, tokens, token: TOKEN, fault: null, get renewals() { return renewals; } };

  function graph(req, { query, variables: v = {} }) {
    const type = v.type;
    if (/idMal_in|id_in/.test(query)) { const field = /idMal_in/.test(query) ? 'mal' : 'id'; return reply({ data: { Page: { media: v.ids.map((id) => by(field, id, type)).filter(Boolean).map(media) } } }); }
    if (!tokens.anilist.has(req.token)) return reply({ errors: [{ message: 'Invalid token' }], data: null }, 400);
    if (/Viewer/.test(query)) return reply({ data: { Viewer: { id: 77, name: 'fahad' } } });
    if (/MediaListCollection/.test(query)) {
      const all = Object.entries(lists.anilist[type]).map(([id, e]) => ({ status: 'CURRENT', progress: 0, score: 0, updatedAt: 1_700_000_000, ...e, media: media(by('id', Number(id), type)) }));
      const page = all.slice((v.chunk - 1) * 500, v.chunk * 500);
      return reply({ data: { MediaListCollection: { hasNextChunk: all.length > v.chunk * 500, lists: [{ entries: page }] } } });
    }
    const out = {};
    for (const [, alias, args] of query.matchAll(/(m\d+): SaveMediaListEntry\(([^)]*)\)/g)) {
      const a = Object.fromEntries(args.split(', ').map((x) => x.split(': '))), id = Number(a.mediaId);
      const list = lists.anilist[by('id', id, 'ANIME') ? 'ANIME' : 'MANGA'];
      list[id] = { status: 'CURRENT', progress: 0, score: 0, ...(list[id] ?? {}), ...(a.status ? { status: a.status } : {}), ...(a.progress ? { progress: Number(a.progress) } : {}), ...(a.scoreRaw ? { score: Number(a.scoreRaw) } : {}), updatedAt: Math.floor(Date.now() / 1000) };
      out[alias] = { id };
    }
    return reply({ data: out });
  }
  function myAnimeList(req, url) {
    const form = Object.fromEntries(new URLSearchParams(req.body ?? ''));
    if (url.pathname === '/v1/oauth2/token') {
      if (form.grant_type === 'authorization_code' && form.code !== 'good') return reply({ error: 'invalid_grant' }, 400);
      if (form.grant_type === 'refresh_token' && form.refresh_token !== `r${renewals}`) return reply({ error: 'invalid_grant' }, 400);
      if (form.grant_type === 'refresh_token') renewals += 1;
      const access = `mal-${renewals + 1}`; tokens.mal = new Set([access]);
      return reply({ access_token: access, refresh_token: `r${renewals}`, expires_in: 3600 });
    }
    if (!tokens.mal.has(req.token)) return reply({ error: 'invalid_token' }, 401);
    if (url.pathname === '/v2/users/@me') return reply({ id: 9, name: 'fahad_mal' });
    const list = /@me\/(anime|manga)list$/.exec(url.pathname)?.[1];
    if (list) return reply({ data: Object.entries(lists.mal[list]).map(([id, e]) => ({ node: { id: Number(id), title: 'x' }, list_status: e })), paging: {} });
    const [, kind, id] = /^\/v2\/(anime|manga)\/(\d+)\/my_list_status$/.exec(url.pathname) ?? [];
    if (!kind || req.method !== 'PUT') return reply({ error: 'not_found' }, 404);
    const e = lists.mal[kind][id] ??= { score: 0, status: null };
    if (form.status) e.status = form.status;
    if (form.score) e.score = Number(form.score);
    if (form.num_watched_episodes) e.num_episodes_watched = Number(form.num_watched_episodes);
    if (form.num_chapters_read) e.num_chapters_read = Number(form.num_chapters_read);
    e.updated_at = new Date().toISOString();
    return reply(e);
  }
  let polls = 0;
  function traktTv(req, url) {
    const body = req.body ? JSON.parse(req.body) : null, t = lists.trakt;
    if (url.pathname === '/oauth/device/code') return reply({ device_code: 'dev', user_code: 'AB12CD34', verification_url: 'https://trakt.tv/activate', expires_in: 600, interval: 1 });
    if (url.pathname === '/oauth/device/token') return ++polls < 3 ? { status: 400, text: '' } : reply({ access_token: 'trakt-1', refresh_token: 'tr', expires_in: 604_800 });
    if (!tokens.trakt.has(req.token)) return reply({}, 401);
    if (url.pathname === '/users/settings') return reply({ user: { username: 'fahad', ids: { slug: 'fahad' } } });
    const [, what, kind] = /^\/sync\/(watched|watchlist|ratings|history)(?:\/(movies|shows))?$/.exec(url.pathname) ?? [];
    const one = kind?.slice(0, -1), ids = (imdb) => ({ [one]: { title: imdb, ids: { imdb } } });
    if (req.method === 'GET') {
      const rows = what === 'watched' ? Object.entries(t[kind]).map(([imdb, e]) => ({ last_watched_at: '2024-01-01T00:00:00.000Z', ...ids(imdb), ...(kind === 'shows' ? { seasons: Object.entries(e).map(([n, eps]) => ({ number: Number(n), episodes: eps.map((number) => ({ number })) })) } : {}) }))
        : what === 'watchlist' ? t.watchlist.filter((x) => x.kind === kind).map((x) => ({ listed_at: '2024-01-01T00:00:00.000Z', ...ids(x.imdb) }))
          : Object.entries(t.ratings).filter(([, x]) => x.kind === kind).map(([imdb, x]) => ({ rated_at: '2024-01-01T00:00:00.000Z', rating: x.rating, ...ids(imdb) }));
      const page = Number(url.searchParams.get('page'));
      return reply(rows.slice((page - 1) * 2, page * 2), 200, { pages: String(Math.ceil(rows.length / 2) || 1) }); // صفحات قصيرة: الترقيم من الرد لا من الطلب
    }
    for (const k of ['movies', 'shows']) for (const x of body[k] ?? []) {
      const imdb = x.ids.imdb;
      if (by('imdb', imdb, 'CINEMA')?.kind !== k) continue; // نوع لا يطابق المعرّف: not_found
      if (what === 'watchlist') t.watchlist.push({ kind: k, imdb });
      if (what === 'ratings') t.ratings[imdb] = { kind: k, rating: x.rating };
      if (what === 'history') { t[k][imdb] ??= {}; for (const s of x.seasons ?? []) t[k][imdb][s.number] = [...new Set([...(t[k][imdb][s.number] ?? []), ...s.episodes.map((e) => e.number)])]; }
    }
    return reply({ added: {} }, 201);
  }
  world.send = async (req) => {
    const url = new URL(req.url), token = /^Bearer (.+)$/.exec(req.headers?.Authorization ?? '')?.[1] ?? null;
    calls.push({ method: req.method, host: url.hostname, path: url.pathname, token, body: req.body ?? '' });
    const failed = world.fault?.(url, req);
    if (failed) return failed;
    const known = { ...req, token };
    if (url.hostname === 'graphql.anilist.co') return graph(known, JSON.parse(req.body));
    if (/(^|\.)myanimelist\.net$/.test(url.hostname)) return myAnimeList(known, url);
    if (/(^|\.)trakt\.tv$/.test(url.hostname)) return traktTv(known, url);
    throw new Error(`host ${url.hostname}`);
  };
  return world;
}
