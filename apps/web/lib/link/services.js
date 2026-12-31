/**
 * AniList وMyAnimeList وTrakt بلغة واحدة: `list` ترجع أعمالك هناك، و`send` ترسل ما زاد هنا. لا طلب حذف في هذا الملف.
 * الطلب يمر بالتطبيق (LinkApiPlugin.kt، link-api.cjs) لا بالصفحة: مضيفات هذه الخدمات وحدها، والرمز لا يُكتب في سجل.
 */
import { mangaMetadata } from '../manga-meta.js';
import { ambiguousNames, canonicalRefOf, noteOfficialIds } from '../manga-alias-store.js';
import { buildChannel } from '../config.js';
import { CLIENTS } from './clients.js';
import { idsOf, unitKey } from './mine.js';

export class LinkError extends Error { constructor(code, status = 0) { super(code); this.code = code; this.status = status; } }
const native = () => globalThis.Capacitor?.Plugins?.LinkApi ?? null;
const desktop = () => globalThis.VantaraDesktop?.requestLinked ?? null;
export const canLink = () => typeof native()?.request === 'function' || typeof desktop() === 'function';
/** @returns {Promise<{ status: number, text: string, retryAfter?: string, pages?: string }>} */
const carry = (args) => (typeof native()?.request === 'function' ? native().request(args) : desktop()(args));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** طلب JSON. الازدحام يُنتظر ما تطلبه الخدمة مرة، ثم يُقال. */
export async function call(send, { url, method = 'GET', token = null, json = null, form = null, headers = {} }, { pause = wait } = {}) {
  for (let turn = 0; ; turn++) {
    const out = await send({
      url, method, headers: { Accept: 'application/json', ...headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(json ? { body: JSON.stringify(json), contentType: 'application/json' } : form ? { body: String(new URLSearchParams(form)), contentType: 'application/x-www-form-urlencoded' } : {}),
    }).catch(() => { throw new LinkError('offline'); });
    if (out.status === 429 && turn === 0) { await pause(Math.min(90, Number(out.retryAfter) || 60) * 1000); continue; }
    let data = null;
    try { data = out.text ? JSON.parse(out.text) : null; } catch { /* صفحة خطأ لا JSON */ }
    return { status: out.status, data, pages: Number(out.pages) || 1 };
  }
}
/** رد ناجح، أو خطأ باسمه: `expired` وحده يطلب ربطًا جديدًا. */
const good = (out) => {
  if (out.status === 401) throw new LinkError('expired', 401);
  if (out.status < 200 || out.status >= 300) throw new LinkError(out.status === 429 ? 'busy' : 'service', out.status);
  return out.data;
};
const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));
const code = (bytes = 48) => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const seconds = (iso) => Date.parse(iso ?? '') || 0;

// ───────────────────────── AniList ─────────────────────────
const GQL = 'https://graphql.anilist.co';
const MEDIA = 'id idMal format title { romaji english native } synonyms coverImage { extraLarge large } episodes chapters';
const gql = async (send, token, query, variables, options) => {
  const out = await call(send, { url: GQL, method: 'POST', token, json: { query, variables } }, options);
  // AniList يردّ 400 برسالة «Invalid token» لرمز منتهٍ
  if (out.status === 400 && /invalid token/i.test(JSON.stringify(out.data?.errors ?? ''))) throw new LinkError('expired', 400);
  const data = good(out);
  if (!data?.data) throw new LinkError('service', out.status);
  return data.data;
};
const nameOf = (media) => media.title?.english || media.title?.romaji || media.title?.native || null;
/**
 * عمل AniList بمرجع التطبيق، أو `null`. المانجا مرجعها عنوانها: عنوان يحمله عملان، أو يخص عندك عملًا آخر، لا يُخمَّن لأيهما هو.
 * ما ثبت يُسجَّل معرّفه، فيعرفه التطبيق في المزامنة التالية.
 */
