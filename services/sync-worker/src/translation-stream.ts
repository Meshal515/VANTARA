/**
 * بث الترجمة: `POST /v1/translate/text-batch` مع `stream: true` (العقد 1).
 *
 *   {"t":"region","pageHash","id","arabic","kind","mood","emphasis"}   كل فقاعة لحظة اكتمالها
 *   {"t":"page","pageHash","pageIndex","status","body"}   نهائي، بعد الحفظ
 *   {"t":"done"}
 *
 * قواعد المسار القديم كلها هنا: المحفوظ أولًا، صفحة لا تُدفع مرتين (`translation_inflight`)،
 * حجز الحصة والسقف قبل النداء، قاعدة God، والتكلفة الفعلية. الفرق أن العمل للمجموعة كلها
 * لا لكل صفحة: نداء واحد، وعدد ثابت صغير من استعلامات D1 (حد الخطة المجانية 50 للطلب).
 *
 * العميل إن انقطع لا يوقف شيئًا: العمل يكمل تحت `waitUntil` ويُحفظ، وإعادته تأخذ المحفوظ.
 */
import { DIALOGUE_FACES } from '../../../apps/web/lib/lettering-packs.js';
import { BOOK_VERSION, bookDue, buildLunaBook, growBook, harmonizeRegions, LOOKS_IDLE_LIMIT, LOOKS_MAX_PAGES, LUNA_EFFORTS, LUNA_RESPONSES_URL, lunaTierOf, matchSaved, mergeLooks, markPeak, MOMENTS_PER_CHAPTER, PEAK_WEIGHT, pagesWorthALook, pickFace, placeOf, readLunaLooks, runLunaGroup, sameName, type LunaBook, type LunaLook, type LunaMemory, type LunaRegionIn, type LunaRegionOut } from '../../../apps/web/lib/luna-core.js';
import { admit, chargeStatements, claimKeyOf, cleanTextRegionsIn, DEFAULT_MODEL, DEFAULT_MONTHLY_BUDGET_USD, enginesFor, monthOf, RESERVE_USD, savedPages, streamEngineOf, unanswered, withRest, type SavedPage, type TranslateDeps, type TranslationEnv } from './translate.ts';
import type { D1PreparedStatement } from './types.ts';

type Raw = Record<string, unknown>;

export interface StreamDeps extends TranslateDeps {
  waitUntil?: (promise: Promise<unknown>) => void;
}

interface Profile { genre: string | null; notes: string | null; pages: number; built_at_pages: number | null; looks: string | null; look_chapter: string | null; look_idle: number; quiet: number; book: string | null }
const EMPTY_PROFILE: Profile = { genre: null, notes: null, pages: 0, built_at_pages: null, looks: null, look_chapter: null, look_idle: 0, quiet: 0, book: null };
const PROFILE_COLUMNS = 'genre, notes, pages, built_at_pages, looks, look_chapter, look_idle, quiet, book';
const bookOf = (profile: Profile | null): LunaBook | null => { try { const book = JSON.parse(profile?.book ?? 'null') as LunaBook | null; return book?.v === BOOK_VERSION ? book : null; } catch { return null; } };
const looksOf = (profile: Profile | null): LunaLook[] => { try { return JSON.parse(profile?.looks ?? '[]') as LunaLook[]; } catch { return []; } };

interface Job {
  hash: string;
  index: number;
  width: number;
  height: number;
  regions: LunaRegionIn[];
  image: string | null;
  sheet: string | null;
  /** بقية سطور الصفحة حين يُطلب بعضها وحده: سياق لا يُرد. */
  beside: string[];
  saved: LunaRegionOut[] | null;
  row: SavedPage | null;
  /** ما دُفع للصفحة ولم يطلبه هذا الجهاز: يبقى محفوظًا لمن يطلبه. */
  rest: LunaRegionOut[];
}

/** صفحة محفوظة يُطلب منها ناقص أو قراءة ثانية: ليست صفحة جديدة من الحصة. */
const repairing = (job: Job) => Boolean(job.saved) || Boolean(job.row && job.regions.every((r) => r.reread));

const MEDIA = new Set(['image/jpeg', 'image/webp', 'image/png']);
const LANGS = new Set(['en', 'ja', 'ko', 'zh', 'auto']);
/** ورقة المقصوصات: ما لم يقرأه الجهاز. لا تُحفظ ولا تُسجَّل، تذهب مع النداء وتُنسى. */
const sheetOf = (raw: unknown) => {
  const sheet = raw as Raw | null | undefined;
  return sheet && MEDIA.has(String(sheet['mediaType'])) && typeof sheet['data'] === 'string' && sheet['data'].length > 0 && sheet['data'].length <= MAX_SHEET ? `data:${String(sheet['mediaType'])};base64,${sheet['data']}` : null;
};
const MAX_SHEET = 1_600_000;
const TIERS = new Set(['fast', 'flex']);
/** نداء وإعادته ضمن عمر الحجز (ثلاث دقائق). المقدّمة في الخلفية أصبر. */
const PROVIDER_TIMEOUT_MS = 80_000;
/** أقل من هذا كلام لا يكفي للحكم على عمل. */
const PROFILE_MIN_LINES = 6;
const BACKGROUND_TIMEOUT_MS = 170_000;
/** انتظار صفحة يترجمها طلب آخر: 25 ثانية بعشر قراءات، لا خمسين. */
const WAITS_MS = [700, 1000, 1500, 2000, 2500, 3000, 3500, 3500, 3500, 3800];
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : null);
const size = (v: unknown) => Math.min(100_000, Math.max(0, Math.round(Number(v) || 0)));

