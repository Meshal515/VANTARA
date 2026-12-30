import { describe, expect, it } from 'vitest';
import {
  COLLECTION_KINDS,
  collectionView,
  isCollectionKind,
} from './collections.ts';

const row = (over = {}) => ({
  series_ref: 's1',
  kind: 'favorite',
  member: 1,
  position: null,
  updated_at: 100,
  ...over,
});

const work = (over = {}) => ({
  series_ref: 's1',
  title: 'Nano Machine',
  cover_url: 'cover-1',
  source_id: 'src',
  updated_at: 100,
  ...over,
});

describe('collection kinds', () => {
  it('knows the three kinds and nothing else', () => {
    // `top` هي «أفضل 5» (§9): مجموعة مرتَّبة كالمفضلة، لا جدولٌ ثالث
    expect(COLLECTION_KINDS).toEqual(['favorite', 'read_later', 'top']);
    expect(isCollectionKind('favorite')).toBe(true);
    expect(isCollectionKind('read_later')).toBe(true);
    expect(isCollectionKind('top')).toBe(true);
    // القائمة مغلقة: عميل قديم أو حمولة مشوَّهة لا تخلق نوعًا رابعًا
    expect(isCollectionKind('watchlist')).toBe(false);
  });
});

describe('collectionView', () => {
  it('keeps only the asked kind', () => {
    const rows = [row(), row({ series_ref: 's2', kind: 'read_later' })];
    expect(collectionView({ rows, kind: 'favorite' }).map((i) => i.seriesRef)).toEqual(['s1']);
    expect(collectionView({ rows, kind: 'read_later' }).map((i) => i.seriesRef)).toEqual(['s2']);
  });

  it('drops a tombstoned row without deleting history', () => {
    // الخروج يُكتب `member = 0` ويُزامَن؛ الحذف الصامت يعيد العمل من جهاز آخر
    const rows = [row({ member: 0 }), row({ series_ref: 's2' })];
    expect(collectionView({ rows, kind: 'favorite' }).map((i) => i.seriesRef)).toEqual(['s2']);
  });

  it('treats a row with no member column as a member', () => {
    expect(collectionView({ rows: [row({ member: undefined })], kind: 'favorite' })).toHaveLength(1);
  });

  it('enriches from the work descriptor', () => {
    const view = collectionView({ rows: [row()], works: [work()], kind: 'favorite' });
    expect(view[0]).toMatchObject({
      title: 'Nano Machine',
      coverUrl: 'cover-1',
      needsDescriptor: false,
    });
  });

  it('flags a favourite that has no descriptor at all', () => {
    // هذا هو الواقع قبل B7: `favorite.set` يحمل المعرّف وحده، فلا عنوان ولا غلاف
    // في أي مكان — والشاشة تعرض معرّفًا خامًا.
    const view = collectionView({ rows: [row()], works: [], kind: 'favorite' });
    expect(view[0]).toMatchObject({ title: null, coverUrl: null, needsDescriptor: true });
  });

  it('orders explicit positions first, ascending', () => {
    const rows = [
      row({ series_ref: 'c', position: 2 }),
      row({ series_ref: 'a', position: 0 }),
      row({ series_ref: 'b', position: 1 }),
    ];
    expect(collectionView({ rows, kind: 'favorite' }).map((i) => i.seriesRef)).toEqual(['a', 'b', 'c']);
  });

  it('puts unpositioned rows after positioned ones, newest first', () => {
    const rows = [
      row({ series_ref: 'old', updated_at: 10 }),
      row({ series_ref: 'pinned', position: 0 }),
      row({ series_ref: 'new', updated_at: 90 }),
    ];
    expect(collectionView({ rows, kind: 'favorite' }).map((i) => i.seriesRef)).toEqual([
      'pinned',
      'new',
      'old',
    ]);
  });

  it('honours a limit', () => {
    const rows = [row({ series_ref: 'a' }), row({ series_ref: 'b' }), row({ series_ref: 'c' })];
    expect(collectionView({ rows, kind: 'favorite', limit: 2 })).toHaveLength(2);
  });

  it('returns nothing for an empty collection', () => {
    expect(collectionView({ rows: [], kind: 'favorite' })).toEqual([]);
  });
});
