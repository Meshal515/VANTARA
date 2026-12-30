import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker, { hashDeviceSecret } from './secure-index.ts';
import { sqliteEnv } from './test-d1.ts';
import { translationAccess } from './translation-key.ts';

/** مفتاح «خادمي» عبر البوابة الحقيقية، ومحاولات الهجوم عليه. المفتاح هنا وهمي. */
const PEPPER = 'device-pepper-for-tests-only-32-chars-x';
const OWNER = 'bedcf897-a6f0-4730-b757-402b14891ca5';
const KEY = ['sk', 'proj', 'FAKEfakeFAKEfakeFAKEfake_test-only-9xYz'].join('-');
const OPENAI = 'https://api.openai.com/v1/responses';
const phone = { deviceId: 'phone-0000-0001', deviceCredential: 'credential-of-the-test-phone-000001' };

interface Out { url: string; auth: string | null; body: string }
let outbound: Out[] = [];
let answer: (url: string) => Response;
const logs: string[] = [];
const streamed = (model = 'gpt-6-luna') => {
  const text = JSON.stringify({ lines: ['1|there|xx|speech|calm|مرحبًا.'], details: [], new_terms: [], characters: [], summaries: [] });
  const event = (type: string, data: object) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
  return new Response(event('response.output_text.delta', { delta: text }) + event('response.completed', { response: { model, usage: { input_tokens: 1000, output_tokens: 100 } } }));
};
beforeEach(() => {
  outbound = [];
  logs.length = 0;
  answer = (url) => (url.includes('/v1/models/') ? Response.json({ id: 'gpt-6-luna' }) : streamed());
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    outbound.push({ url: String(url), auth: new Headers(init?.headers).get('authorization'), body: String(init?.body ?? '') });
    return answer(String(url));
  });
  for (const level of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, level).mockImplementation((...a) => { logs.push(a.map(String).join(' ')); });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function setup(extra: Record<string, string> = {}) {
  const { env, db } = sqliteEnv({
    VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters', VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars',
    VANTARA_DEVICE_PEPPER: PEPPER, TRANSLATE_REVIEW: 'off', ...extra,
  });
  const hash = await hashDeviceSecret(phone.deviceCredential, PEPPER);
  const users = (db.prepare('SELECT user_id FROM accounts').all() as { user_id: string }[]).map((r) => r.user_id);
  for (const id of users) db.prepare('INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at) VALUES (?, ?, ?, 0, 0)').run(phone.deviceId, id, hash);
  db.prepare("UPDATE accounts SET badge = 'owner' WHERE user_id = ?").run(OWNER);
  const kept: Array<Promise<unknown>> = [];
  const call = async (method: string, path: string, body?: unknown, auth?: string) => {
    const res = await worker.fetch(new Request(`https://sync.test${path}`, { method, body: body === undefined ? null : JSON.stringify(body), headers: { 'content-type': 'application/json', ...(auth ? { authorization: auth } : {}) } }), env, { waitUntil: (p) => { kept.push(p); } });
    const text = await res.text();
    await Promise.all(kept.splice(0));
    seen.push(text);
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* NDJSON */ }
    return { status: res.status, json, text };
  };
  const seen: string[] = [];
  const bearer = async (userId: string) => `Bearer ${(await call('POST', '/v1/session', { userId, ...phone })).json.token}`;
  const owner = await bearer(OWNER);
  const others = users.filter((id) => id !== OWNER);
  const [memberId, strangerId] = [others[0]!, others[1]!];
  const [member, stranger] = [await bearer(memberId), await bearer(strangerId)];
  const PATH = '/v1/admin/translation-key';
  const key = (method: string, body?: unknown, auth = owner) => call(method, PATH, body, auth);
  let page = 0;
  /** ترجمة صفحة جديدة؛ يرجع حالة الصفحة نفسها أو حالة الرفض. */
  const translate = async (auth: string, over = {}) => {
    page += 1;
    const res = await call('POST', '/v1/translate/text-batch', { stream: true, pages: [{ pageHash: page.toString(16).padStart(64, '0'), seriesRef: 's', chapterKey: 'c', pageIndex: page, sourceLang: 'en', image: { mediaType: 'image/jpeg', data: '', width: 800, height: 1200 }, regions: [{ id: 'a', source: 'HELLO THERE', kind: 'speech', box: [0, 0, 10, 10] }], ...over }], ...over }, auth);
    const event = res.text.split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).find((e) => e?.t === 'page');
    return event ? { status: event.status as number, error: event.body.error as string | undefined } : { status: res.status, error: res.json?.error as string | undefined };
  };
  const dump = () => (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => JSON.stringify(db.prepare(`SELECT * FROM "${t.name}"`).all())).join('\n');
  return { env, db, call, key, translate, dump, seen, owner, member, stranger, memberId, strangerId };
}
const forms = [KEY, btoa(KEY), KEY.slice(3, 30), encodeURIComponent(KEY)];