async function* textChunks(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    yield decoder.decode(value, { stream: true });
  }
}

function providerCall(env: TranslationEnv, deps: StreamDeps, timeoutMs: number) {
  return async (body: Record<string, unknown>) => {
    const res = await (deps.fetch ?? fetch)(LUNA_RESPONSES_URL, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.OPENAI_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok || !res.body) return { status: res.status === 200 ? 502 : res.status, error: await res.json().catch(() => null) };
    return { status: 200, chunks: textChunks(res.body) };
  };
}

/** ذاكرة العمل للمجموعة: أربع قراءات في رحلة واحدة. المصطلحات تُصفّى بعدها بما يظهر في النص. */
async function groupMemory(env: TranslationEnv, engines: string[], seriesRef: string, chapterKey: string, firstPage: number, profile: Profile | null): Promise<LunaMemory> {
  const [terms, characters, pages, style] = await env.DB.batch([
    env.DB.prepare('SELECT term, arabic, kind, note FROM translation_terms WHERE series_ref = ? ORDER BY updated_at LIMIT 300').bind(seriesRef),
    env.DB.prepare(
      `SELECT name, arabic, gender, voice, presence, (origin_chapter_key = ? AND origin_page_index >= ?) AS late
         FROM translation_characters WHERE series_ref = ? ORDER BY updated_at LIMIT 80`,
    ).bind(chapterKey, firstPage, seriesRef),
    env.DB.prepare(
      `SELECT summary, regions_json FROM translation_pages
        WHERE series_ref = ? AND chapter_key = ? AND page_index < ? AND engine IN (${engines.map(() => '?').join(',')})
        ORDER BY page_index DESC LIMIT 3`,
    ).bind(seriesRef, chapterKey, firstPage, ...engines),
    env.DB.prepare('SELECT notes FROM translation_style WHERE series_ref = ?').bind(seriesRef),
  ]);
  const previous = [...((pages?.results ?? []) as Array<{ summary: string | null; regions_json: string }>)].reverse();
  const recent: LunaMemory['recent'] = [];
  for (const page of previous.slice(-1)) {
    try {
      for (const r of JSON.parse(page.regions_json) as LunaRegionOut[]) if (r.arabic) recent.push({ speaker: r.speaker, arabic: r.arabic });
    } catch { /* صفحة محفوظة تالفة لا تُسقط الترجمة */ }
  }
  return {
    terms: (terms?.results ?? []) as LunaMemory['terms'],
    characters: (characters?.results ?? []) as LunaMemory['characters'],
    summaries: previous.map((p) => p.summary).filter((s): s is string => Boolean(s)),
    recent: recent.slice(-12),
    profile: profile?.notes ?? null,
    book: bookOf(profile),
    looks: looksOf(profile),
    quiet: Boolean(profile?.quiet),
    style: ((style?.results?.[0] as { notes?: string } | undefined)?.notes) ?? null,
  };
}

const NAME_KINDS = new Set(['name', 'place', 'organization']);

/**
 * الأسماء الجديدة تُثبَّت أولًا (أول من يحفظ يثبت)، ثم يُقرأ ما ثبت: دفعة موازية سبقت باسم
 * مختلف تُصحَّح هذه الصفحات على اسمها قبل حفظها.
 */
