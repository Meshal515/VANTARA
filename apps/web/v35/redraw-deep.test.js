// رحلة الرجوع (31 ديسمبر 2026): تبدّل صورة الحساب في أعلى الإعدادات كان يعيد بناء كل صفوفها، لأن المقارنة تنزل مستويين والصفوف في الرابع
import { expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { redraw } from './motion-system.js';

const page = (face, rows) => `<div class="sg"><div class="sg-main"><div class="sg-who"><button class="me"><img class="${face}"></button></div><div class="sg-groups"><section class="g"><div class="list">${rows.map((r) => `<button class="sg-row">${r}</button>`).join('')}</div></section></div></div></div>`;
const setup = () => { const { document } = parseHTML('<html><body><div id="h"></div></body></html>'), host = document.querySelector('#h'); const draw = (html) => () => { const t = document.createElement('div'); t.innerHTML = html; host.replaceChildren(...t.childNodes); }; return { host, draw }; };

it('ما لم يتغيّر يبقى عقدته نفسها ولو تغيّر شيء فوقه، وما تغيّر وحده يُبدّل، والصف كله لا جزء منه', () => {
  const { host, draw } = setup();
  draw(page('', ['المشغّل', 'القارئ', 'الإشعارات']))();
  const was = [...host.querySelectorAll('.sg-row')];
  redraw(host, draw(page('loaded', ['المشغّل', 'القارئ 2', 'الإشعارات'])));
  const now = [...host.querySelectorAll('.sg-row')];
  expect(now.map((n) => n.textContent)).toEqual(['المشغّل', 'القارئ 2', 'الإشعارات']);
  expect(now.map((n, i) => n === was[i])).toEqual([true, false, true]);
  expect(host.querySelector('.me img').className).toBe('loaded');
});
it('صف زاد وصف ذهب: الترتيب الجديد، والباقي عقده نفسها', () => {
  const { host, draw } = setup();
  draw(page('', ['أ', 'ب', 'ج']))();
  const [a, , c] = host.querySelectorAll('.sg-row');
  redraw(host, draw(page('', ['ج', 'د', 'أ'])));
  const now = [...host.querySelectorAll('.sg-row')];
  expect([now.map((n) => n.textContent).join(''), now[0] === c, now[2] === a]).toEqual(['جدأ', true, true]);
});
it('قائمة طويلة لم يتغيّر فيها إلا صف: لا يُقرأ داخل صف لم يُنزل إليه', () => {
  const { host, draw } = setup(), list = (n) => `<div class="chs">${Array.from({ length: 60 }, (_, i) => `<div class="mw-ch"><span><b>${i === n ? 'جديد' : i}</b></span></div>`).join('')}</div>`;
  draw(list(-1))();
  const inner = [...host.querySelectorAll('b')].map((b) => vi.spyOn(b, 'outerHTML', 'get'));
  redraw(host, draw(list(5)));
  expect(inner.filter((s) => s.mock.calls.length).length).toBeLessThanOrEqual(1);
});