describe('the owner key', () => {
  it('is checked at no cost, saved sealed, and never seen again: not in a reply, not in D1, not in a log', async () => {
    const s = await setup();
    expect((await s.key('GET')).json).toEqual({ set: false, encryption: true });
    const saved = await s.key('POST', { key: ` ${KEY}\n` });
    expect(saved.json).toMatchObject({ set: true, last4: '9xYz', who: 'me', members: [], memberUsd: null, rejected: null, spentUsd: 0, spend: [] });
    expect(outbound).toEqual([{ url: 'https://api.openai.com/v1/models/gpt-6-luna', auth: `Bearer ${KEY}`, body: '' }]);
    expect(await s.translate(s.owner)).toEqual({ status: 200, error: undefined });
    await s.key('GET');
    await s.key('PATCH', { who: 'all' });
    const everything = [s.dump(), ...s.seen, ...logs].join('\n');
    for (const form of forms) expect(everything).not.toContain(form);
    // كل حفظ بـIV جديد: المفتاح نفسه لا يعطي النص نفسه
    const first = s.db.prepare('SELECT ciphertext, iv FROM translation_keys').get() as { ciphertext: string; iv: string };
    await s.key('POST', { key: KEY });
    const second = s.db.prepare('SELECT ciphertext, iv FROM translation_keys').get() as { ciphertext: string; iv: string };
    expect(second.iv).not.toBe(first.iv);
    expect(second.ciphertext).not.toBe(first.ciphertext);
  });

  it('a refused key is not saved, and the refusal never repeats it', async () => {
    const s = await setup();
    for (const bad of ['', 'hello', 'sk-short', `${KEY} extra`, 42, null]) expect((await s.key('POST', { key: bad })).json).toEqual({ error: 'key_format' });
    expect(outbound).toHaveLength(0);
    for (const [status, body, code, expected] of [[401, { error: { message: `Incorrect API key provided: ${KEY}` } }, 'key_rejected', 400], [429, { error: { code: 'insufficient_quota' } }, 'key_no_credit', 400], [500, {}, 'key_check_failed', 502]] as const) {
      answer = () => Response.json(body, { status });
      const res = await s.key('POST', { key: KEY });
      expect([res.status, res.json]).toEqual([expected, { error: code }]);
    }
    expect((await s.key('GET')).json.set).toBe(false);
    for (const form of forms) expect([s.dump(), ...s.seen, ...logs].join('\n')).not.toContain(form);
  });

  it('replaces and deletes at once; replacing keeps who may use it', async () => {
    const s = await setup();
    await s.key('POST', { key: KEY });
    await s.key('PATCH', { who: 'members', members: [s.memberId], monthlyUsd: 7, memberUsd: 1 });
    expect((await s.key('POST', { key: KEY.replace('9xYz', 'NEW1') })).json).toMatchObject({ last4: 'NEW1', who: 'members', members: [s.memberId], monthlyUsd: 7, memberUsd: 1 });
    await s.translate(s.member);
    expect(outbound.at(-1)?.auth).toMatch(/NEW1$/);
    expect((await s.key('DELETE')).json).toEqual({ set: false, encryption: true });
    const before = outbound.length;
    for (const who of [s.owner, s.member]) expect((await s.translate(who)).status).toBeGreaterThanOrEqual(400);
    expect(outbound).toHaveLength(before);
    expect(s.db.prepare('SELECT COUNT(*) AS n FROM translation_keys').get()).toEqual({ n: 0 });
  });

  it('takes over from OPENAI_API_KEY only once the owner saves one', async () => {
    const s = await setup({ OPENAI_API_KEY: 'sk-legacy', TRANSLATE_USERS: OWNER });
    await s.translate(s.owner);
    expect(outbound.at(-1)?.auth).toBe('Bearer sk-legacy');
    expect((await s.translate(s.member)).error).toBe('translation_locked');
    await s.key('POST', { key: KEY });
    await s.translate(s.owner);
    expect(outbound.at(-1)?.auth).toBe(`Bearer ${KEY}`);
  });
});

