import { expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { SCHEDULE_REFUSED } from './lib/server-update.js';

// خادم جديد رفض Cloudflare موعد مهامه: يعمل، ومالكه يعرف ما ينقصه وماذا يفعل. الدالة الحقيقية من app.js.
function create(over = {}) {
  const source = readFileSync(new URL('./app.js', import.meta.url), 'utf8');
  const from = source.indexOf('async function completeServerCreation(');
  const deps = {
    SCHEDULE_REFUSED, RESIDENCY_MODES: { SERVER_GATE: 'gate' }, setTimeout,
    showToast: vi.fn(), rebindSync: async () => {}, setResidency: vi.fn(), go: vi.fn(async () => {}), ownerSetup: { defer: vi.fn() },
    sync: { accounts: async () => [{ userId: 'o', username: 'boss' }], signIn: async () => ({ userId: 'o' }) },
    applyOwnerSetup: async ({ server }) => server, enterServerAccountAndGoHome: vi.fn(async () => {}), ...over,
  };
  const context = vm.createContext(deps);
  vm.runInContext(`${source.slice(from, source.indexOf('async function go(', from))}\nthis.run = completeServerCreation;`, context);
  return { ...deps, run: context.run };
}
const created = { server: { id: 's', url: 'https://s.test', name: 'خادمي' }, ownerSpec: { username: 'boss' } };
const said = (app) => app.showToast.mock.calls.map(([t]) => t.body);

it('رفض المواعيد يُقال بعد دخول الخادم، ومعه ماذا يفعل', async () => {
  const app = create();
  await app.run({ ...created, scheduled: false });
  expect(app.enterServerAccountAndGoHome).toHaveBeenCalledTimes(1);
  expect(said(app)).toEqual([SCHEDULE_REFUSED]);
  expect(app.showToast.mock.invocationCallOrder[0]).toBeGreaterThan(app.enterServerAccountAndGoHome.mock.invocationCallOrder[0]);
});

it('ويُقال أيضًا إن تعذّر دخول الحساب، ولا يُقال حين قُبلت المواعيد', async () => {
  const stuck = create({ sync: { accounts: async () => [{ userId: 'o', username: 'boss' }], signIn: async () => { throw new Error('x'); } }, setTimeout: (fn) => fn() });
  await stuck.run({ ...created, scheduled: false });
  expect(said(stuck)).toHaveLength(2);
  const fine = create();
  await fine.run({ ...created, scheduled: true });
  expect(said(fine)).toEqual([]);
});

it('ترحيل الخادم يمرر الخبر نفسه', () => {
  expect(readFileSync(new URL('./app.js', import.meta.url), 'utf8')).toMatch(/onCompleted: async \(\{ [^}]*scheduled \}\) => \{\s+await completeServerCreation\(\{ [^}]*scheduled/);
});
