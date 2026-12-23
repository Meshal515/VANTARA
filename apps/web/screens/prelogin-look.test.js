/**
 * شكل شاشات ما قبل الدخول كما يصل للعين: قاعدة الأزرار العامة في styles.css (صنف + عنصر) كانت أقوى من صنف واحد،
 * فتمسح خلفية البطاقات والأزرار وإطارها وإن كانت مكتوبة. الفحص يحسب القاعدة الفائزة فعلًا، لا وجود النص.
 */
import fs from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';

const css = (name) => fs.readFileSync(new URL(name, import.meta.url), 'utf8');
const welcomeCss = () => /style\.textContent = `([\s\S]*?)`;/.exec(css('./welcome.js'))?.[1] ?? '';

/** القواعد خارج @media بالترتيب: [محدِّد، أوزانه، تصريحاته]. */
function rulesOf(text) {
  const out = [];
  let depth = 0, head = '', i = 0;
  const src = text.replace(/\/\*[\s\S]*?\*\//g, '');
  while (i < src.length) {
    const open = src.indexOf('{', i);
    if (open < 0) break;
    head = src.slice(i, open).replace(/[\s\S]*;/, '').trim();
    if (head.startsWith('@')) { // يُتجاوز كاملًا: شروط العرض والحركة ليست الحالة الأساسية
      for (depth = 1, i = open + 1; depth && i < src.length; i += 1) depth += src[i] === '{' ? 1 : src[i] === '}' ? -1 : 0;
      continue;
    }
    const close = src.indexOf('}', open);
    for (const selector of head.split(/,(?![^(]*\))/)) out.push([selector.trim(), src.slice(open + 1, close)]);
    i = close + 1;
  }
  return out;
}
const weight = (s) => (s.match(/[.[]|:(?!not|is|:)[a-z-]+/g) ?? []).length * 100 + (s.match(/(^|[\s>+~(])[a-z][a-z0-9]*/g) ?? []).length;
const sheet = [css('../styles.css'), css('../account.css'), welcomeCss()].flatMap(rulesOf);

function winner(node, property) {
  let best = null;
  for (const [selector, body] of sheet) {
    if (/::|:(hover|active|focus|disabled)/.test(selector)) continue;
    const value = [...body.matchAll(new RegExp(`(?:^|;|\\s)${property}(?:-color)?:\\s*([^;]+)`, 'g'))].at(-1)?.[1]?.trim();
    if (!value) continue;
    // linkedom لا يفهم «:not(.v35 *)»: العنصر هنا خارج ‎.v35 دائمًا، فالشرط محقق ووزنه محسوب
    let hit = false;
    try { hit = node.matches(selector.replace(/:not\(\.v35 \*\)/g, '')); } catch { continue; }
    const score = weight(selector) + (/!important/.test(value) ? 10_000 : 0);
    if (hit && (!best || score >= best.score)) best = { score, value, selector };
  }
  return best;
}

let document;
beforeEach(() => {
  ({ document } = parseHTML('<html><head></head><body></body></html>'));
  vi.stubGlobal('document', document);
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {}, removeEventListener() {} });
  vi.stubGlobal('requestAnimationFrame', (cb) => setTimeout(cb, 0));
  const map = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) });
});
const put = (html) => { document.body.innerHTML = html; return document.body.querySelector('[data-t]'); };

describe('شاشات ما قبل الدخول', () => {
  it.each([
    ['بطاقة الترحيب', '<main class="vwel"><button class="vwel__card" data-t></button></main>', ['background', 'border']],
    ['بطاقة الترحيب الأولى', '<main class="vwel"><button class="vwel__card vwel__card--primary" data-t></button></main>', ['background', 'border']],
    ['+ الكبيرة في خوادم فارغة', '<div class="gate"><button class="gate-empty-plus" data-t></button></div>', ['background', 'border']],
    ['«متابعة الحساب النشط»', '<div class="gate"><button class="gate__resume" data-t></button></div>', ['background', 'border']],
    ['بقية الأعضاء «+4»', '<div class="gate"><button class="gate-members__more" data-t></button></div>', ['background']],
    ['طول الرمز المختار', '<div class="vacct"><button class="vacct__pin-len vacct__pin-len--on" data-t></button></div>', ['background', 'color']],
    ['«دخول الخادم»', '<div class="gate"><button class="gate__enter" data-t></button></div>', ['background', 'color']],
  ])('%s: خلفيته ولونه المكتوبان هما ما يظهر', (_name, html, properties) => {
    const node = put(html);
    for (const property of properties) expect(winner(node, property)?.value, property).not.toMatch(/^(none|inherit)/);
  });

  it('طلب الانضمام مخفي قبل المعاينة، وإن كان له صنف يرتّب خاناته', () => {
    expect(winner(put('<div class="vacct"><div class="vacct__fields" hidden data-t></div></div>'), 'display').value).toMatch(/^none/);
  });

  it('خوادم فارغة: زران بالاسم يفتحان الانضمام والإنشاء مباشرة، لا + وحدها', async () => {
    const { screenServersGate } = await import('./accounts.js');
    const went = [];
    screenServersGate({ mount: (node) => document.body.append(node), onEnterServer() {}, onJoinServer: () => went.push('join'), onCreateServer: () => went.push('create') });
    const press = (label) => [...document.querySelectorAll('.gate__choices button')].find((b) => b.textContent === label)?.onclick();
    press('الانضمام لخادم');
    press('إنشاء خادم');
    expect(went).toEqual(['join', 'create']);
    expect(document.querySelector('.gate-empty-plus'), '+ الكبيرة باقية').toBeTruthy();
  });

  it('معالج الإنشاء: زر البدء في شريط ثابت، وأسماء أزرار Cloudflare معزولة فلا ينقلب ترتيبها', async () => {
    const { WIZARD_DRAFT_KEY, openCreateServerWizard } = await import('./cloudflare-wizard.js');
    localStorage.setItem(WIZARD_DRAFT_KEY, JSON.stringify({ serverName: 'الديوانية', username: 'owner', displayName: 'المالك', workerSlug: 'vantara-sync-abc', serverId: 'srv-1', updatedAt: Date.now() }));
    openCreateServerWizard({ mount: document.body, cfClient: {}, fetchImpl: async () => { throw new Error('offline'); } });
    const start = [...document.querySelectorAll('.vacct__create')].find((b) => /الإعداد|إنشاء/.test(b.textContent));
    expect(start?.parentElement.className).toBe('vacct__foot');
    expect(winner(start.parentElement, 'position').value).toBe('sticky');
    expect([...document.querySelectorAll('.vacct__perm-note bdi')].map((b) => b.textContent)).toEqual(['Continue to summary', 'Create Token', 'Copy']);
  });

  it('فشل الإعداد يُقال بالعربية: لا رمز داخليًا ولا نص متصفح', async () => {
    const { wizardErrorText } = await import('./cloudflare-wizard.js');
    const errors = [new Error('bootstrap_503'), new TypeError('Failed to fetch'), Object.assign(new Error('server_limit_reached'), { code: 'server_limit_reached' }), Object.assign(new Error('x'), { code: 'invalid_api_token' })];
    for (const text of errors.map(wizardErrorText)) expect(text).not.toMatch(/bootstrap|fetch|_/);
    expect(wizardErrorText(new Error('رمزك بلا صلاحية D1'))).toBe('رمزك بلا صلاحية D1');
  });
});
