/**
 * «الحقوق والتراخيص» في «المساعدة»: كل خدمة بشعارها وفيم نستعملها، ثم المكتبات والخطوط والرسوم برخصها. البيانات في lib/credits.js.
 */
import { ARTISTS, ART_NOTE, FONTS, FONT_LICENSE, INDEPENDENT, INTRO, LIBRARIES, SERVICES, SERVICES_NOTE, SOURCE_URL } from '../../lib/credits.js';
import { MARKS } from './rights-marks.js';

export function renderRights({ el, glyph, body, group, row, open }) {
  const go = (url) => () => open(url);
  const latin = (n) => { n.dir = 'auto'; return n; };
  const service = (s) => {
    const card = el('button', 'rg-row'), mark = el('span', 'rg-mark'), text = el('span', 'rg-text');
    card.type = 'button';
    card.onclick = go(s.url);
    card.setAttribute('aria-label', `${s.name}. ${s.use} يفتح موقعها`);
    if (MARKS[s.id]) mark.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${MARKS[s.id]}"/></svg>`;
    else mark.textContent = s.name.replace(/^The/, '')[0];
    text.append(latin(el('strong', null, s.name)), el('small', null, s.use));
    card.append(mark, text);
    card.insertAdjacentHTML('beforeend', glyph('external', { cls: 'icon rg-out', size: 16 }));
    return card;
  };
  const library = (x) => row(x.name, { value: [x.license, x.use].filter(Boolean).join(' · '), run: go(x.url) });

  body.append(el('p', 'rg-lead', INDEPENDENT), el('p', 'rg-intro', INTRO));
  group('فانتارا', [
    row('مصدر الكود', { value: 'AGPL-3.0', run: go(SOURCE_URL), about: 'الكود المفتوح رخصة فانتارا GitHub' }),
    row('الاسم والشعار', { value: 'حقوق محفوظة' }),
  ]);
  group('الخدمات والبيانات', SERVICES.map(service), { id: 'services' }).querySelector('h2').after(el('p', 'rg-fonts', SERVICES_NOTE));
  for (const g of LIBRARIES) group(g.title, g.items.map(library), { id: 'rights' });
  const fonts = group('الخطوط', [row(`${FONTS.length} خطًّا`, { value: FONT_LICENSE.name, run: go(FONT_LICENSE.url) })]);
  fonts.append(latin(el('p', 'rg-fonts', FONTS.join(' · '))));
  const art = group('رسوم المعاينة', ARTISTS.map(library), { id: 'rights' });
  art.querySelector('h2').after(el('p', 'rg-fonts', ART_NOTE));
}