function placed(media, section, fresh = new Map()) {
  let ref = `anime:${media.id}`;
  if (section !== 'anime') {
    const own = media.format === 'NOVEL' ? null : mangaMetadata(media)?.id;
    if (!own) return null;
    ref = canonicalRefOf(own);
    const key = own.slice(4), known = idsOf(ref)?.anilist ?? fresh.get(key);
    if (known ? known !== media.id : ambiguousNames().has(key)) return null;
    if (!known) fresh.set(key, media.id);
  }
  return ref ? { ref, title: nameOf(media), cover: media.coverImage?.extraLarge ?? media.coverImage?.large ?? null, total: (section === 'anime' ? media.episodes : media.chapters) ?? null, keyOf: (n) => unitKey(ref, n) } : null;
}
const STATUS = { anilist: { done: 'COMPLETED', now: 'CURRENT', later: 'PLANNING', stopped: ['DROPPED'] } };
const nextStatus = (names, change) => (change.completed ? names.done : change.add ? (change.started ? names.now : names.later) : change.progress && change.status === names.later ? names.now : null);

const anilist = {
  id: 'anilist', name: 'AniList', sections: ['anime', 'manga'], step: 0.05, way: 'paste',
  begin: () => ({ url: `https://anilist.co/api/v2/oauth/authorize?${new URLSearchParams({ client_id: CLIENTS.anilist, response_type: 'token' })}` }),
  /** الرمز الذي تعرضه صفحة AniList بعد الموافقة. يعيش سنة، ولا تجديد له. */
  finish: async (send, _pending, pasted) => {
    const access = String(pasted ?? '').trim();
    if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(access)) throw new LinkError('paste');
    return { access, until: Date.now() + 364 * 86_400_000 };
  },
  who: async (send, token) => { const me = (await gql(send, token, 'query { Viewer { id name } }')).Viewer; return { id: String(me.id), name: me.name }; },
  async list(send, token, { sections, me, options }) {
    const works = new Map(), fresh = new Map();
    for (const section of sections) {
      for (let chunk = 1; chunk <= 40; chunk++) {
        const data = (await gql(send, token, `query ($user: Int, $type: MediaType, $chunk: Int) { MediaListCollection(userId: $user, type: $type, chunk: $chunk, perChunk: 500, forceSingleCompletedList: true) {
          hasNextChunk lists { entries { status progress score(format: POINT_100) updatedAt media { ${MEDIA} } } } } }`, { user: Number(me), type: section.toUpperCase(), chunk }, options)).MediaListCollection;
        for (const e of (data?.lists ?? []).flatMap((l) => l?.entries ?? [])) {
          const place = e?.media && placed(e.media, section, fresh);
          if (place) works.set(place.ref, { ...place, ids: { anilist: e.media.id }, listed: !STATUS.anilist.stopped.includes(e.status), status: e.status, progress: e.progress ?? 0, completed: e.status === 'COMPLETED' || e.status === 'REPEATING', score: (e.score ?? 0) / 10, at: (e.updatedAt ?? 0) * 1000 });
        }
        if (!data?.hasNextChunk) break;
      }
    }
    noteOfficialIds([...fresh]);
    return works;
  },
  async send(send, token, changes, { options, done = () => {} }) {
    for (const part of chunks(changes.filter((c) => c.ids.anilist), 20)) {
      const fields = part.map((c, i) => {
        const status = nextStatus(STATUS.anilist, c);
        return `m${i}: SaveMediaListEntry(${[`mediaId: ${Number(c.ids.anilist)}`, status && `status: ${status}`, c.progress && `progress: ${Math.floor(c.progress)}`, c.score && `scoreRaw: ${Math.round(c.score * 10)}`].filter(Boolean).join(', ')}) { id }`;
      });
      await gql(send, token, `mutation { ${fields.join('\n')} }`, {}, options);
      done(part);
    }
  },
};

// ───────────────────────── MyAnimeList ─────────────────────────
const MAL = 'https://api.myanimelist.net/v2', MAL_TOKEN = 'https://myanimelist.net/v1/oauth2/token';
const MAL_NAMES = { anime: { done: 'completed', now: 'watching', later: 'plan_to_watch' }, manga: { done: 'completed', now: 'reading', later: 'plan_to_read' } };
const malReturn = () => `${globalThis.Capacitor?.getPlatform?.() === 'android' && buildChannel() === 'debug' ? 'com.vantara.app.debug' : 'com.vantara.app'}://link/mal`;
const kept = (data) => { if (!data?.access_token) throw new LinkError('service'); return { access: data.access_token, refresh: data.refresh_token ?? null, until: Date.now() + Math.max(60, Number(data.expires_in) || 3600) * 1000 }; };
/** معرّفات AniList وMAL لعمل واحد، من AniList نفسه (عام بلا رمز). `idMal` غائب = لا يُرسل. */
async function bridge(send, field, ids, section, options) {
  const found = [];
  for (const part of chunks([...new Set(ids)], 50)) {
    found.push(...(await gql(send, null, `query ($ids: [Int], $type: MediaType) { Page(perPage: 50) { media(${field}: $ids, type: $type) { ${MEDIA} } } }`, { ids: part, type: section.toUpperCase() }, options)).Page.media);
  }
  return found;
}
/**
 * ما عُرف مقابله مرة لا يُسأل عنه مع كل مزامنة: حد AniList ثلاثون طلبًا في الدقيقة، يشاركه تصفحك. `{ anime: { رقم MAL: [رقم AniList] }, manga: { …: [رقم AniList, مرجعه] } }`
 * أرقام عامة بلا شيء يخص أحدًا.
 */
