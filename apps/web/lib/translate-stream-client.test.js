import { describe, expect, it, vi } from 'vitest';
import { createTextBatcher } from './translate-batch.js';

/** طرف العميل من البث: ما يراه القارئ من فقاعات ووعود، على خادم NDJSON بديل نتحكم بلحظاته. */
const page = (i, over = {}) => ({ pageHash: `h${i}`, seriesRef: 's', chapterKey: 'c', pageIndex: i, sourceLang: 'en', image: { data: '' }, regions: [{ id: 'a', source: `A${i}` }, { id: 'b', source: `B${i}` }], ...over });
const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

function server({ ndjson = true } = {}) {
  const calls = [];
  const streamRequest = async (path, body) => {
    let control;
    const stream = new ReadableStream({ start(c) { control = c; } });
    const push = (event) => control.enqueue(new TextEncoder().encode(`${JSON.stringify(event)}\n`));
    const call = { path, body, region: (i, id, arabic = `${id}${i}`) => push({ t: 'region', pageHash: `h${i}`, id, arabic, kind: 'speech' }),
      page: (i, status = 200, reply = { regions: [{ id: 'a', arabic: `a${i}`, kind: 'speech' }, { id: 'b', arabic: `b${i}`, kind: 'speech' }] }) => push({ t: 'page', pageHash: `h${i}`, status, body: reply }),
      bytes: (chunk) => control.enqueue(chunk), end: () => control.close(), cut: () => control.error(new Error('gone')) };
    calls.push(call);
    if (!ndjson) return { status: 200, response: Response.json({ pages: body.pages.map((p) => ({ pageHash: p.pageHash, status: 200, body: { regions: [] } })) }) };
    return { status: 200, response: new Response(stream, { headers: { 'content-type': 'application/x-ndjson; charset=utf-8' } }) };
  };
  return { calls, streamRequest };
}
const never = async () => { throw new Error('old path must not be used'); };

