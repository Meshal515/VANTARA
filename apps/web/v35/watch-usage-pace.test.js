import { beforeEach, expect, it } from 'vitest';
import { createAnimePlayback } from './anime/playback.js';
import { createCinemaPlayback } from './cinema/playback.js';

// مشاهدة على ويندوز (بلا عدّاد أصلي): كانت عمليتين كل دقيقة، ولكل واحدة كتابات على الخادم
let disk; let sent;
beforeEach(() => {
  disk = new Map(); sent = [];
  globalThis.localStorage = { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, String(v)), removeItem: (k) => disk.delete(k) };
});
const sync = () => ({ serverId: 'srv', user: { userId: 'u' }, enqueue: (op, p, o) => sent.push({ op, ms: p.activeMs, ref: p.seriesRef, day: p.day, id: o?.opId }) });
const anime = () => {
  const state = { playing: { m: { id: 21, title: 'One Piece' }, n: 1, userId: 'u' } };
  const p = createAnimePlayback({ currentUser: () => 'u', deps: { sync: sync() }, readJson: () => ({}), writeJson() {}, state });
  return { state, clock: p.watchClock, flush: p.flushWatch };
};
const cinema = () => {
  const state = { playing: { key: 'tt1:1', m: { id: 'tt1', title: 'X' }, n: 1, userId: 'u' } };
  const p = createCinemaPlayback({ currentUser: () => 'u', me: () => 'u', deps: { sync: sync() }, descriptor: () => ({}), sync: sync(), state });
  return { state, clock: p.clock, flush: p.flushWatch };
};
const sum = (op) => sent.filter((s) => s.op === op).reduce((n, s) => n + s.ms, 0);

for (const [name, make] of [['الأنمي', anime], ['السينما', cinema]]) {
  it(`${name}: ساعة مشاهدة = 24 عملية بدل 120، والزمن كامل في العمل واليوم، والباقي عند الإغلاق`, () => {
    const p = make();
    for (let s = 0; s < 3600; s += 15) { p.clock.acc += 15_000; p.flush(); }
    expect(sent.length).toBeLessThanOrEqual(24);
    p.clock.acc += 7000;
    p.flush({ final: true });
    expect(sum('usage.work')).toBe(3_607_000);
    expect(sum('usage.watch')).toBe(3_607_000);
    expect(sent.find((s) => s.op === 'usage.watch').day).toMatch(/^\d{4}-\d\d-\d\d$/);
  });

  it(`${name}: إغلاق قسري لا يضيّع ما جُمع، ويُرسل مرة واحدة في الجلسة التالية`, () => {
    const first = make();
    for (let i = 0; i < 8; i += 1) { first.clock.acc += 15_000; first.flush(); }
    expect(sent).toHaveLength(0);
    const next = make(); next.clock.acc = 15_000; next.flush();
    expect(sum('usage.work')).toBe(120_000);
    const again = make(); again.clock.acc = 0; again.flush({ final: true });
    expect(new Set(sent.map((s) => s.id)).size).toBe(sent.length);
    expect(sum('usage.work')).toBe(120_000);
  });
}

it('زمن حساب آخر لا يُنسب إليك بعد تبديل الحساب', () => {
  const p = anime(); p.state.playing.userId = 'someone'; p.clock.acc = 90_000;
  p.flush({ final: true });
  expect(sent).toEqual([]);
  expect(p.clock.acc).toBe(0);
});