const PAIRS = 'vantara.link.pairs.v1';
const readPairs = () => { try { return { anime: {}, manga: {}, ...JSON.parse(localStorage.getItem(PAIRS) ?? '{}') }; } catch { return { anime: {}, manga: {} }; } };
const savePairs = (pairs) => { try { localStorage.setItem(PAIRS, JSON.stringify(pairs)); } catch { /* تخزين ممتلئ: يُسأل من جديد المرة القادمة */ } };
const mal = {
  id: 'mal', name: 'MyAnimeList', sections: ['anime', 'manga'], step: 0.5, way: 'return',
  // MAL يقبل `plain` وحدها: المُثبت هو التحدي نفسه، ويبقى مشفّرًا على الجهاز حتى الرجوع
  begin: ({ back = malReturn() } = {}) => {
    const verifier = code(72), state = code(24);
    return { pending: { verifier, state, back }, url: `https://myanimelist.net/v1/oauth2/authorize?${new URLSearchParams({ response_type: 'code', client_id: CLIENTS.mal, code_challenge: verifier, code_challenge_method: 'plain', state, redirect_uri: back })}` };
  },
  finish: async (send, pending, url, options) => {
    const q = new URL(String(url)).searchParams;
    // رجوع بلا طلب منا، أو من طلب آخر: لا يُبدَّل بحسابك حساب غيرك
    if (!pending?.state || q.get('state') !== pending.state) throw new LinkError('state');
    if (!q.get('code')) throw new LinkError('refused');
    return kept(good(await call(send, { url: MAL_TOKEN, method: 'POST', form: { client_id: CLIENTS.mal, grant_type: 'authorization_code', code: q.get('code'), code_verifier: pending.verifier, redirect_uri: pending.back } }, options)));
  },
  renew: async (send, old) => kept(good(await call(send, { url: MAL_TOKEN, method: 'POST', form: { client_id: CLIENTS.mal, grant_type: 'refresh_token', refresh_token: old.refresh } }))),
  who: async (send, token) => { const me = good(await call(send, { url: `${MAL}/users/@me`, token })); return { id: String(me.id), name: me.name }; },
  async list(send, token, { sections, options, have = () => false }) {
    const works = new Map(), fresh = new Map(), pairs = readPairs();
    for (const section of sections) {
      const rows = [];
      for (let offset = 0; offset < 20_000; offset += 1000) {
        const page = good(await call(send, { url: `${MAL}/users/@me/${section}list?${new URLSearchParams({ fields: 'list_status,num_episodes,num_chapters', limit: '1000', offset: String(offset), nsfw: 'true' })}`, token }, options));
        rows.push(...(page?.data ?? []));
        if (!page?.paging?.next) break;
      }
      const byMal = new Map(rows.map((r) => [r.node.id, r])), known = pairs[section];
      const put = (place, anilist, id) => {
        const { node, list_status: e = {} } = byMal.get(id);
        works.set(place.ref, { total: (section === 'anime' ? node.num_episodes : node.num_chapters) || null, ...place, ids: { anilist, mal: id }, listed: e.status !== 'dropped', status: e.status, progress: (section === 'anime' ? e.num_episodes_watched : e.num_chapters_read) ?? 0, completed: e.status === 'completed', score: e.score ?? 0, at: seconds(e.updated_at) });
      };
      const ask = [];
      for (const id of byMal.keys()) {
        const [anilist, own] = known[id] ?? [], ref = anilist && (section === 'anime' ? `anime:${anilist}` : canonicalRefOf(own));
        // عمل ليس عندك بعد يُسأل عنه: يحتاج اسمه وغلافه
        if (ref && have(ref)) put({ ref, title: null, cover: null, keyOf: (n) => unitKey(ref, n) }, anilist, id); else ask.push(id);
      }
      for (const media of await bridge(send, 'idMal_in', ask, section, options)) {
        const place = byMal.has(media.idMal) && placed(media, section, fresh);
        if (!place) continue;
        put(place, media.id, media.idMal);
        known[media.idMal] = section === 'anime' ? [media.id] : [media.id, place.ref];
      }
    }
    noteOfficialIds([...fresh]);
    savePairs(pairs);
    return works;
  },
  async send(send, token, changes, { options, done = () => {} }) {
    const pairs = readPairs();
    for (const section of ['anime', 'manga']) {
      const mineHere = changes.filter((c) => (section === 'anime') === c.ref.startsWith('anime:'));
      const found = new Map(Object.entries(pairs[section]).map(([id, [anilist]]) => [anilist, Number(id)]));
      const missing = mineHere.filter((c) => !c.ids.mal && c.ids.anilist && !found.has(c.ids.anilist));
      for (const m of missing.length ? await bridge(send, 'id_in', missing.map((c) => c.ids.anilist), section, options) : []) if (m.idMal) { found.set(m.id, m.idMal); pairs[section][m.idMal] = section === 'anime' ? [m.id] : [m.id, missing.find((c) => c.ids.anilist === m.id).ref]; }
      savePairs(pairs);
      for (const c of mineHere) {
        const id = c.ids.mal ?? found.get(c.ids.anilist);
        if (!id) continue;
        const status = nextStatus(MAL_NAMES[section], c);
        good(await call(send, { url: `${MAL}/${section}/${Number(id)}/my_list_status`, method: 'PUT', token, form: { ...(status ? { status } : {}), ...(c.progress ? { [section === 'anime' ? 'num_watched_episodes' : 'num_chapters_read']: String(Math.floor(c.progress)) } : {}), ...(c.score ? { score: String(Math.max(1, Math.round(c.score))) } : {}) } }, options));
        done([c]);
      }
    }
  },
};

