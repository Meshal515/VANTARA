/** عالم الدخول: فن واحد لكل الشاشات، يبقى بينها ويذهب كله مع الرئيسية. ولا بنفسجي في شاشات الدخول وتنبيهاتها. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { coverWorld, currentWorld, holdWorld } from './entry-world.js';
import { openWindow } from './entry-ui.js';
import { pinPad } from './pin-pad.js';
import { CLEAN_RULES } from '../lib/adult-filter.js';

let document;
beforeEach(() => {
  ({ document } = parseHTML('<html><body><div id="root"></div></body></html>'));
  const map = new Map();
  vi.stubGlobal('document', document);
  vi.stubGlobal('innerWidth', 390);
  vi.stubGlobal('innerHeight', 844);
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('localStorage', { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) });
});
afterEach(() => vi.unstubAllGlobals());
const worlds = () => document.querySelectorAll('.eworld').length;

describe('عالم الدخول', () => {
  it('عنصر واحد مهما تبدلت الشاشات، ويُهدم مع آخر من يتركه', () => {
    const first = holdWorld('welcome');
    const second = holdWorld('gate');
    expect(second.world).toBe(first.world);
    expect(worlds()).toBe(1);
    first.release();
    first.release(); // الترك مرتين لا يسرق حصة غيره
    expect(worlds()).toBe(1);
    second.release();
    expect(worlds()).toBe(0);
    expect(currentWorld()).toBeNull();
    expect(document.documentElement.hasAttribute('data-entry')).toBe(false);
  });

  // «اللي أرسلتها لك هذيك احذفها من شاشة تسجيل الدخول، هي فقط للعرض» (المالك، 31 ديسمبر 2026)
  it('الجدار أغلفة أعمال حقيقية وحدها، وغلاف لم يُحمّل يبدله غلاف من عموده لا صورة عرض', () => {
    const of = (s) => Array.from({ length: 6 }, (_, i) => `https://art.example/${s}${i}.jpg`);
    localStorage.setItem('vantara.entry.art.v1', JSON.stringify({ rules: CLEAN_RULES, manga: of('m'), anime: of('a'), cinema: of('c') }));
    const hold = holdWorld('welcome'), images = () => [...document.querySelectorAll('.eworld__tile img')].map((i) => i.getAttribute('src'));
    expect(images().length).toBeGreaterThan(30);
    expect(images().filter((s) => !s.startsWith('https://art.example/'))).toEqual([]);
    const first = document.querySelector('.eworld__tile img'), was = first.getAttribute('src');
    first.onerror();
    expect(first.getAttribute('src')).not.toBe(was);
    expect(first.getAttribute('src')).toMatch(/^https:\/\/art\.example\/m/);
    hold.release();
  });
  it('بلا أغلفة محفوظة ولا شبكة: الجدار نفسه ببطاقات بلا صور', async () => {
    const hold = holdWorld('welcome');
    await hold.world.ready;
    expect(document.querySelectorAll('.eworld__tile').length).toBeGreaterThan(30);
    expect(document.querySelectorAll('.eworld img').length).toBe(0);
    hold.release();
  });

  it('صفحة كتابة فوق شاشة: تختفي الشاشة ويبقى الفن، والإغلاق يرجعهما، ولو فُتحت صفحتان', () => {
    const hold = holdWorld('gate');
    const back = coverWorld();
    const inner = coverWorld();
    expect(hold.world.state).toBe('page');
    inner();
    expect(document.documentElement.hasAttribute('data-entry-cover')).toBe(true);
    back();
    expect(document.documentElement.hasAttribute('data-entry-cover')).toBe(false);
    expect(hold.world.state).toBe('gate');
    hold.release();
  });

  it('الشاشة تحت صفحة مفتوحة لا تُعتم الفن فوق الورقة، وظلّها يرجع معها حين تُغلق', () => {
    const { world, release } = holdWorld('gate');
    const shade = () => document.querySelector('.eworld__shade').getAttribute('style');
    world.horizon(200, { of: 'gate' });
    const own = shade();
    const back = coverWorld();
    // الظل يبقى مكانه تحت الورقة (31 ديسمبر 2026): كان ينزل قبل أن تصل فيلمع أسفل الجدار لحظة
    const page = shade();
    expect(page).toBe(own);
    world.horizon(230, { of: 'gate' });
    expect(shade()).toBe(page);
    world.horizon(200, { of: 'gate' });
    back();
    expect(shade()).toBe(own);
    release();
  });

  // صورة المالك (31 ديسمبر 2026): «حساباتي» تومض ثم يغطيها جدار الأغلفة ويبقى، فلا وجه ولا زر
  it('تبديل الحساب والرئيسية ما زالت في الصفحة: الفن تحت شاشة الدخول، ولو كان فوق الرئيسية قبلها', () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('network')));
    document.querySelector('#root').innerHTML = '<div class="v35"></div>';
    const lock = coverWorld('page', { instant: true });
    expect(document.querySelector('.eworld').className).toMatch(/eworld--over/);
    const gate = holdWorld('gate', { network: true, over: false });
    expect(document.querySelector('.eworld').className).not.toMatch(/eworld--over/);
    lock(); gate.release();
    const first = holdWorld('gate', { network: true, over: false });
    expect(document.querySelector('.eworld').className).not.toMatch(/eworld--over/);
    first.release();
  });

  it('من داخل التطبيق: الصفحة تأتي بفنها فوق الرئيسية، بلا طلب شبكة، ولا تترك شيئًا بعدها', () => {
    const fetched = vi.fn(() => Promise.reject(new Error('network')));
    vi.stubGlobal('fetch', fetched);
    document.querySelector('#root').innerHTML = '<div class="v35"></div>';
    const w = openWindow({ kind: 'page', label: 'إنشاء خادم' });
    expect(document.querySelector('.eworld').className).toMatch(/eworld--over/);
    expect(w.close.parentNode).toBe(w.root); // الإغلاق على الشاشة، لا يتحرك مع الورقة
    w.dismiss(true);
    expect(worlds()).toBe(0);
    expect(fetched).not.toHaveBeenCalled();
  });
});

it('قفل الحساب: ما فوق ورقة الرمز فن لا رئيسية، ولو رُكّبت الرئيسية بعد القفل', () => {
  const gate = holdWorld('gate');
  const pad = pinPad({ mode: 'enter', solid: true, title: 'سارة', submit: async () => ({}) });
  expect(document.querySelector('.vpin--world.vpin--solid')).not.toBeNull();
  gate.release();
  document.querySelector('#root').innerHTML = '<div class="v35"></div>';
  expect(document.querySelector('.eworld').className).toMatch(/eworld--over/);
  pad.close();
  expect(worlds()).toBe(0);
});

/** درجات البنفسجي وما حولها (زهري الأرجواني والنيلي)، لا الرمادي القريب من الحياد. */
function purples(css) {
  const out = [];
  const check = (r, g, b, raw) => {
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    if (d < 7 || d / max < 0.12) return;
    const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    if (h * 60 > 244 && h * 60 < 320) out.push(raw);
  };
  for (const m of css.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi)) { const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]; check(...[0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)), m[0]); }
  for (const m of css.matchAll(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/g)) check(+m[1], +m[2], +m[3], m[0]);
  return out;
}
it('لا بنفسجي في شاشات الدخول ولا في التنبيه الذي يظهر فوقها (قرار المالك، 30 ديسمبر)', () => {
  const file = (p) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8');
  const styles = file('../styles.css');
  const toasts = styles.slice(styles.indexOf('.toasts:not'), styles.indexOf('كتلة إعدادات'));
  expect(purples('#211e2b rgba(24, 22, 31, .94) #8f5cff')).toHaveLength(3); // المقياس يعرف ما كان
  expect(purples(toasts)).toEqual([]);
  for (const f of ['../account.css', './entry-ui.js', './entry-world.js', './welcome.js', './choose-look.js', './gate-carousel.js', './accounts.js', './add-account.js', './join-server.js', './cloudflare-wizard.js', './pin-pad.js', './safe-exit.js', './security-notice.js', './server-update.js']) expect(purples(file(f)), f).toEqual([]);
});
