/** عارض أندرويد أقدم مما تحتاجه الواجهة: القشرة تفتح صفحة مفهومة عليه، والحد المكتوب هو ما يحتاجه التصميم فعلًا. */
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import config from '../../../capacitor.config.ts';

const page = readFileSync(new URL('../old-webview.html', import.meta.url), 'utf8');

it('الحد في القشرة والصفحة واحد، والصفحة موجودة حيث تبحث القشرة', () => {
  expect(config.server.errorPath).toBe('old-webview.html');
  expect(config.android.minWebViewVersion).toBe(111);
  expect(page).toContain(`المطلوب ${config.android.minWebViewVersion} `);
  expect(page).toContain(`v < ${config.android.minWebViewVersion}`);
});

it('الصفحة نفسها تعمل على العارض القديم: لا وحدات ولا صياغة ولا CSS أحدث من Chromium 60', () => {
  for (const modern of [/type="module"/, /=>/, /\bconst\b|\blet\b/, /\?\./, /\?\?/, /color-mix|:has\(|@container|inset:|aspect-ratio|\bgap:|dvh|:is\(/]) expect(page).not.toMatch(modern);
});