async function settleNames(env: TranslationEnv, seriesRef: string, chapterKey: string, page: number, terms: Raw[], characters: Raw[], now: number) {
  const named = terms.flatMap((t) => {
    const term = text(t['term'], 120)?.trim();
    const arabic = text(t['arabic'], 120)?.trim();
    return term && arabic ? [{ term, arabic, kind: text(t['kind'], 20), note: text(t['note'], 200) }] : [];
  });
  const people = characters.flatMap((c) => {
    const name = text(c['name'], 120)?.trim();
    const arabic = text(c['arabic'], 120)?.trim();
    return name && arabic ? [{ name, arabic, gender: text(c['gender'], 10) }] : [];
  });
  if (!named.length && !people.length) return [];
  const [, , names] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO translation_terms (series_ref, term, arabic, kind, note, origin, updated_at, origin_chapter_key, origin_page_index)
       SELECT ?1, j.value ->> 'term', COALESCE((SELECT c.arabic FROM translation_characters c WHERE c.series_ref = ?1 AND lower(c.name) = lower(j.value ->> 'term') ORDER BY c.updated_at LIMIT 1), j.value ->> 'arabic'), j.value ->> 'kind', j.value ->> 'note', 'model', ?2, ?3, ?4 FROM json_each(?5) j
        WHERE NOT EXISTS (SELECT 1 FROM translation_terms t WHERE t.series_ref = ?1 AND lower(t.term) = lower(j.value ->> 'term'))
       ON CONFLICT (series_ref, term) DO NOTHING`,
    ).bind(seriesRef, now, chapterKey, page, JSON.stringify(named)),
    env.DB.prepare(
      `INSERT INTO translation_characters (series_ref, name, arabic, gender, voice, updated_at, origin_chapter_key, origin_page_index)
       SELECT ?1, j.value ->> 'name', COALESCE((SELECT t.arabic FROM translation_terms t WHERE t.series_ref = ?1 AND lower(t.term) = lower(j.value ->> 'name') ORDER BY t.updated_at LIMIT 1), j.value ->> 'arabic'), j.value ->> 'gender', NULL, ?2, ?3, ?4 FROM json_each(?5) j WHERE true
       ON CONFLICT (series_ref, name) DO UPDATE SET gender = excluded.gender
        WHERE (translation_characters.gender IS NULL OR translation_characters.gender = 'unknown') AND excluded.gender IS NOT NULL`,
    ).bind(seriesRef, now, chapterKey, page, JSON.stringify(people)),
    // الاسم الواحد قد يأتي مرة شخصية ومرة مصطلحًا، وبحرف كبير أو صغير: الأقدم حفظًا يثبت لكلها
    env.DB.prepare(
      `SELECT lower(term) AS name, arabic, updated_at AS at FROM translation_terms WHERE series_ref = ?1 AND lower(term) IN (SELECT value FROM json_each(?2))
       UNION ALL SELECT lower(name), arabic, updated_at FROM translation_characters WHERE series_ref = ?1 AND lower(name) IN (SELECT value FROM json_each(?2))
       ORDER BY at DESC`,
    ).bind(seriesRef, JSON.stringify([...named.map((t) => t.term.toLowerCase()), ...people.map((c) => c.name.toLowerCase())])),
  ]);
  // الترتيب من الأحدث إلى الأقدم: آخر ما يُكتب في الخريطة هو الأقدم
  const kept = new Map(((names?.results ?? []) as Array<{ name: string; arabic: string }>).map((r) => [r.name, r.arabic]));
  return [
    ...named.filter((t) => t.kind && NAME_KINDS.has(t.kind)).map((t) => ({ from: t.arabic, to: kept.get(t.term.toLowerCase()) ?? t.arabic })),
    ...people.map((c) => ({ from: c.arabic, to: kept.get(c.name.toLowerCase()) ?? c.arabic })),
  ];
}

/** `pages` فُحصت في `handleTranslateTextBatch`: بصمات مختلفة، عمل وفصل ولغة وسرعة واحدة. */
export function handleTranslateTextStream(pages: Raw[], options: { background: boolean; urgent: boolean }, env: TranslationEnv, userId: string, now: number, deps: StreamDeps = {}): Response {
  const stream = new TransformStream<Uint8Array, Uint8Array>();
  const writer = stream.writable.getWriter();
  const encoder = new TextEncoder();
  // لا ننتظر القارئ: عميل بطيء أو منقطع لا يوقف قراءة المزوّد ولا الحفظ
  const send = (event: unknown) => { writer.write(encoder.encode(`${JSON.stringify(event)}\n`)).catch(() => {}); };
  const after: Array<() => Promise<void>> = [];
  const work = translateGroup(pages, options, env, userId, now, deps, send, (job) => after.push(job))
    .catch((error: unknown) => { console.error('translate-stream', error instanceof Error ? error.message : 'failed'); })
    .then(async () => {
      send({ t: 'done' });
      writer.close().catch(() => {});
      // طابع العمل بعد أن أُغلق الرد: لا ينتظره أحد
      for (const job of after) await job().catch(() => {});
    });
  deps.waitUntil?.(work);
  return new Response(stream.readable, {
    status: 200,
    // no-transform: لا ضغط على الحافة يجمع الأسطر
    headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-cache, no-transform', 'x-accel-buffering': 'no' },
  });
}

async function translateGroup(pages: Raw[], options: { background: boolean; urgent: boolean }, env: TranslationEnv, userId: string, now: number, deps: StreamDeps, send: (event: unknown) => void, later: (job: () => Promise<void>) => void): Promise<void> {
  const first = pages[0]!;
  const seriesRef = String(first['seriesRef']).slice(0, 200);
  const chapterKey = String(first['chapterKey']).slice(0, 250);
  const fast = first['speed'] === 'fast';
  const engines = enginesFor(env, fast);
  const engine = fast ? `${streamEngineOf(env)}:fast` : streamEngineOf(env);
  // متغير البيئة يغلب اختيار النواة، و`default` فيه يعيد العادية
  const wanted = (options.background ? env.TRANSLATE_BACKGROUND_TIER : options.urgent ? env.TRANSLATE_SERVICE_TIER : null) ?? lunaTierOf(options) ?? '';
  const tier = TIERS.has(wanted) ? wanted : null;

  const call = providerCall(env, deps, options.background ? BACKGROUND_TIMEOUT_MS : PROVIDER_TIMEOUT_MS);
  const open = new Map<string, Job>();
  let profile: Profile | null = null;
  const finish = (job: Job, status: number, body: Raw) => {
    if (!open.delete(job.hash)) return;
    send({ t: 'page', pageHash: job.hash, pageIndex: job.index, status, body: status === 200 ? { ...body, work: { genre: profile?.genre ?? null, looks: looksOf(profile), quiet: Boolean(profile?.quiet), face: bookOf(profile)?.face ?? null } } : body });
  };
  const sendRegions = (job: Job, regions: LunaRegionOut[]) => {
    for (const r of regions) send({ t: 'region', pageHash: job.hash, id: r.id, arabic: r.arabic, kind: r.kind, mood: r.mood ?? 'calm', emphasis: r.emphasis ?? [], ...(r.left ? { left: r.left } : {}), ...(r.lang ? { source: r.source, lang: r.lang } : {}) });
  };
  const finishSaved = (job: Job, row: SavedPage, regions: LunaRegionOut[]) => finish(job, 200, { engine: row.engine, cached: true, regions, summary: row.summary });
  /** يطابق المحفوظ بمناطق الطلب. صحيح = اكتملت الصفحة. ناقص يبقى في `job.saved` ليُسأل عن ناقصه. */
  const useSaved = (job: Job, row: SavedPage | undefined): boolean => {
    if (!row) return false;
    // المعرّف ثم النص: جهاز بلا نسخة محلية يقرأ الصفحة بمحرك أحدث لا يدفع لما دُفع
    const { regions, rest } = matchSaved(job.regions, JSON.parse(row.regions_json) as LunaRegionOut[]);
    // حتى بلا تطابق: الجديد يُحفظ في الصف الذي سيُقرأ لاحقًا، لا في صف يحجبه أفضل منه
    job.row = row;
    job.rest = rest;
    if (!regions.length) return false;
    if (!job.saved) sendRegions(job, regions);
    job.saved = regions;
    if (unanswered(job.regions, regions).length) return false;
    finishSaved(job, row, regions);
    return true;
  };

  for (const p of pages) {
    const image = p['image'] as Raw;
    const width = size(image['width']);
    const height = size(image['height']);
    const media = MEDIA.has(String(image['mediaType'])) ? String(image['mediaType']) : null;
    const data = typeof image['data'] === 'string' ? image['data'] : '';
    const job: Job = {
      hash: String(p['pageHash']), index: Number(p['pageIndex']), width, height, saved: null, rest: [], row: null,
      regions: width && height ? (cleanTextRegionsIn(p['regions'], width, height) as LunaRegionIn[]).filter((r) => r.source || (r.crop && sheetOf(p['sheet']))) : [],
      image: media && data ? `data:${media};base64,${data}` : null,
      sheet: sheetOf(p['sheet']),
      beside: (Array.isArray(p['beside']) ? (p['beside'] as Raw[]) : []).slice(0, 40).flatMap((r) => (typeof r?.['source'] === 'string' && r['source'].trim() ? [r['source'].trim().slice(0, 300)] : [])),
    };
    open.set(job.hash, job);
    if (!media || !width || !height) finish(job, 400, { error: 'bad_image' });
    else if (!job.regions.length) finish(job, 200, { engine, cached: false, regions: [], summary: null });
  }

  const held: string[] = [];
  let release: D1PreparedStatement | null = null;
  let released = false;
  try {
    if (!open.size) return;
    const [saved, known] = await Promise.all([
      savedPages(env, [...open.keys()], engines),
      env.DB.prepare(`SELECT ${PROFILE_COLUMNS} FROM translation_profiles WHERE series_ref = ?`).bind(seriesRef).first<Profile>(),
    ]);
    profile = known;
    for (const job of [...open.values()]) useSaved(job, saved.get(job.hash));
    if (!open.size) return;
    if (!env.OPENAI_API_KEY) {
      for (const job of [...open.values()]) {
        if (job.saved && job.row) finishSaved(job, job.row, job.saved); else finish(job, 503, { error: 'translation_not_configured' });
      }
      return;
    }

    // حجز الصفحات كلها بجملة واحدة. حجز أقدم من ثلاث دقائق يتيم (كما في claimPage)
    const claimKey = claimKeyOf(engine);
    const claimed = await env.DB.prepare(
      `INSERT INTO translation_inflight (page_hash, engine, started_at) SELECT value, ?1, ?2 FROM json_each(?3) WHERE true
       ON CONFLICT (page_hash, engine) DO UPDATE SET started_at = excluded.started_at WHERE translation_inflight.started_at < ?4
       RETURNING page_hash`,
    ).bind(claimKey, now, JSON.stringify([...open.keys()]), now - 180_000).all<{ page_hash: string }>();
    held.push(...claimed.results.map((r) => r.page_hash));
    release = env.DB.prepare('DELETE FROM translation_inflight WHERE engine = ? AND page_hash IN (SELECT value FROM json_each(?))').bind(claimKey, JSON.stringify(held));
    const mine = [...open.values()].filter((job) => held.includes(job.hash));
    const theirs = [...open.values()].filter((job) => !held.includes(job.hash));

    await Promise.all([
      waitForOthers(theirs),
      (async () => {
        if (!mine.length) return;
        // من سبقنا قد يكون حفظ وأطلق حجزه بين قراءتنا وحجزنا
        const again = await savedPages(env, mine.map((job) => job.hash), engines);
        await translate(mine.filter((job) => !useSaved(job, again.get(job.hash))));
      })(),
    ]);
  } finally {
    if (held.length && release && !released) await release.run().catch(() => {});
    for (const job of [...open.values()]) finish(job, 503, { error: 'storage_failed' });
  }

  /**
   * دفتر العمل. يُحجز البناء بجملة واحدة (دفعات متوازية لا تبنيه مرتين)، ويُكتب مع أول دفعة فيها كلام كافٍ لا بعدها، من الأصل
   * وحده. ثم يكبر بعد نحو فصل من صفحات محفوظة، فيرى العمل لا دفعته. `memory` تتغير في مكانها: محرّر هذه الدفعة يقرأ به.
   */
  async function writeBook(lines: Array<{ source: string; arabic?: string | null }>, memory: LunaMemory): Promise<void> {
    if (lines.length < PROFILE_MIN_LINES) return;
    const [, claimed, mine, neighbours, saved] = await env.DB.batch<Raw>([
      env.DB.prepare('INSERT OR IGNORE INTO translation_profiles (series_ref, pages, updated_at) VALUES (?, 0, ?)').bind(seriesRef, now),
      env.DB.prepare(
        `UPDATE translation_profiles SET building_at = ?2 WHERE series_ref = ?1 AND (building_at IS NULL OR building_at < ?2 - 180000)
            AND (book IS NULL OR json_extract(book, '$.v') IS NOT ?3 OR pages >= MAX(24, COALESCE(built_at_pages, 0) * 4))
            AND EXISTS (SELECT 1 FROM translation_spend s WHERE s.month = ?4 AND s.usd + s.reserved < ?5)`,
      ).bind(seriesRef, now, BOOK_VERSION, monthOf(now), Number(env.TRANSLATE_MONTHLY_BUDGET_USD) || DEFAULT_MONTHLY_BUDGET_USD),
      env.DB.prepare('SELECT book FROM translation_profiles WHERE series_ref = ?').bind(seriesRef),
      env.DB.prepare("SELECT json_extract(book, '$.face') AS face FROM translation_profiles WHERE series_ref != ? AND book IS NOT NULL ORDER BY updated_at DESC LIMIT 8").bind(seriesRef),
      env.DB.prepare(`SELECT regions_json FROM translation_pages WHERE series_ref = ? AND engine IN (${engines.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 14`).bind(seriesRef, ...engines),
    ]);
    if (!Number(claimed!.meta.changes ?? 0)) return;
    const old = bookOf((mine!.results[0] ?? null) as unknown as Profile | null);
    const seen = old ? (saved!.results as Array<{ regions_json: string }>).reverse().flatMap((p) => { try { return (JSON.parse(p.regions_json) as LunaRegionOut[]).filter((r) => r.arabic && r.kind !== 'sign'); } catch { return []; } }) : [];
    const built = await buildLunaBook({
      title: text(first['seriesTitle'], 200), lines: seen.length >= lines.length ? seen : lines, earlier: old, characters: memory.characters.slice(0, 24), faces: DIALOGUE_FACES,
      tier: options.background ? tier : old ? null : 'fast', model: env.TRANSLATE_MODEL || DEFAULT_MODEL, call,
    }).catch(() => ({ usd: 0, book: undefined }));
    if (!built.book) {
      await env.DB.batch([env.DB.prepare('UPDATE translation_profiles SET building_at = NULL WHERE series_ref = ?').bind(seriesRef), ...chargeStatements(env, userId, now, built.usd)]);
      return;
    }
    const book = growBook(old, built.book);
    book.face ??= pickFace(book.faces, (neighbours!.results as Array<{ face: string | null }>).flatMap((n) => n.face ?? []));
    Object.assign(memory, { book, quiet: book.quiet });
    profile = { ...(profile ?? EMPTY_PROFILE), genre: book.genre, quiet: book.quiet ? 1 : 0, book: JSON.stringify(book) };
    await env.DB.batch([
      env.DB.prepare('UPDATE translation_profiles SET genre = ?, notes = ?, quiet = ?, book = ?, built_at_pages = pages, building_at = NULL, updated_at = ? WHERE series_ref = ?').bind(book.genre, book.hand, book.quiet ? 1 : 0, JSON.stringify(book), now, seriesRef),
      ...chargeStatements(env, userId, now, built.usd),
    ]);
  }

  /** صفحات أُضيفت. ودفتر لم يُبنَ مع الدفعة (كلامها كان في مقصوصات) أو حان أن يكبر: الآن، والرد مغلق. */
  async function learnWork(done: Array<{ regions: LunaRegionOut[] }>, memory: LunaMemory): Promise<void> {
    const row = await env.DB.prepare(
      `INSERT INTO translation_profiles (series_ref, pages, updated_at) VALUES (?1, ?2, ?3)
       ON CONFLICT (series_ref) DO UPDATE SET pages = pages + ?2, updated_at = ?3 RETURNING book, pages, built_at_pages`,
    ).bind(seriesRef, done.length, now).first<Profile>();
    if (bookDue({ book: bookOf(row), pages: row?.pages ?? 0, builtAt: row?.built_at_pages ?? null })) await writeBook(done.flatMap((d) => d.regions.filter((r) => r.arabic && r.kind !== 'sign')), memory);
  }

  async function waitForOthers(jobs: Job[]): Promise<void> {
    const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    let waiting = jobs;
    for (const ms of waiting.length ? WAITS_MS : []) {
      await sleep(ms);
      const rows = await savedPages(env, waiting.map((job) => job.hash), engines);
      waiting = waiting.filter((job) => !useSaved(job, rows.get(job.hash)));
      if (!waiting.length) return;
    }
    for (const job of waiting) finish(job, 503, { error: 'busy' });
  }

  async function translate(jobs: Job[]): Promise<void> {
    if (!jobs.length) return;
    const keepSaved = (list: Job[], status: number, body: Raw) => {
      for (const job of list) if (job.saved && job.row) finishSaved(job, job.row, job.saved); else finish(job, status, body);
    };
    const repairs = jobs.filter(repairing);
    let asked = jobs;
    let fresh = jobs.length - repairs.length;
    let ticket = await admit(env, userId, now, chapterKey, fresh, RESERVE_USD * asked.length);
    if (ticket instanceof Response && fresh && repairs.length) {
      // الحصة لا تمنع إكمال صفحة محفوظة ناقصة: سقف الشهر وحده يمنعه
      keepSaved(jobs.filter((job) => !repairing(job)), ticket.status, (await ticket.json()) as Raw);
      asked = repairs;
      fresh = 0;
      ticket = await admit(env, userId, now, chapterKey, 0, RESERVE_USD * asked.length);
    }
    if (ticket instanceof Response) return keepSaved(asked, ticket.status, (await ticket.json()) as Raw);

    let usd = 0;
    try {
      const ordered = [...asked].sort((a, b) => a.index - b.index);
      const memory = await groupMemory(env, engines, seriesRef, chapterKey, ordered[0]!.index, profile);
      const byHash = new Map(ordered.map((job) => [job.hash, job]));
      // عمل جديد: دفتره يُكتب من أصل هذه الصفحات وترجمتها جارية، فلا تنتظره فقاعة
      const book = memory.book ? null : writeBook(ordered.flatMap((job) => job.regions.filter((r) => /\p{L}{2}/u.test(r.source)).map((r) => ({ source: r.source }))), memory).catch(() => {});
      const chapterNumber = first['chapterNumber'] != null && Number.isFinite(Number(first['chapterNumber'])) ? Number(first['chapterNumber']) : null;
      const before = pages.find((p) => p['pageHash'] === ordered[0]!.hash)?.['before'];
      const result = await runLunaGroup({
        pages: ordered.map((job) => ({ key: job.hash, number: job.index + 1, regions: job.regions, ...(job.saved ? { saved: job.saved } : {}), ...(job.image ? { image: job.image } : {}), ...(job.sheet ? { sheet: job.sheet } : {}), ...(job.beside.length ? { beside: job.beside } : {}) })),
        context: {
          seriesTitle: text(first['seriesTitle'], 200),
          chapterNumber,
          sourceLang: LANGS.has(String(first['sourceLang'])) ? String(first['sourceLang']) : 'auto',
          before: Array.isArray(before) ? before.filter((s): s is string => typeof s === 'string').slice(-12).map((s) => s.slice(0, 300)) : [],
        },
        memory,
        sleep: deps.sleep,
        review: !fast && env.TRANSLATE_REVIEW !== 'off',
        // الصفحة المقروءة الآن لا يتبدل نصها أمام عينه
        polish: !options.urgent,
        ready: book,
        // قيس: low يؤخر أول فقاعة من 1.1 إلى 3.7 ث (p50) بلا مكسب ظاهر. التفكير لنظرة المحرّر، بعد أن يُعرض العربي
        effort: !fast && LUNA_EFFORTS.includes(env.TRANSLATE_EFFORT ?? '') ? env.TRANSLATE_EFFORT! : 'none',
        tier,
        model: env.TRANSLATE_MODEL || DEFAULT_MODEL,
        call,
        onRegion: (hash, region) => send({ t: 'region', pageHash: hash, ...region }),
      });
      usd = result.usd;

      const done: Array<{ job: Job; regions: LunaRegionOut[]; summary: string | null }> = [];
      const failed: Array<{ job: Job; status: number; error: string }> = [];
      for (const [hash, page] of result.pages) {
        const job = byHash.get(hash)!;
        if ('error' in page) failed.push({ job, status: page.status, error: page.error });
        else if (!page.fresh && job.saved && job.row) finishSaved(job, job.row, job.saved);
        else done.push({ job, regions: page.regions, summary: page.summary ?? job.row?.summary ?? null });
      }
      const pairs = done.length ? await settleNames(env, seriesRef, chapterKey, ordered[0]!.index, result.terms, result.characters, now).catch(() => []) : [];
      if (pairs.length) for (const d of done) d.regions = harmonizeRegions(d.regions, pairs);

      if (result.moment && done.length) {
        // ميزانية الفصل لا الدفعة: دفعات متوازية لا تعبرها معًا، وما رُدّ يبقى نصه عاديًا
        const { weight, fx } = result.moment;
        const at = done.find((d) => d.regions.some((r) => r.recipe))?.job.index ?? ordered[0]!.index;
        const kept = await env.DB.prepare(
          `INSERT INTO translation_moments (series_ref, chapter_key, page_index, fx, weight, created_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6
            WHERE (SELECT COUNT(*) FROM translation_moments WHERE series_ref = ?1 AND chapter_key = ?2 AND fx = ?4) < ?7
           ON CONFLICT (series_ref, chapter_key, page_index) DO NOTHING`,
        ).bind(seriesRef, chapterKey, at, fx ? 1 : 0, Math.round(weight), now, MOMENTS_PER_CHAPTER).run().catch(() => null);
        if (!Number(kept?.meta.changes ?? 0)) for (const d of done) d.regions = d.regions.map(({ recipe: _spent, ...plain }) => plain);
        else {
          // خط الذروة: مرة في الفصل، وهذه إن لم تسبقها لحظة بوزنها
          const first = weight >= PEAK_WEIGHT && (await env.DB.prepare('SELECT COUNT(*) AS n FROM translation_moments WHERE series_ref = ? AND chapter_key = ? AND weight >= ?')
            .bind(seriesRef, chapterKey, PEAK_WEIGHT).first<{ n: number }>().catch(() => null))?.n === 1;
          for (const d of done) d.regions = markPeak(d.regions, first);
        }
      }

      // المحرّر قد يكتب «Gwak» لمن حُفظ «Gwak Cheon»: يُردّ إلى اسمه المحفوظ
      const people = [...memory.characters.map((c) => c.name), ...result.characters.map((c) => String(c['name'] ?? ''))];
      const heard = result.presences.map((p) => ({ ...p, name: people.find((n) => sameName(n, p.name)) ?? p.name }));
      if (heard.length) {
        await env.DB.prepare(
          `UPDATE translation_characters SET presence = (SELECT j.value ->> 'presence' FROM json_each(?1) j WHERE lower(j.value ->> 'name') = lower(translation_characters.name))
            WHERE series_ref = ?2 AND lower(name) IN (SELECT lower(j.value ->> 'name') FROM json_each(?1) j
              WHERE translation_characters.presence IS NULL OR (translation_characters.presence = 'lord' AND j.value ->> 'presence' = 'inhuman'))`,
        ).bind(JSON.stringify(heard), seriesRef).run().catch(() => null);
      }

      const unused = failed.filter((f) => !repairing(f.job)).length;
      const statements = [
        env.DB.prepare(
          `INSERT INTO translation_pages (page_hash, engine, series_ref, chapter_key, page_index, source_lang, width, height, regions_json, summary, created_by, created_at)
           SELECT j.value ->> 'hash', j.value ->> 'engine', ?1, ?2, j.value ->> 'index', ?3, j.value ->> 'width', j.value ->> 'height', j.value ->> 'regions', j.value ->> 'summary', ?4, ?5
             FROM json_each(?6) j WHERE true
           ON CONFLICT (page_hash, engine) DO UPDATE SET regions_json = excluded.regions_json, summary = COALESCE(translation_pages.summary, excluded.summary)`,
        ).bind(seriesRef, chapterKey, text(first['sourceLang'], 8) ?? 'auto', userId, now, JSON.stringify(done.map(({ job, regions, summary }) => ({
          hash: job.hash, engine: job.row?.engine ?? engine, index: job.index, width: job.width, height: job.height, regions: JSON.stringify(withRest(job.rest, regions.map((r) => ({ ...r, at: job.regions.find((x) => x.id === r.id)?.at ?? null })))), summary,
        })))),
        ...ticket.settle(usd, unused),
        // الحجز يُطلق مع الحفظ نفسه: لا لحظة تكون فيها الصفحة بلا حجز وبلا ترجمة
        release!,
      ];
      try { await env.DB.batch(statements); }
      catch {
        // مدفوعة ومعروضة: محاولة ثانية قبل أن تُدفع من جديد
        await (deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))))(300);
        await env.DB.batch(statements);
      }
      ticket.committed();
      released = true;
      const model = result.model ?? env.TRANSLATE_MODEL ?? DEFAULT_MODEL;
      for (const d of done) finish(d.job, 200, { engine: d.job.row?.engine ?? engine, cached: false, regions: d.regions, summary: d.summary, model, perf: { ...result.perf, batchWaitMs: 0 } });
      for (const f of failed) keepSaved([f.job], f.status, { error: f.error });
      // مرة لكل فصل حتى يُعرف العمل: أي صفحات نريد أن نرى أصحابها؟ العميل يرسل مصغّراتها إن كانت جاهزة
      const faces = profile && profile.look_idle < LOOKS_IDLE_LIMIT && ![chapterKey, `${chapterKey}#done`].includes(profile.look_chapter ?? '') ? pagesWorthALook(done.map((d) => ({ key: d.job.hash, regions: d.regions })), memory.characters) : [];
      if (faces.length) {
        const asking = await env.DB.prepare('UPDATE translation_profiles SET look_chapter = ?1 WHERE series_ref = ?2 AND (look_chapter IS NULL OR look_chapter NOT IN (?1, ?3))')
          .bind(chapterKey, seriesRef, `${chapterKey}#done`).run().catch(() => null);
        if (Number(asking?.meta.changes ?? 0)) send({ t: 'want', look: faces });
      }
      if (done.length) later(async () => { await book; await learnWork(done, memory); });
    } finally {
      await ticket.refund(usd);
    }
  }
}

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
const MAX_LOOK_IMAGE = 500_000;

/**
 * `POST /v1/translate/look`: ‏`{ seriesRef, seriesTitle, chapterKey, pages: [{ pageHash, image: { mediaType, data } }] }`.
 * جواب حدث `want`: مصغّرات صفحات قليلة تُقرأ منها ألوان الشخصيات. مرة واحدة لكل فصل طلبناه، فلا يُدفع لتكراره.
 */
export async function handleTranslateLook(request: Request, env: TranslationEnv, userId: string, now: number, deps: StreamDeps = {}): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Raw | null;
  const seriesRef = text(body?.['seriesRef'], 200);
  const chapterKey = text(body?.['chapterKey'], 250);
  const pages = (Array.isArray(body?.['pages']) ? (body['pages'] as Raw[]) : []).slice(0, LOOKS_MAX_PAGES).flatMap((p) => {
    const image = p?.['image'] as Raw | undefined;
    const data = typeof image?.['data'] === 'string' ? image['data'] : '';
    return /^[0-9a-f]{64}$/.test(String(p?.['pageHash'])) && MEDIA.has(String(image?.['mediaType'])) && data && data.length <= MAX_LOOK_IMAGE
      ? [{ hash: String(p['pageHash']), image: `data:${String(image!['mediaType'])};base64,${data}` }] : [];
  });
  if (!seriesRef || !chapterKey || !pages.length) return reply({ error: 'bad_request' }, 400);
  if (!env.OPENAI_API_KEY) return reply({ error: 'translation_not_configured' }, 503);
  const claimed = await env.DB.prepare(`UPDATE translation_profiles SET look_chapter = ? WHERE series_ref = ? AND look_chapter = ? RETURNING ${PROFILE_COLUMNS}`)
    .bind(`${chapterKey}#done`, seriesRef, chapterKey).all<Profile>();
  const profile = claimed.results[0];
  if (!profile) return reply({ skipped: true });
  const ticket = await admit(env, userId, now, chapterKey, 0);
  if (ticket instanceof Response) return ticket;
  let usd = 0;
  try {
    const [saved, people] = await Promise.all([
      savedPages(env, pages.map((p) => p.hash), enginesFor(env, true)),
      env.DB.prepare('SELECT name, gender FROM translation_characters WHERE series_ref = ? ORDER BY updated_at LIMIT 40').bind(seriesRef).all<{ name: string; gender: string | null }>(),
    ]);
    const seen = pages.flatMap((p) => {
      const row = saved.get(p.hash);
      return row ? [{ image: p.image, lines: (JSON.parse(row.regions_json) as LunaRegionOut[]).filter((r) => r.arabic).map((r) => r.source) }] : [];
    });
    if (!seen.length) return reply({ skipped: true });
    const known = looksOf(profile);
    const read = await readLunaLooks({ title: text(body?.['seriesTitle'], 200), pages: seen, characters: people.results, known, model: env.TRANSLATE_MODEL || DEFAULT_MODEL, call: providerCall(env, deps, PROVIDER_TIMEOUT_MS) });
    usd = read.usd;
    const looks = mergeLooks(known, read.looks);
    const changed = JSON.stringify(looks) !== JSON.stringify(known);
    await env.DB.batch([
      env.DB.prepare("UPDATE translation_profiles SET looks = ?, look_idle = CASE WHEN ? THEN 0 ELSE look_idle + ? END WHERE series_ref = ? AND COALESCE(looks, '') = ?")
        .bind(JSON.stringify(looks), changed ? 1 : 0, usd > 0 ? 1 : 0, seriesRef, profile.looks ?? ''),
      ...ticket.settle(usd),
    ]);
    ticket.committed();
    return reply({ looks });
  } finally {
    await ticket.refund(usd);
  }
}