describe('streaming batcher', () => {
  it('a visible page goes alone at once, and its bubbles arrive before the page does', async () => {
    const s = server();
    const seen = [];
    let done = false;
    const wait = createTextBatcher(never, { streamRequest: s.streamRequest }).enqueueTextPage(page(1), { interactive: true, onRegion: (r) => seen.push(r) }).then((r) => { done = true; return r; });
    await tick();
    expect(s.calls[0].body).toMatchObject({ stream: true, urgent: true, pages: [{ pageHash: 'h1' }] });
    s.calls[0].region(1, 'a');
    await tick();
    expect(seen).toMatchObject([{ id: 'a', arabic: 'a1', kind: 'speech' }]);
    expect(done).toBe(false);
    s.calls[0].region(1, 'b'); s.calls[0].page(1); s.calls[0].end();
    expect(await wait).toMatchObject({ status: 200, body: { regions: [{ id: 'a' }, { id: 'b' }] }, lunaPerf: { pagesPerBatch: 1 } });
    expect(seen).toHaveLength(2);
  });

  it('events split anywhere, even inside an Arabic letter, still arrive whole', async () => {
    const s = server();
    const seen = [];
    const wait = createTextBatcher(never, { streamRequest: s.streamRequest }).enqueueTextPage(page(1), { interactive: true, onRegion: (r) => seen.push(r.arabic) });
    await tick();
    const call = s.calls[0];
    const bytes = new TextEncoder().encode(`${JSON.stringify({ t: 'region', pageHash: 'h1', id: 'a', arabic: 'مرحبًا', kind: 'speech' })}\nسطر تالف\n`);
    for (const byte of bytes) call.bytes(Uint8Array.of(byte));
    call.page(1); call.end();
    await wait;
    expect(seen).toEqual(['مرحبًا']);
  });

  it('the same page asked twice is one request; the late asker is told what already arrived', async () => {
    const s = server();
    const b = createTextBatcher(never, { streamRequest: s.streamRequest, waitMs: 0 });
    const first = b.enqueueTextPage(page(1));
    await tick();
    s.calls[0].region(1, 'a');
    await tick();
    const late = [];
    const second = b.enqueueTextPage(page(1), { interactive: true, onRegion: (r) => late.push(r.id) });
    expect(late).toEqual(['a']);
    s.calls[0].region(1, 'b'); s.calls[0].page(1); s.calls[0].end();
    expect((await first).body).toBe((await second).body);
    expect(late).toEqual(['a', 'b']);
    expect(s.calls).toHaveLength(1);
  });

  it('a queued page the reader reaches jumps the queue instead of being sent twice', async () => {
    const s = server();
    const b = createTextBatcher(never, { streamRequest: s.streamRequest, chunkWaitMs: 4000, expectMore: () => 9 });
    void b.enqueueTextPage(page(1)); void b.enqueueTextPage(page(2));
    await tick();
    expect(s.calls).toHaveLength(0);
    void b.enqueueTextPage(page(2), { interactive: true });
    await tick();
    expect(s.calls.map((c) => c.body.pages.map((p) => p.pageHash))).toEqual([['h2']]);
  });

  it('more regions than the running request carries: asked after it, not joined to it', async () => {
    const s = server();
    const b = createTextBatcher(never, { streamRequest: s.streamRequest, waitMs: 0 });
    void b.enqueueTextPage(page(1), { interactive: true });
    void b.enqueueTextPage(page(1, { regions: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }), { interactive: true });
    await tick();
    expect(s.calls).toHaveLength(1);
    s.calls[0].page(1); s.calls[0].end();
    await tick();
    expect(s.calls[1].body.pages[0].regions).toHaveLength(3);
  });

  it('abort cancels what was not sent; what was sent still completes', async () => {
    const s = server();
    const b = createTextBatcher(never, { streamRequest: s.streamRequest, chunkWaitMs: 4000, expectMore: () => 9 });
    const queued = new AbortController();
    const waiting = b.enqueueTextPage(page(1), { signal: queued.signal });
    queued.abort();
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
    const live = new AbortController();
    const sent = b.enqueueTextPage(page(2), { interactive: true, signal: live.signal });
    await tick();
    live.abort();
    s.calls[0].page(2); s.calls[0].end();
    expect((await sent).status).toBe(200);
    expect(s.calls).toHaveLength(1);
  });

  it('a line that dies mid-way keeps the pages that finished and reports the rest as offline', async () => {
    const s = server();
    const b = createTextBatcher(never, { streamRequest: s.streamRequest, waitMs: 5 });
    const [one, two] = [b.enqueueTextPage(page(1)), b.enqueueTextPage(page(2))];
    await tick(20);
    s.calls[0].page(1);
    await tick();
    s.calls[0].cut();
    expect((await one).status).toBe(200);
    expect(await two).toMatchObject({ status: 0, body: { error: 'offline' } });
  });

  it('a silent line is given up on', async () => {
    const s = server();
    const wait = createTextBatcher(never, { streamRequest: s.streamRequest, idleMs: 20 }).enqueueTextPage(page(1), { interactive: true });
    expect(await wait).toMatchObject({ status: 0, body: { error: 'offline' } });
  });

  it('an old server that ignores stream, or has no batches at all, still translates', async () => {
    const plain = server({ ndjson: false });
    const onRegion = vi.fn();
    expect((await createTextBatcher(never, { streamRequest: plain.streamRequest }).enqueueTextPage(page(1), { interactive: true, onRegion })).status).toBe(200);
    expect(onRegion).not.toHaveBeenCalled();
    const request = vi.fn(async () => ({ status: 200, body: { regions: [] } }));
    const older = createTextBatcher(request, { streamRequest: async () => ({ status: 404, error: 'not_found' }) });
    expect((await older.enqueueTextPage(page(1), { interactive: true })).status).toBe(200);
    expect(request).toHaveBeenCalledWith('/v1/translate/text', expect.objectContaining({ pageHash: 'h1' }));
  });

  it('the server reason reaches the reader', async () => {
    const b = createTextBatcher(never, { streamRequest: async () => ({ status: 403, error: 'translation_locked' }) });
    expect(await b.enqueueTextPage(page(1), { interactive: true })).toMatchObject({ status: 403, body: { error: 'translation_locked' } });
  });

  it('sends the lines just before the batch, so parallel batches know what came before', async () => {
    const s = server();
    const b = createTextBatcher(never, { streamRequest: s.streamRequest, waitMs: 0 });
    void b.enqueueTextPage(page(4), { interactive: true });
    void b.enqueueTextPage(page(5), { interactive: true });
    await tick();
    expect(s.calls[0].body.pages[0].before).toBeUndefined();
    expect(s.calls[1].body.pages[0].before).toEqual(['A4', 'B4']);
  });

  it('pre-translation never delays what is being read', async () => {
    const s = server();
    const b = createTextBatcher(never, { streamRequest: s.streamRequest, maxInFlight: 2, waitMs: 0, limits: { maxPages: 1 } });
    for (const i of [1, 2, 3]) void b.enqueueTextPage(page(i), { background: true });
    await tick();
    expect(s.calls).toHaveLength(1);
    expect(s.calls[0].body.background).toBe(true);
    void b.enqueueTextPage(page(9));
    await tick(10);
    expect(s.calls[1].body.pages[0].pageHash).toBe('h9');
  });

  it('shows the faces the server asks for, only when their thumbnails are ready, and never delays the page', async () => {
    const s = server();
    const posts = [];
    const streamRequest = async (path, body) => (path.endsWith('/look') ? (posts.push(body), { status: 200, response: Response.json({}) }) : s.streamRequest(path, body));
    const b = createTextBatcher(never, { streamRequest, thumbnailOf: async (hash) => (hash === 'h1' ? { mediaType: 'image/jpeg', data: 'AAAA' } : null) });
    const wait = b.enqueueTextPage(page(1), { interactive: true });
    await tick();
    s.calls[0].bytes(new TextEncoder().encode(`${JSON.stringify({ t: 'want', look: ['h1', 'h9'] })}\n`));
    s.calls[0].page(1); s.calls[0].end();
    expect((await wait).status).toBe(200);
    await tick();
    expect(posts).toEqual([{ seriesRef: 's', seriesTitle: null, chapterKey: 'c', pages: [{ pageHash: 'h1', image: { mediaType: 'image/jpeg', data: 'AAAA' } }] }]);
  });
});