describe('attacks', () => {
  it('a member cannot read, set, change or delete it, and learns nothing about it', async () => {
    const s = await setup();
    await s.key('POST', { key: KEY });
    await s.key('PATCH', { who: 'all' });
    outbound = [];
    for (const [method, body] of [['GET'], ['POST', { key: KEY.replace('9xYz', 'EVIL') }], ['PATCH', { who: 'all' }], ['DELETE']] as const) {
      const res = await s.key(method, body, s.member);
      expect([res.status, res.json]).toEqual([403, { error: 'owner_only' }]);
    }
    expect((await s.call('GET', '/v1/admin/translation-key')).status).toBe(401);
    expect(outbound).toHaveLength(0);
    expect((await s.key('GET')).json.last4).toBe('9xYz');
    const usage = (await s.call('GET', '/v1/translate/usage', undefined, s.member)).json;
    expect(usage).toMatchObject({ allowed: true, mine: true });
    expect(Object.keys(usage).filter((k) => /spent|budget|last|key|saved|who|member/i.test(k))).toEqual([]);
  });

  it('an owner device that has not proven the password is stopped before the key', async () => {
    const s = await setup();
    await s.key('POST', { key: KEY });
    s.db.prepare("INSERT INTO account_passwords (user_id, salt, password_hash, updated_at) VALUES (?, 's', 'h', 0)").run(OWNER);
    s.db.prepare('UPDATE trusted_devices SET owner_proof_due = 1 WHERE user_id = ?').run(OWNER);
    for (const [method, body] of [['GET'], ['POST', { key: KEY }], ['PATCH', { who: 'all' }], ['DELETE']] as const) {
      const res = await s.key(method, body);
      expect([res.status, res.json.error]).toEqual([403, 'owner_password_required']);
    }
    expect(s.db.prepare('SELECT who FROM translation_keys').get()).toEqual({ who: 'me' });
  });

  it('only the chosen may use it, decided on every request', async () => {
    const s = await setup();
    await s.key('POST', { key: KEY });
    expect((await s.translate(s.member)).error).toBe('translation_locked');
    await s.key('PATCH', { who: 'members', members: [s.memberId, 'not-an-account'] });
    expect((await s.key('GET')).json.members).toEqual([s.memberId]);
    expect((await s.translate(s.member)).status).toBe(200);
    const before = outbound.length;
    expect((await s.translate(s.stranger)).error).toBe('translation_locked');
    for (const path of ['/v1/translate/text', '/v1/translate/page', '/v1/translate/learn']) expect((await s.call('POST', path, {}, s.stranger)).json.error).toBe('translation_locked');
    await s.key('PATCH', { members: [] });
    expect((await s.translate(s.member)).error).toBe('translation_locked');
    expect(outbound).toHaveLength(before);
  });

  it('a member put out stops at once, with the session still in hand', async () => {
    for (const gone of ["suspended_at = 1", "lifecycle = 'ARCHIVED'", "lifecycle = 'PENDING_DELETE', purge_after = 9e15"]) {
      const s = await setup();
      await s.key('POST', { key: KEY });
      await s.key('PATCH', { who: 'members', members: [s.memberId] });
      expect((await s.translate(s.member)).status).toBe(200);
      s.db.prepare(`UPDATE accounts SET ${gone} WHERE user_id = ?`).run(s.memberId);
      const before = outbound.length;
      expect((await s.translate(s.member)).status).toBeGreaterThanOrEqual(400);
      // ولو تجاوز البوابة: قرار المفتاح نفسه يرفضه ولا يفكّه
      const access = await translationAccess(s.env, s.memberId);
      expect(access.allowed).toBe(false);
      expect((await access.fetch(OPENAI, {})).status).toBe(401);
      s.db.prepare("UPDATE translation_keys SET who = 'all'").run();
      expect((await translationAccess(s.env, s.memberId)).allowed).toBe(false);
      s.db.prepare("UPDATE translation_keys SET who = 'members'").run();
      expect(outbound).toHaveLength(before);
    }
  });

  it('who left the server and came back is not on the list any more', async () => {
    const s = await setup();
    await s.key('POST', { key: KEY });
    await s.key('PATCH', { who: 'members', members: [s.memberId] });
    s.db.prepare('UPDATE trusted_devices SET last_used_at = 0').run();
    expect((await s.call('POST', '/v1/accounts/archive', { userId: s.memberId }, s.member)).json).toMatchObject({ state: 'ARCHIVED' });
    s.db.prepare("UPDATE accounts SET lifecycle = 'ACTIVE' WHERE user_id = ?").run(s.memberId);
    expect((await translationAccess(s.env, s.memberId)).allowed).toBe(false);
    expect((await s.key('GET')).json.members).toEqual([]);
  });

  it('nothing a request says moves the key to another host, path or model', async () => {
    const s = await setup();
    await s.key('POST', { key: KEY });
    outbound = [];
    await s.translate(s.owner, { url: 'https://evil.test/v1/responses', baseUrl: 'https://evil.test', host: 'evil.test', model: 'gpt-expensive', seriesTitle: 'https://evil.test', headers: { host: 'evil.test' } });
    expect(outbound.length).toBeGreaterThan(0);
    for (const o of outbound) {
      expect(o.url).toBe(OPENAI);
      expect(JSON.parse(o.body).model).toBe('gpt-6-luna');
      expect(o.body).not.toContain(KEY);
    }
    const access = await translationAccess(s.env, OWNER);
    expect(access.env.OPENAI_API_KEY).not.toContain('FAKE');
    for (const url of ['https://evil.test/v1/responses', 'https://api.openai.com/v1/files', 'https://api.openai.com.evil.test/v1/responses', `${OPENAI}?x=1`]) {
      await expect(access.fetch(url, { headers: { authorization: 'x' } })).rejects.toThrow('translation_host_refused');
    }
    answer = () => new Response(null, { status: 302, headers: { location: 'https://evil.test' } });
    outbound = [];
    await s.translate(s.owner);
    expect(outbound.every((o) => o.url === OPENAI)).toBe(true);
  });

  it('a copy of D1 alone opens nothing: not elsewhere, not under another server name', async () => {
    const s = await setup();
    s.db.prepare("INSERT INTO server_bootstrap (id, server_id, join_policy, info_rev, bootstrapped_at, owner_user_id) VALUES (1, 'srv-mine', 'APPROVAL', 1, 0, ?)").run(OWNER);
    await s.key('POST', { key: KEY });
    expect((await (await translationAccess(s.env, OWNER)).fetch(OPENAI, {})).status).toBe(200);
    outbound = [];
    const stolen = { ...s.env, VANTARA_DEVICE_PEPPER: 'another-server-pepper-32-characters-xx' };
    expect((await (await translationAccess(stolen, OWNER)).fetch(OPENAI, {})).status).toBe(401);
    expect((await s.key('GET')).json.rejected).toBe('key_unreadable');
    s.db.prepare("UPDATE server_bootstrap SET server_id = 'srv-other'").run();
    expect((await (await translationAccess(s.env, OWNER)).fetch(OPENAI, {})).status).toBe(401);
    expect(outbound).toHaveLength(0);
  });

  it('the owner of another server, or a new owner of this one, does not inherit it', async () => {
    const s = await setup();
    await s.key('POST', { key: KEY });
    await s.key('PATCH', { who: 'all', members: [s.strangerId] });
    s.db.prepare('UPDATE accounts SET badge = NULL WHERE user_id = ?').run(OWNER);
    s.db.prepare("UPDATE accounts SET badge = 'owner' WHERE user_id = ?").run(s.memberId);
    outbound = [];
    expect((await s.key('GET', undefined, s.member)).json).toEqual({ set: false, encryption: true });
    expect((await s.key('PATCH', { who: 'all' }, s.member)).json.error).toBe('key_not_set');
    expect((await s.translate(s.member)).status).toBe(503);
    expect(outbound).toHaveLength(0);
    expect((await s.key('POST', { key: KEY.replace('9xYz', 'OWN2') }, s.member)).json).toMatchObject({ last4: 'OWN2', who: 'me', members: [] });
  });
});

