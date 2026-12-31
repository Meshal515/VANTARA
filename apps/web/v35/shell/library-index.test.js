/** مكتبة كبيرة لا تمسح الجداول لكل عمل، وما تعرضه هو ما كانت تعرضه (قراءة الكود، 31 ديسمبر 2026). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createSavedWorksSection } from './saved-works.js';
import { _reset, learnAliases } from '../../lib/manga-alias-store.js';

const N = 400;
function account() {
  const tables = {
    library: Array.from({ length: N }, (_, i) => ({ user_id: 'me', series_ref: `ext:w${i}`, series_title: `W${i}`, added_at: i })),
    collections: [{ user_id: 'me', kind: 'favorite', series_ref: 'ext:w3', member: 1 }, { user_id: 'me', kind: 'read_later', series_ref: 'ext:later', member: 1 }, { user_id: 'me', kind: 'favorite', series_ref: 'ext:w5', member: 0 }, { user_id: 'friend', kind: 'favorite', series_ref: 'ext:w7', member: 1 }],
    completions: [{ user_id: 'me', series_ref: 'ext:w9', member: 1 }],
    works: Array.from({ length: N }, (_, i) => ({ series_ref: `ext:w${i}`, title: `Server ${i}` })),
  };
  let cache = new Map(), scans = 0;
  const sync = {
    rows(table, p) { scans += 1; if (!cache.has(table)) cache.set(table, tables[table] ?? []); return p ? cache.get(table).filter(p) : [...cache.get(table)]; },
    row: () => null, snapshot: () => cache, enqueue: vi.fn(),
  };
  const section = createSavedWorksSection({ sync, titleOf: (w) => w.title, workFromRef: (id) => ({ id }), me: () => 'me', savedWorks: { get: () => null, put() {} } });
  return { ...section, tables, changed: () => { cache = new Map(); }, scans: () => scans, reset: () => { scans = 0; } };
}
beforeEach(() => _reset());

describe('فهرس المكتبة', () => {
  it('سؤال كل عمل لا يمسح الجداول من جديد', () => {
    const a = account();
    for (let i = 0; i < N; i++) { a.libraryEntry(`ext:w${i}`); a.serverWork(`ext:w${i}`); }
    expect(a.scans()).toBeLessThan(10);
  });
  it('الحال نفسه: المكتبة والمفضلة والمؤجل والمكتمل، وما أُزيل أو كان لصديق لا يُحسب', () => {
    const a = account();
    expect(a.libraryEntry('ext:w3')).toMatchObject({ favorite: true, later: false, completed: false, addedAt: 3 });
    expect(a.libraryEntry('ext:later')).toMatchObject({ row: undefined, later: true, addedAt: 0 });
    expect(a.libraryEntry('ext:w5').favorite).toBe(false);
    expect(a.libraryEntry('ext:w7').favorite).toBe(false);
    expect(a.libraryEntry('ext:w9').completed).toBe(true);
    expect(a.libraryEntry('ext:none')).toBe(null);
    expect(a.serverWork('ext:w4').title).toBe('Server 4');
  });
  it('تغيّر في الحساب يظهر في السؤال التالي نفسه', () => {
    const a = account();
    expect(a.libraryEntry('ext:w8').favorite).toBe(false);
    a.tables.collections = [...a.tables.collections, { user_id: 'me', kind: 'favorite', series_ref: 'ext:w8', member: 1 }];
    a.changed();
    expect(a.libraryEntry('ext:w8').favorite).toBe(true);
  });
  it('عمل باسمين: ما حُفظ باسمه القديم يُقرأ مع الجديد', () => {
    learnAliases('w3', ['New Name']);
    const a = account();
    expect(a.libraryEntry('ext:w3')).not.toBe(null);
  });
});