// ───────────────────────── Trakt ─────────────────────────
const TRAKT = 'https://api.trakt.tv', TRAKT_AUTH = 'https://auth.trakt.tv/oauth';
const traktHeaders = () => ({ 'trakt-api-version': '2', 'trakt-api-key': CLIENTS.trakt });
const trakt = {
  id: 'trakt', name: 'Trakt', sections: ['cinema'], step: 0.5, way: 'code',
  begin: async ({ send }) => {
    const data = good(await call(send, { url: `${TRAKT_AUTH}/device/code`, method: 'POST', json: { client_id: CLIENTS.trakt }, headers: traktHeaders() }));
    const page = new URL(data.verification_url);
    if (page.protocol !== 'https:' || !/(^|\.)trakt\.tv$/.test(page.hostname)) throw new LinkError('service');
    return { url: page.href, code: data.user_code, pending: { device: data.device_code, every: Math.max(1, Number(data.interval) || 5), until: Date.now() + (Number(data.expires_in) || 600) * 1000 } };
  },
  /** يسأل حتى توافق أو ينتهي الرمز. `alive` تتوقف به حين تُغلق النافذة. */
  finish: async (send, pending, alive = () => true, { pause = wait } = {}) => {
    let every = pending.every;
    while (Date.now() < pending.until) {
      await pause(every * 1000);
      if (!alive()) throw new LinkError('refused');
      const out = await send({ url: `${TRAKT_AUTH}/device/token`, method: 'POST', headers: traktHeaders(), body: JSON.stringify({ code: pending.device, client_id: CLIENTS.trakt }), contentType: 'application/json' }).catch(() => ({ status: 400 }));
      if (out.status === 200) return kept(JSON.parse(out.text));
      if (out.status === 429) every += 5;
      else if (out.status !== 400) throw new LinkError(out.status === 418 ? 'refused' : 'late', out.status);
    }
    throw new LinkError('late');
  },
  // رمز التجديد يُستعمل مرة واحدة: يُحفظ الجديد قبل أي طلب آخر (index.js)
  renew: async (send, old) => kept(good(await call(send, { url: `${TRAKT_AUTH}/token`, method: 'POST', json: { grant_type: 'refresh_token', refresh_token: old.refresh, client_id: CLIENTS.trakt, redirect_uri: 'urn:ietf:wg:oauth:2.0:oob' }, headers: traktHeaders() }))),
  who: async (send, token) => { const me = good(await call(send, { url: `${TRAKT}/users/settings`, token, headers: traktHeaders() })).user; return { id: String(me.ids?.slug ?? me.username), name: me.username }; },
  async list(send, token, { options }) {
    const works = new Map();
    const read = async (path) => {
      const rows = [];
      for (let page = 1, pages = 1; page <= pages && page <= 100; page++) {
        const out = await call(send, { url: `${TRAKT}${path}?page=${page}&limit=250`, token, headers: traktHeaders() }, options);
        rows.push(...(good(out) ?? [])); pages = out.pages;
      }
      return rows;
    };
    const put = (item, kind) => {
      const it = item?.[kind], imdb = it?.ids?.imdb;
      if (!/^tt\d+$/.test(imdb ?? '')) return null;
      const ref = `cinema:${imdb}`;
      if (!works.has(ref)) works.set(ref, { ref, ids: { imdb }, kind, title: it.title ?? null, cover: `https://images.metahub.space/poster/medium/${imdb}/img`, listed: false, status: null, progress: 0, completed: false, episodes: [], score: 0, at: 0 });
      return works.get(ref);
    };
    for (const kind of ['movie', 'show']) {
      for (const row of await read(`/sync/watched/${kind}s`)) {
        const w = put(row, kind);
        if (!w) continue;
        w.at = seconds(row.last_watched_at);
        if (kind === 'movie') w.episodes = [`${w.ref}#ep:0:1`];
        else w.episodes = (row.seasons ?? []).flatMap((s) => (s.episodes ?? []).map((e) => `${w.ref}#ep:${s.number}:${e.number}`));
      }
      for (const row of await read(`/sync/watchlist/${kind}s`)) { const w = put(row, kind); if (w) { w.listed = true; w.at ||= seconds(row.listed_at); } }
      for (const row of await read(`/sync/ratings/${kind}s`)) { const w = put(row, kind); if (w) { w.score = Number(row.rating) || 0; w.at ||= seconds(row.rated_at); } }
    }
    return works;
  },
  async send(send, token, changes, { options, done = () => {} }) {
    const post = async (path, body) => good(await call(send, { url: `${TRAKT}/sync/${path}`, method: 'POST', token, json: body, headers: traktHeaders() }, options));
    // موسم 0 وحده هو الفيلم في التطبيق (cinemaEpisodeKey)
    const isFilm = (c) => Boolean(c.episodes?.length) && c.episodes.every((e) => e.season === 0);
    const split = (list, make) => ({ movies: list.filter(isFilm).map(make), shows: list.filter((c) => !isFilm(c)).map(make) });
    for (const part of chunks(changes, 100)) {
      const stamp = (at) => (at > 0 ? { watched_at: new Date(at).toISOString() } : {});
      const seen = part.filter((c) => c.episodes?.length);
      if (seen.length) await post('history', split(seen, (c) => ({ ids: { imdb: c.ids.imdb }, ...(isFilm(c) ? stamp(c.episodes[0].at) : { seasons: [...new Set(c.episodes.map((e) => e.season))].map((number) => ({ number, episodes: c.episodes.filter((e) => e.season === number).map((e) => ({ number: e.number, ...stamp(e.at) })) })) }) })));
      // لا يُعرف من المرجع أفيلم هو أم مسلسل: Trakt يأخذ النوع الذي يطابق المعرّف ويترك الآخر
      const both = (list, make) => ({ movies: list.map(make), shows: list.map(make) });
      const later = part.filter((c) => c.add && !c.episodes?.length);
      if (later.length) await post('watchlist', both(later, (c) => ({ ids: { imdb: c.ids.imdb } })));
      const rated = part.filter((c) => c.score);
      if (rated.length) await post('ratings', both(rated, (c) => ({ ids: { imdb: c.ids.imdb }, rating: Math.min(10, Math.max(1, Math.round(c.score))) })));
      done(part);
    }
  },
};

export const SERVICES = Object.freeze({ anilist, mal, trakt });
export const transport = (args) => carry(args);
/** ما يُعرض: خدمة سجّلها المالك، على جهاز يحفظ الرمز مشفّرًا. */
export const offered = () => Object.values(SERVICES).filter((s) => CLIENTS[s.id]);
