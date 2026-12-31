import { describe, expect, it } from 'vitest';
import { readLine } from './chapter-translation.js';

describe('سطر زر القراءة', () => {
  it('المصدر لا يتبدل تحت الإصبع والمصادر تصل: يُكتب مرة حين يُحسم', () => {
    const arrived = ['noee', 'MangaTuk', 'MangaSwat', 'Team X'];
    const seen = [...arrived.map((s) => readLine('الفصل 0', s, false)), readLine('الفصل 0', 'Team X', true)];
    expect([...new Set(seen)]).toEqual(['الفصل 0', 'الفصل 0 · Team X']);
    expect(readLine('الفصل 3', '', true)).toBe('الفصل 3');
  });
});
