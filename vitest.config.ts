import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // ملف بعد ملف: كان شرطًا لاختبارات تشترك في قاعدة واحدة (أُرشفت). رفعه يحتاج تجربة على CI أولًا
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 60_000,
    hookTimeout: 90_000,
    // الواجهة JS خالص بلا bundler، فاختباراتها بامتداد .js وخارج src
    include: ['**/src/**/*.test.ts', 'apps/web/**/*.test.js'],
  },
});
