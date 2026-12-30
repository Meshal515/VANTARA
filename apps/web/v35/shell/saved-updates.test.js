import { expect, it } from 'vitest';
import { readSavedUpdates, saveUpdates } from './saved-updates.js';

const memory = (full = false) => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { if (full) throw new Error('QuotaExceededError'); m.set(k, v); } }; };
const group = (n, o = {}) => ({ id: `e${n}`, work: `ext:work ${n}`, section: 'manga', title: `Work ${n}`, high: n, low: n, at: 1000 - n, sources: [{ s: 'a' }], events: [{ id: `e${n}`, number: n, title: `Work ${n}`, sources: [{ s: 'a' }] }], ...o });

it('آخر ما عُرض يعود كما كان لصاحبه وحده، ولا يحمل أكثر من شاشة', () => {
  const s = memory();
  saveUpdates('srv:a', Array.from({ length: 30 }, (_, i) => group(i + 1)), s);
  const back = readSavedUpdates('srv:a', s);
  expect(back).toHaveLength(8);
  expect(back[0]).toMatchObject({ work: 'ext:work 1', title: 'Work 1', high: 1, at: 999, sources: [{ s: 'a' }] });
  expect(back[0].events).toHaveLength(1);
  expect(readSavedUpdates('srv:b', s)).toEqual([]);
  saveUpdates('srv:b', [group(9)], s);
  expect(s.m.size).toBe(1);
  expect(readSavedUpdates('srv:a', s)).toEqual([]);
});

it('عنوان صار محجوبًا لا يعود من المحفوظ، وتخزين ممتلئ أو تالف لا يوقف الرئيسية', () => {
  const s = memory();
  saveUpdates('srv:a', [group(1, { title: 'Hentai Title' }), group(2)], s);
  expect(readSavedUpdates('srv:a', s).map((g) => g.work)).toEqual(['ext:work 2']);
  expect(() => saveUpdates('srv:a', [group(1)], memory(true))).not.toThrow();
  s.m.set('vantara.home.updates.v1', '{');
  expect(readSavedUpdates('srv:a', s)).toEqual([]);
});
