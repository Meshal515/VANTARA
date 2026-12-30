import { afterEach, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { openOwnerRecovery } from './cloudflare-wizard.js';

afterEach(() => vi.unstubAllGlobals());

it('المالك الذي نسي الرمز يعرف مخرجيه: جهاز آخر داخل الخادم، أو رمز جديد، ويعرف ما يُمسح قبل أن يضغط', () => {
  const { document } = parseHTML('<html><body></body></html>');
  const open = vi.fn();
  vi.stubGlobal('document', document);
  vi.stubGlobal('window', { open });
  openOwnerRecovery({ mount: document.body, server: { id: 's', url: 'https://x.workers.dev', name: 'العيال' }, cfClient: {}, deviceProof: vi.fn() });
  const text = document.body.textContent;
  expect(text).toMatch(/جهاز آخر داخل الخادم.*اطلب الانضمام/);
  expect(text).toMatch(/أنشئ رمزًا جديدًا/);
  expect(text).toMatch(/Account Settings → Read.*Workers Scripts → Edit/);
  expect(text).toMatch(/تُمسح كلمة مرور حسابك ورمز PIN/);
  document.querySelector('.vacct__upload-pill').onclick();
  expect(open.mock.calls[0][0]).toBe('https://dash.cloudflare.com/profile/api-tokens');
});
