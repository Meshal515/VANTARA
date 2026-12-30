import { afterEach, expect, it, vi } from 'vitest';
import worker from './secure-index.ts';
import { sqliteEnv } from './test-d1.ts';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it('فحص ما بعد النشر ينجح على خادم له سجل تأسيس: قائمة أعضائه لا تُقرأ بلا جلسة', async () => {
  const { env, db } = sqliteEnv({ VANTARA_SESSION_SECRET: 's'.repeat(40), VANTARA_IDENTITY_SECRET: 'i'.repeat(40), VANTARA_DEVICE_PEPPER: 'p'.repeat(40) });
  db.exec("INSERT INTO server_bootstrap (id, server_id, bootstrapped_at, owner_user_id) SELECT 1, 'srv-test', 1, user_id FROM accounts LIMIT 1");
  const output: string[] = [];
  vi.spyOn(console, 'log').mockImplementation((line) => { output.push(String(line)); });
  for (const [key, value] of Object.entries({ CLOUDFLARE_API_TOKEN: 'test-only', CLOUDFLARE_ACCOUNT_ID: 'a', D1_DATABASE_ID: 'd', VANTARA_DEVICE_PEPPER: env.VANTARA_DEVICE_PEPPER })) vi.stubEnv(key, value);
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    if (!input.startsWith('https://api.cloudflare.com/')) return worker.fetch(new Request(input, init), env, { waitUntil: () => {} });
    const { sql, params } = JSON.parse(String(init.body));
    return Response.json({ success: true, result: [{ results: /^\s*SELECT\b/i.test(sql) ? db.prepare(sql).all(...params) : (db.prepare(sql).run(...params), []) }] });
  });
  const argv = process.argv, exitCode = process.exitCode;
  process.argv = ['node', 'verify.mjs', 'https://worker.test'];
  try {
    const verifier = '../verify.mjs';
    await import(verifier);
  } finally {
    process.argv = argv;
    process.exitCode = exitCode;
  }
  expect(output.filter((line) => line.startsWith('✗'))).toEqual([]);
  expect(output).toContain('\nكل الفحوص نجحت');
}, 30_000);
