import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LUNA_EXPECT_TTL_MS, TEXT_PROMPT_VERSION, classifyTranslationError, expectLuna, expectedLunaPages, incompleteReasonsOf, settleLuna, unansweredIds } from './translate.js';

describe('a bubble Luna left out is known, so the page is retried', () => {
  it('flags readable bubbles with no Arabic, but not sfx, signs or credits', () => {
    const readable = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }, { id: 'e' }];
    const reply = {
      regions: [
        { id: 'a', kind: 'speech', arabic: 'نعم' },
        { id: 'b', kind: 'speech', arabic: null },
        { id: 'c', kind: 'sfx', arabic: null },
        { id: 'd', kind: 'sign', arabic: null },
      ],
    };
    expect(unansweredIds(readable, reply)).toEqual(['b', 'e']);
    expect(unansweredIds(readable, null)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});

it('the app and the server agree on the prompt version', () => {
  const worker = readFileSync(new URL('../../../services/sync-worker/src/translate.ts', import.meta.url), 'utf8');
  expect(Number(/export const TEXT_PROMPT_VERSION = (\d+);/.exec(worker)?.[1])).toBe(TEXT_PROMPT_VERSION);
});

describe('reader exception classification', () => {
  it('does not label every thrown exception as offline', () => {
    expect(classifyTranslationError(new Error('image'))).toBe('image_fetch_failed');
    expect(classifyTranslationError(new DOMException('cancelled', 'AbortError'))).toBe('aborted');
    expect(classifyTranslationError(new Error('bridge exploded'))).toBe('native_bridge_failed');
    expect(classifyTranslationError(new TypeError('Failed to fetch'))).toBe('network_failed');
    expect(classifyTranslationError(new Error('Network request failed'))).toBe('network_failed');
    expect(classifyTranslationError(new Error('unexpected'))).toBe('reader_exception');
    expect(classifyTranslationError(new Error('anything'), false)).toBe('offline');
  });
});

describe('Luna chunk hints', () => {
  it('counts other routed pages of the same chapter and mode, and expires stale ones', () => {
    const t = 1_000_000;
    expectLuna('a', { chapterKey: 'c9' }, t);
    expectLuna('b', { chapterKey: 'c9' }, t);
    expectLuna('c', { chapterKey: 'c9', speed: 'fast' }, t);
    expectLuna('d', { chapterKey: 'other' }, t);
    expect(expectedLunaPages({ pageHash: 'a', chapterKey: 'c9' }, t)).toBe(1);
    settleLuna('b');
    expect(expectedLunaPages({ pageHash: 'a', chapterKey: 'c9' }, t)).toBe(0);
    expect(expectedLunaPages({ pageHash: 'z', chapterKey: 'c9', speed: 'fast' }, t)).toBe(1);
    expect(expectedLunaPages({ pageHash: 'z', chapterKey: 'c9', speed: 'fast' }, t + LUNA_EXPECT_TTL_MS + 1)).toBe(0);
    for (const h of ['a', 'c', 'd']) settleLuna(h);
  });
});

it('derives every incomplete condition with its count', () => {
  expect(incompleteReasonsOf({})).toBeNull();
  expect(incompleteReasonsOf({
    coverageUnknown: 2,
    regions: [{ status: 'skipped:unreadable' }, { status: 'pending' }],
    unanswered: 1, drawn: 1, planned: 3,
    renderCounts: { residualLatin: 1, noFit: 2 },
  })).toEqual({ coverageUnknown: 2, unreadable: 1, unanswered: 1, notDrawn: 2, residualLatin: 1, noFit: 2 });
  expect(incompleteReasonsOf({ readable: 0, textless: false })).toEqual({ noReadable: 1 });
});
