import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WIZARD_DRAFT_KEY, loadWizardDraft, runCloudflareWizard } from './cloudflare-wizard.js';
import { listSavedServers } from '../lib/residency.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    map,
    api: {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => map.set(k, String(v)),
      removeItem: (k) => map.delete(k),
    },
  };
}

let storage;
beforeEach(() => {
  storage = createMemoryStorage();
  vi.stubGlobal('localStorage', storage.api);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('استئناف معالج Cloudflare بعد فقدان الأسرار المؤقتة أو إغلاق التطبيق', () => {
  it.each([0, 2, 7])('يستأنف نفس D1 ونفس Worker مع %i رفض مؤقت لمفتاح التأسيس', async (rejections) => {
    const cfCalls = { resolve: 0, ensureD1: 0, migrations: 0, deploy: 0, putSecret: 0, deleteSecret: 0 };
    let workerBootstrapSecret = null;

    const cfClient = {
      async resolveAccount() {
        cfCalls.resolve += 1;
        return { accountId: 'cf-acc-1', subdomain: 'my-sub' };
      },
      async ensureD1(_token, _accId, name) {
        cfCalls.ensureD1 += 1;
        return { id: `d1-id-for-${name}` };
      },
      async applyMigrations() {
        cfCalls.migrations += 1;
      },
      async deployWorker(_token, { workerSlug, secrets }) {
        cfCalls.deploy += 1;
        workerBootstrapSecret = secrets.VANTARA_BOOTSTRAP_SECRET;
        return { url: `https://${workerSlug}.my-sub.workers.dev` };
      },
      async putWorkerSecret(_token, { name, value }) {
        cfCalls.putSecret += 1;
        if (name === 'VANTARA_BOOTSTRAP_SECRET') workerBootstrapSecret = value;
      },
      async deleteWorkerSecret(_token, { name }) {
        cfCalls.deleteSecret += 1;
        if (name === 'VANTARA_BOOTSTRAP_SECRET') workerBootstrapSecret = null;
      },
    };

    const deviceProof = { deviceId: 'owner-dev-resume-1', deviceCredential: 'owner-cred-resume-at-least-32-chars' };

    // Run #1: App closes / network drops right at /v1/server/bootstrap AFTER Worker was deployed!
    const failingFetch = vi.fn(async () => {
      throw new Error('app_closed_mid_bootstrap');
    });

    await expect(
      runCloudflareWizard({
        apiToken: 'cf-temp-api-token-ram-only-1234567890',
        serverName: 'خادم العيال',
        username: 'Meshal_515',
        displayName: 'مشعل',
        deviceProof,
        cfClient,
        fetchImpl: failingFetch,
      }),
    ).rejects.toThrow('app_closed_mid_bootstrap');

    // Verify API token & bootstrap secret were NEVER written to localStorage!
    const rawDraft = storage.map.get(WIZARD_DRAFT_KEY) || '';
    expect(rawDraft).not.toContain('cf-temp-api-token');
    expect(rawDraft).not.toContain(workerBootstrapSecret);
    const savedDraft = loadWizardDraft();
    expect(savedDraft.workerDeployed).toBe(true);
    expect(savedDraft.bootstrapped).toBe(false);
    const originalD1Id = savedDraft.d1Id;
    const originalSlug = savedDraft.workerSlug;

    // Run #2: App reopens (all RAM secrets lost!). User re-pastes API token to resume.
    const attemptedSecrets = [];
    const retryDelay = vi.fn(async () => {});
    const bootstrapFetch = vi.fn(async (_url, opts) => {
      const sentSecret = opts.headers['x-vantara-bootstrap-secret'];
      attemptedSecrets.push(sentSecret);
      if (attemptedSecrets.length <= rejections) {
        return Response.json({ error: 'bootstrap_forbidden' }, { status: 403 });
      }
      // Must match the newly rotated secret pushed to Worker!
      if (!sentSecret || sentSecret !== workerBootstrapSecret) {
        return Response.json({ error: 'bootstrap_forbidden' }, { status: 403 });
      }
      const body = JSON.parse(opts.body);
      return Response.json({
        bootstrapped: true,
        serverId: body.serverId,
        memberToken: 'mem-tok-owner-1234567890',
        token: 'jwt-owner-1',
        user: { userId: 'u-owner-1', username: body.username, displayName: body.displayName, badge: 'owner' },
      });
    });

    const resumed = runCloudflareWizard({
      apiToken: 'cf-temp-api-token-ram-only-1234567890',
      serverName: 'خادم العيال',
      username: 'Meshal_515',
      displayName: 'مشعل',
      deviceProof,
      cfClient,
      fetchImpl: bootstrapFetch,
      retryDelay,
    });

    if (rejections === 7) {
      await expect(resumed).rejects.toMatchObject({ code: 'bootstrap_forbidden', status: 403 });
      expect(bootstrapFetch).toHaveBeenCalledTimes(7);
      expect(retryDelay).toHaveBeenCalledTimes(6);
      expect(new Set(attemptedSecrets).size).toBe(1);
      expect(cfCalls.putSecret).toBe(1);
      expect(cfCalls.deleteSecret).toBe(0);
      expect(cfCalls.ensureD1).toBe(1);
      expect(cfCalls.deploy).toBe(1);
      expect(loadWizardDraft()).toMatchObject({ d1Id: originalD1Id, workerSlug: originalSlug, bootstrapped: false });
      expect(listSavedServers()).toHaveLength(0);
      expect(storage.map.get(WIZARD_DRAFT_KEY)).not.toContain(workerBootstrapSecret);
      return;
    }
    const result = await resumed;
    expect(bootstrapFetch).toHaveBeenCalledTimes(rejections + 1);
    expect(retryDelay).toHaveBeenCalledTimes(rejections);
    expect(new Set(attemptedSecrets).size).toBe(1);

    // ZERO duplicate D1 or Worker creations!
    expect(cfCalls.resolve).toBe(1);
    expect(cfCalls.ensureD1).toBe(1);
    expect(cfCalls.migrations).toBe(1);
    expect(cfCalls.deploy).toBe(1);
    // Ephemeral bootstrap secret was rotated once & deleted after bootstrap!
    expect(cfCalls.putSecret).toBe(1);
    expect(cfCalls.deleteSecret).toBe(1);
    expect(workerBootstrapSecret).toBeNull();

    // Server saved locally with exact same deterministic IDs, and draft cleared
    expect(result.server.url).toBe(`https://${originalSlug}.my-sub.workers.dev`);
    expect(originalD1Id).toBeTruthy();
    expect(loadWizardDraft()).toBeNull();
    expect(listSavedServers()).toHaveLength(1);
  });
});

describe('the personal server is deployed like the original one', () => {
  it('ships the Together room (Durable Object on SQLite, free plan) so «نشاهد معًا» works on personal servers', async () => {
    const { createLiveCloudflareClient } = await import('./cloudflare-wizard.js');
    const sent = [];
    const fetchImpl = vi.fn(async (url, init = {}) => {
      if (String(url) === '/server-bundle/worker.mjs') return new Response('export default {}; export class TogetherRoom {}');
      if (init.body instanceof FormData) sent.push(JSON.parse(await init.body.get('metadata').text()));
      return new Response(JSON.stringify({ success: true, result: {} }), { status: 200 });
    });
    const cf = createLiveCloudflareClient({ fetchImpl });
    await cf.deployWorker('token-at-least-16-chars', { accountId: 'a', workerSlug: 'vantara-sync-ab12', d1Id: 'd1', secrets: { S: 'x' } });
    expect(sent[0].bindings).toContainEqual({ type: 'durable_object_namespace', name: 'TOGETHER', class_name: 'TogetherRoom' });
    expect(sent[0].migrations).toEqual({ new_tag: 'together-v1', new_sqlite_classes: ['TogetherRoom'] });
  });

  it('creating and updating a personal server set exactly the original server’s settings ([vars] in wrangler.toml)', async () => {
    const { createLiveCloudflareClient } = await import('./cloudflare-wizard.js');
    const { readFileSync } = await import('node:fs');
    const toml = readFileSync(new URL('../../../services/sync-worker/wrangler.toml', import.meta.url), 'utf8');
    const block = toml.split(/^\[vars\]\s*$/m)[1].split(/^\[/m)[0];
    const original = Object.fromEntries([...block.matchAll(/^([A-Z][A-Z0-9_]*)\s*=\s*"([^"]*)"\s*$/gm)].map(([, k, v]) => [k, v]));
    expect(Object.keys(original)).toContain('ENFORCE_VERSION_GATE');
    const manifest = readFileSync(new URL('../server-bundle/version.json', import.meta.url), 'utf8');
    const sent = [];
    const fetchImpl = vi.fn(async (url, init = {}) => {
      if (String(url) === '/server-bundle/worker.mjs') return new Response('export default {}; export class TogetherRoom {}');
      if (String(url) === '/server-bundle/version.json') return new Response(manifest);
      if (init.body instanceof FormData) sent.push(JSON.parse(await init.body.get('metadata').text()));
      return new Response(JSON.stringify({ success: true, result: {} }), { status: 200 });
    });
    const cf = createLiveCloudflareClient({ fetchImpl });
    await cf.deployWorker('token-at-least-16-chars', { accountId: 'a', workerSlug: 'vantara-sync-ab12', d1Id: 'd1', secrets: {} });
    await cf.updateWorker('token-at-least-16-chars', { accountId: 'a', workerSlug: 'vantara-sync-ab12', d1Id: 'd1' });
    for (const meta of sent) {
      const vars = Object.fromEntries(meta.bindings.filter((b) => b.type === 'plain_text').map((b) => [b.name, b.text]));
      expect(vars).toMatchObject(original);
      expect(vars.VANTARA_BUNDLE_VERSION).toBe(JSON.parse(manifest).version);
    }
    expect(sent).toHaveLength(2);
    expect(sent[1].keep_bindings).toEqual(['secret_text']); // التحديث لا يمسّ الأسرار
  });

  it('runs the same scheduled jobs as the original server (deletion grace, «لست أنا» window, latest updates)', async () => {
    const { createLiveCloudflareClient, SERVER_CRONS } = await import('./cloudflare-wizard.js');
    const { readFileSync } = await import('node:fs');
    const toml = readFileSync(new URL('../../../services/sync-worker/wrangler.toml', import.meta.url), 'utf8');
    const original = JSON.parse(toml.match(/crons\s*=\s*(\[[^\]]*\])/)[1]);
    // موعد واحد (حد الحساب المجاني خمسة) يصيب كل دقيقة تعمل فيها مواعيد الأصلي؛ وما يعمل فيها يقرره الخادم من الوقت نفسه
    const minutes = (crons) => new Set(crons.flatMap((c) => c.split(' ')[0].split(',').map(Number)));
    expect(SERVER_CRONS).toHaveLength(1);
    expect(SERVER_CRONS[0]).toMatch(/^[\d,]+ \* \* \* \*$/);
    expect(minutes(SERVER_CRONS)).toEqual(minutes(original));
    const calls = [];
    const fetchImpl = vi.fn(async (url, init = {}) => {
      if (String(url) === '/server-bundle/worker.mjs') return new Response('export default {}; export class TogetherRoom {}');
      calls.push({ url: String(url), method: init.method, body: typeof init.body === 'string' ? init.body : null });
      return new Response(JSON.stringify({ success: true, result: {} }), { status: 200 });
    });
    const deployed = await createLiveCloudflareClient({ fetchImpl }).deployWorker('token-at-least-16-chars', { accountId: 'a', workerSlug: 'vantara-sync-ab12', d1Id: 'd1', secrets: {} });
    expect(deployed.scheduled).toBe(true);
    const schedule = calls.find((c) => c.url.endsWith('/accounts/a/workers/scripts/vantara-sync-ab12/schedules'));
    expect(schedule?.method).toBe('PUT');
    expect(JSON.parse(schedule.body)).toEqual(SERVER_CRONS.map((cron) => ({ cron })));
  });

  it('a schedule Cloudflare refuses (account limit) is said, and does not fail the server', async () => {
    const { createLiveCloudflareClient } = await import('./cloudflare-wizard.js');
    const fetchImpl = vi.fn(async (url) => {
      if (String(url) === '/server-bundle/worker.mjs') return new Response('export default {}; export class TogetherRoom {}');
      if (String(url).endsWith('/schedules')) return new Response(JSON.stringify({ success: false, errors: [{ code: 10072, message: 'You have exceeded the limit of 5 cron triggers' }] }), { status: 400 });
      return new Response(JSON.stringify({ success: true, result: {} }), { status: 200 });
    });
    const target = { accountId: 'a', workerSlug: 'vantara-sync-ab12', d1Id: 'd1' };
    const client = createLiveCloudflareClient({ fetchImpl });
    expect(await client.deployWorker('token-at-least-16-chars', { ...target, secrets: {} })).toMatchObject({ scheduled: false });
    expect(await client.updateWorker('token-at-least-16-chars', target)).toEqual({ scheduled: false });
  });
});

describe('a token that sees more than one Cloudflare account', () => {
  const api = (subdomains, calls) => vi.fn(async (url, init = {}) => {
    const path = String(url).replace('https://api.cloudflare.com/client/v4', '');
    calls.push(`${init.method} ${path}`);
    const ok = (result) => new Response(JSON.stringify({ success: true, result }), { status: 200 });
    if (path.startsWith('/accounts?')) return ok(Object.keys(subdomains).map((id) => ({ id })));
    const id = path.split('/')[2];
    if (init.method === 'GET' && subdomains[id]) return ok({ subdomain: subdomains[id] });
    if (init.method === 'PUT') return ok({ subdomain: 'made-up' });
    return new Response(JSON.stringify({ success: false, errors: [{ message: 'no subdomain' }] }), { status: 404 });
  });

  it('updates the server through the account that owns its address, not the first one', async () => {
    const { createLiveCloudflareClient } = await import('./cloudflare-wizard.js');
    const calls = [];
    const cf = createLiveCloudflareClient({ fetchImpl: api({ first: 'someone', second: 'mine' }, calls) });
    await expect(cf.resolveAccount('token-at-least-16-chars', { serverUrl: 'https://vantara-sync-ab12.mine.workers.dev' }))
      .resolves.toEqual({ accountId: 'second', subdomain: 'mine' });
  });

  it('never creates a workers.dev subdomain while looking for an existing server', async () => {
    const { createLiveCloudflareClient } = await import('./cloudflare-wizard.js');
    const calls = [];
    const cf = createLiveCloudflareClient({ fetchImpl: api({ first: null, second: 'other' }, calls) });
    await expect(cf.resolveAccount('token-at-least-16-chars', { serverUrl: 'https://vantara-sync-ab12.mine.workers.dev' }))
      .resolves.toEqual({ accountId: 'first', subdomain: null });
    expect(calls.filter((c) => c.startsWith('PUT'))).toEqual([]);
  });

  it('creates on the account that already has workers.dev', async () => {
    const { createLiveCloudflareClient } = await import('./cloudflare-wizard.js');
    const calls = [];
    const cf = createLiveCloudflareClient({ fetchImpl: api({ first: null, second: 'mine' }, calls) });
    await expect(cf.resolveAccount('token-at-least-16-chars')).resolves.toEqual({ accountId: 'second', subdomain: 'mine' });
    expect(calls.filter((c) => c.startsWith('PUT'))).toEqual([]);
  });
});
