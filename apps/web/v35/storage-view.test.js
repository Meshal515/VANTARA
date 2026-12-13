import { describe, expect, it } from 'vitest';
import { breakdown, pageDefaults, preselected, selectedBytes } from './storage-view.js';

const kinds = [
  { id: 'torrentStreams', cache: true, deletable: true, bytes: 18 * 1024 ** 3, busy: false },
  { id: 'playerCache', cache: true, deletable: true, bytes: 300 * 1024 ** 2, busy: true },
  { id: 'mangaPages', cache: true, deletable: true, bytes: 0, busy: false },
  { id: 'translationModels', cache: false, deletable: true, bytes: 900 * 1024 ** 2, busy: false },
  { id: 'videoDownloads', cache: false, deletable: false, bytes: 5 * 1024 ** 3, busy: false },
];

describe('storage management selection', () => {
  it('preselects only non-empty caches that are not in use; never models or downloads', () => {
    expect([...preselected(kinds)]).toEqual(['torrentStreams']);
  });
  it('counts only what will really be deleted', () => {
    expect(selectedBytes(kinds, new Set(['torrentStreams', 'videoDownloads']))).toBe(18 * 1024 ** 3);
  });
});

describe('storage settings page', () => {
  const MB = 1024 ** 2;
  const list = [
    { id: 'playerCache', cache: true, deletable: true, bytes: 300 * MB },
    { id: 'translatedPages', cache: true, deletable: true, bytes: 100 * MB },
    { id: 'translationModels', cache: false, deletable: true, bytes: 900 * MB },
    { id: 'videoDownloads', cache: false, deletable: false, bytes: 2000 * MB },
  ];
  it('splits the total into downloads, temporary, translation and the rest without counting twice', () => {
    expect(breakdown({ kinds: list, appTotal: 4000 * MB, manga: 200 * MB }))
      .toEqual({ total: 4000 * MB, downloads: 2200 * MB, temp: 300 * MB, translation: 1000 * MB, other: 500 * MB });
  });
  it('never shows a negative remainder when the engine total lags behind', () => {
    expect(breakdown({ kinds: list, appTotal: 0 }).other).toBe(0);
  });
  it('leaves translated pages unchecked on the page', () => {
    expect([...pageDefaults(list)]).toEqual(['playerCache']);
  });
});
