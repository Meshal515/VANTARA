import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { collectFollowTime, flushFollowTime, listenFollowForeground, mergeCredits } from './follow-time.js';
import { createSync } from './sync.js';

let store;
let full;
beforeEach(() => {
  full = false;
  store = new Map([
    ['vantara.token', 't'], ['vantara.user', JSON.stringify({ userId: 'u1' })], ['vantara.public-views.v1', '1'],
  ]);
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => { if (full) throw new Error('quota'); store.set(key, value); },
    removeItem: (key) => store.delete(key),
  };
  globalThis.fetch = async () => { throw new Error('offline'); };
});
afterEach(() => {
  delete globalThis.Capacitor;
  delete globalThis.document;
});

const item = { id: 'immutable-native-credit', owner: { userId: 'u1', section: 'anime', seriesRef: 'anime:1', title: 'One', coverUrl: null }, day: '2026-09-29', activeMs: 60000 };

it('retries a lost native acknowledgement without adding the minute twice', async () => {
  let rejectAck = true;
  let pending = [item];
  globalThis.Capacitor = { Plugins: { FollowTime: {
    pending: async () => ({ items: pending }),
    acknowledge: async ({ userId, ids }) => {
      if (rejectAck) throw new Error('bridge interrupted');
      pending = pending.filter(x => x.owner.userId !== userId || !ids.includes(x.id));
    },
  } } };
  const sync = createSync({ baseUrl: 'https://sync.test' });
  await expect(flushFollowTime(sync)).rejects.toThrow('bridge interrupted');
  rejectAck = false;
  await flushFollowTime(sync);
  const queue = JSON.parse(store.get('vantara.queue:srv:ngm-main:u1'));
  expect(queue.filter(x => x.kind === 'usage.work').map(x => x.payload.activeMs)).toEqual([60000]);
  expect(queue.filter(x => x.kind === 'usage.watch').map(x => x.payload.activeMs)).toEqual([60000]);
  expect(pending).toEqual([]);
});

it('leaves the native credit untouched when the local sync queue cannot be saved', async () => {
  let pending = [item];
  globalThis.Capacitor = { Plugins: { FollowTime: {
    pending: async () => ({ items: pending }),
    acknowledge: async () => { pending = []; },
  } } };
  const sync = createSync({ baseUrl: 'https://sync.test' });
  full = true;
  await expect(flushFollowTime(sync)).rejects.toThrow();
  expect(pending).toEqual([item]);
});

it('drains a six-episode backlog instead of showing only the first hundred minutes', async () => {
  let pending = Array.from({ length: 156 }, (_, i) => ({ ...item, id: `credit-${i}` }));
  globalThis.Capacitor = { Plugins: { FollowTime: {
    pending: async () => ({ items: pending.slice(0, 100) }),
    acknowledge: async ({ ids }) => { pending = pending.filter(x => !ids.includes(x.id)); },
  } } };
  const sync = createSync({ baseUrl: 'https://sync.test' });
  await flushFollowTime(sync);
  expect(pending).toEqual([]);
  expect(JSON.parse(store.get('vantara.queue:srv:ngm-main:u1')).filter(x => x.kind === 'usage.work').reduce((sum, x) => sum + x.payload.activeMs, 0)).toBe(9360000);
});


it('never lets a broken native listener registration abort startup', () => {
  const add = vi.fn();
  const remove = vi.fn();
  globalThis.document = {
    visibilityState: 'visible',
    addEventListener: add,
    removeEventListener: remove,
  };
  globalThis.Capacitor = { Plugins: { FollowTime: {
    addListener: () => { throw new Error('native bridge not ready'); },
    pending: async () => ({ items: [] }),
    acknowledge: async () => {},
  } } };
  const sync = createSync({ baseUrl: 'https://sync.test' });

  let stop;
  expect(() => { stop = collectFollowTime(sync); }).not.toThrow();
  expect(typeof stop).toBe('function');
  expect(() => stop()).not.toThrow();
  expect(add).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
  expect(remove).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
});