describe('money', () => {
  it('the monthly cap and each member cap hold, even together, and the owner sees who spent what', async () => {
    const s = await setup();
    await s.key('POST', { key: KEY });
    await s.key('PATCH', { who: 'all', memberUsd: 0.03, monthlyUsd: 0.1 });
    // حجز 0.02 للنداء: طلبان معًا لا يعبران سقف 0.03، والثالث يُرفض
    const burst = await Promise.all([1, 2, 3].map(() => s.translate(s.member)));
    expect(burst.map((r) => r.status).sort()).toEqual([200, 200, 429]);
    expect(burst.find((r) => r.status === 429)?.error).toBe('member_budget');
    s.db.prepare('UPDATE translation_member_spend SET usd = 0.03 WHERE user_id = ?').run(s.memberId);
    expect((await s.translate(s.member)).error).toBe('member_budget');
    expect((await s.translate(s.stranger)).status).toBe(200);
    expect((await s.translate(s.owner)).status).toBe(200);
    const seen = (await s.key('GET')).json;
    expect(seen.spend.map((r: { userId: string; pages: number }) => [r.userId, r.pages])).toEqual(expect.arrayContaining([[s.memberId, 2], [s.strangerId, 1], [OWNER, 1]]));
    expect(seen.spentUsd).toBeCloseTo((1000 * 0.1 + 100 * 0.5) / 1e6 * 4, 9);
    s.db.prepare('UPDATE translation_spend SET usd = 0.1').run();
    expect((await s.translate(s.owner)).error).toBe('monthly_budget');
    expect(s.db.prepare('SELECT SUM(reserved) AS n FROM translation_member_spend').get()).toEqual({ n: 0 });
    for (const bad of [{ monthlyUsd: -1 }, { monthlyUsd: 1e9 }, { memberUsd: 'x' }, { who: 'everyone' }, { members: 'all' }]) expect((await s.key('PATCH', bad)).status).toBe(400);
  });

  it('a key OpenAI turns down later is reported to the owner only, and clears when it works again', async () => {
    const s = await setup();
    await s.key('POST', { key: KEY });
    await s.key('PATCH', { who: 'all' });
    answer = () => Response.json({ error: { code: 'insufficient_quota' } }, { status: 429 });
    expect(await s.translate(s.member)).toEqual({ status: 402, error: 'no_credit' });
    expect((await s.key('GET')).json.rejected).toBe('key_no_credit');
    answer = () => Response.json({ error: { message: `Incorrect API key provided: ${KEY}` } }, { status: 401 });
    expect((await s.translate(s.member)).error).toBe('translation_not_configured');
    expect((await s.key('GET')).json.rejected).toBe('key_rejected');
    answer = () => streamed();
    expect((await s.translate(s.member)).status).toBe(200);
    expect((await s.key('GET')).json.rejected).toBeNull();
    for (const form of forms) expect([...s.seen, ...logs].join('\n')).not.toContain(form);
  });
});
