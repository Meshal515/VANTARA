import { describe, expect, it } from 'vitest';
import { chapterLang, localizeFiller, sourceLabel, sourceRank } from './works.js';
import { needsTranslation } from './reader-translate.js';

const id = (lang) => `eu.kanade.tachiyomi.extension.${lang}.site@${lang}`;
const row = (sourceId) => ({ number: 5, sourceId, chapter: { name: 'Chapter 5' } });

describe('chapters in any language that is not Arabic', () => {
  it('carry their own language, and the reader offers to translate them all', () => {
    for (const [source, lang] of [[id('en'), 'en'], [id('ko'), 'ko'], [id('ja'), 'ja'], [id('ru'), 'ru'], ['eu.kanade.tachiyomi.extension.pt.x@pt-br', 'pt']]) {
      const [chapter] = localizeFiller([row(source)]);
      expect(chapter).toMatchObject({ lang, chapter: { name: 'الفصل 5', originalName: 'Chapter 5' } });
      expect(needsTranslation(chapter)).toBe(true);
    }
  });

  it('an Arabic chapter is never translated, from a bundled source or an extension', () => {
    for (const source of ['azora', id('ar')]) {
      const [chapter] = localizeFiller([row(source)]);
      expect(chapterLang(source)).toBe('ar');
      expect(needsTranslation(chapter)).toBe(false);
    }
  });

  it('the same chapter in two languages: Arabic, then English, then the rest; each source says its language', () => {
    const order = [id('ko'), id('en'), 'azora', id('fr')].sort((a, b) => sourceRank(a) - sourceRank(b));
    expect(order.slice(0, 2)).toEqual(['azora', id('en')]);
    expect(sourceLabel({ sourceId: id('ko'), label: 'Naver' })).toBe('Naver · كوري');
    expect(sourceLabel({ sourceId: id('en'), label: 'Weeb Central' })).toBe('Weeb Central · إنجليزي');
  });
});