it('accepts a direct listener handle as well as Capacitor promise handles', () => {
  const handle = { remove: vi.fn() };
  globalThis.document = {
    visibilityState: 'visible',
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  globalThis.Capacitor = { Plugins: { FollowTime: {
    addListener: () => handle,
    pending: async () => ({ items: [] }),
    acknowledge: async () => {},
  } } };
  const sync = createSync({ baseUrl: 'https://sync.test' });
  const stop = collectFollowTime(sync);
  stop();
  expect(handle.remove).toHaveBeenCalledTimes(1);
});


it('native foreground listener failures degrade to a no-op', () => {
  globalThis.Capacitor = { Plugins: { FollowTime: {
    addListener: () => { throw new Error('bridge not ready'); },
  } } };
  const seen = [];
  let stop;
  expect(() => { stop = listenFollowForeground((event) => seen.push(event)); }).not.toThrow();
  expect(typeof stop).toBe('function');
  expect(() => stop()).not.toThrow();
  expect(seen).toEqual([]);
});

it('native foreground listener accepts a direct handle without requiring .then()', () => {
  const handle = { remove: vi.fn() };
  globalThis.Capacitor = { Plugins: { FollowTime: {
    addListener: () => handle,
  } } };
  const stop = listenFollowForeground(() => {});
  expect(() => stop()).not.toThrow();
  expect(handle.remove).toHaveBeenCalledTimes(1);
});

// بلاغ المالك (20 نوفمبر): مسلسل في «السينما» حلقاته 40-60 دقيقة، والإحصائيات تقول ساعة
it('a cinema series watched in the phone player counts toward daily watch time, not only toward the work', async () => {
  const cinema = { ...item, id: 'cinema-minute', owner: { userId: 'u1', section: 'cinema', seriesRef: 'cinema:tt1', title: 'Series', coverUrl: null } };
  let pending = [cinema];
  globalThis.Capacitor = { Plugins: { FollowTime: {
    pending: async () => ({ items: pending }),
    acknowledge: async ({ ids }) => { pending = pending.filter((x) => !ids.includes(x.id)); },
  } } };
  const sync = createSync({ baseUrl: 'https://sync.test' });
  await flushFollowTime(sync);
  const queue = JSON.parse(store.get('vantara.queue:srv:ngm-main:u1'));
  const kinds = queue.map((op) => [op.kind ?? op.type, op.payload?.section]);
  expect(kinds).toContainEqual(['usage.work', 'cinema']);
  expect(kinds).toContainEqual(['usage.watch', 'cinema']);
});

it('a 45-minute episode is three quarter-hour credits, not one server write per minute; nothing lost, nothing mixed', async () => {
  let pending = [
    ...Array.from({ length: 45 }, (_, i) => ({ ...item, id: `ep-${i}` })),
    { ...item, id: 'other', owner: { ...item.owner, seriesRef: 'anime:2' }, activeMs: 20_000 },
    { ...item, id: 'yesterday', day: '2026-01-01', activeMs: 30_000 },
  ];
  globalThis.Capacitor = { Plugins: { FollowTime: {
    pending: async () => ({ items: pending }),
    acknowledge: async ({ ids }) => { pending = pending.filter(x => !ids.includes(x.id)); },
  } } };
  await flushFollowTime(createSync({ baseUrl: 'https://sync.test' }));
  expect(pending).toEqual([]);
  const work = JSON.parse(store.get('vantara.queue:srv:ngm-main:u1')).filter(x => x.kind === 'usage.work').map(x => [x.payload.seriesRef, x.payload.activeMs]);
  expect(work).toEqual([['anime:1', 900_000], ['anime:1', 900_000], ['anime:1', 900_000], ['anime:2', 20_000], ['anime:1', 30_000]]);
  expect(Math.max(...mergeCredits(Array.from({ length: 50 }, (_, i) => ({ ...item, id: `${i}`, activeMs: 59_000 }))).map(x => x.activeMs))).toBeLessThanOrEqual(900_000);
});

it('after a lost acknowledgement, minutes watched since are counted once and the old ones are not counted again', async () => {
  let reject = true;
  let pending = [item];
  globalThis.Capacitor = { Plugins: { FollowTime: {
    pending: async () => ({ items: pending }),
    acknowledge: async ({ ids }) => { if (reject) throw new Error('bridge interrupted'); pending = pending.filter(x => !ids.includes(x.id)); },
  } } };
  const sync = createSync({ baseUrl: 'https://sync.test' });
  await expect(flushFollowTime(sync)).rejects.toThrow('bridge interrupted');
  reject = false;
  pending = [item, { ...item, id: 'later' }];
  await flushFollowTime(sync);
  const queue = JSON.parse(store.get('vantara.queue:srv:ngm-main:u1'));
  expect(queue.filter(x => x.kind === 'usage.work').reduce((sum, x) => sum + x.payload.activeMs, 0)).toBe(120_000);
  expect(pending).toEqual([]);
});
