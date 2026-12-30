/** رأس كل فئة: ما تفعله خياراتها الآن، مرسومًا لا موصوفًا. يتغير مع المفاتيح تحته. `pic` صورة من أعمال المستخدم، وبلاها أرضية هادئة. */
import { formatBytes } from '../../lib/downloads/units.js';

const image = (src) => Object.assign(new Image(), { src, alt: '', decoding: 'async' });

/** «هكذا يصلك»: إشعار كما سيظهر على الجهاز بخياراتك. `phone`: هذا الجهاز جوال يستقبل والتطبيق مقفل. */
export function alertsHead({ el, popups, phone, pic = null }) {
  const card = el('section', 'sh-alert');
  card.setAttribute('aria-label', 'هكذا يصلك الإشعار الآن');
  if (pic) card.append(image(pic));
  const on = phone ? popups.phone : popups.enabled;
  const note = el('div', `sh-note${on ? '' : ' is-off'}`);
  const text = el('span', 'sg-text');
  const open = phone && !popups.lockPreview;
  text.append(el('strong', null, !on ? (phone ? 'لا يصلك شيء والتطبيق مقفل' : 'لا تنبيهات داخل التطبيق') : open ? 'فانتارا' : 'ريم'), el('small', null, !on ? 'تجده في صفحة الإشعارات متى فتحتها' : open ? 'رسالة جديدة' : 'وصلتِ للحلقة الأخيرة؟'));
  if (on) { const mark = el('span', 'sh-app'); mark.append(el('i')); note.append(mark); }
  note.append(text);
  if (on) note.append(el('small', 'sh-when', 'الآن'));
  card.append(note);
  return card;
}

/** المساحة في الويب وويندوز: تقدير المتصفح نفسه لما يحفظه التطبيق، وما بقي له. لا رقم حتى يردّ. */
export function storageHead({ el, storage = globalThis.navigator?.storage }) {
  const box = el('section', 'sp-total');
  const big = el('span', 'sp-big', '—');
  big.dir = 'ltr';
  const note = el('small', null, 'يحسب المساحة…');
  box.append(big, note);
  void Promise.resolve(storage?.estimate?.()).then((e) => {
    if (!Number.isFinite(e?.usage)) { box.remove(); return; }
    big.textContent = formatBytes(e.usage) ?? '0 B';
    note.textContent = Number.isFinite(e.quota) ? `يحفظها فانتارا على هذا الجهاز، ومتاح له ${formatBytes(e.quota - e.usage)}` : 'يحفظها فانتارا على هذا الجهاز';
  }).catch(() => box.remove());
  return box;
}

/** مشهد مانجا بفقاعتين: بلغته، أو بالعربية حين تُفعَّل الترجمة. */
export function translationHead({ el, on, pic = null }) {
  const card = el('section', `sh-page${on ? ' is-ar' : ''}`);
  card.setAttribute('aria-label', on ? 'صفحة بعد الترجمة' : 'صفحة بلغتها الأصلية');
  if (pic) card.append(image(pic));
  for (const [cls, en, ar] of [['a', 'She is still walking.', 'ما زالت تمشي.'], ['b', 'Then the sun will follow.', 'إذن ستتبعها الشمس.']]) {
    const b = el('p', `sh-bubble sh-bubble--${cls}`, on ? ar : en);
    b.dir = on ? 'rtl' : 'ltr';
    card.append(b);
  }
  return card;
}

/** حالة المزامنة بكلمتها، وفعل واحد. */
export function syncHead({ el, glyph, message, when, bad, run }) {
  const card = el('section', `sh-sync${bad ? ' is-bad' : ''}`);
  const mark = el('span', 'sh-sync-mark');
  mark.innerHTML = glyph(bad ? 'alert' : 'check', { size: 30 });
  const text = el('div');
  text.append(el('strong', null, message), el('small', null, when ? `آخر مزامنة ${when}` : 'لم تكتمل مزامنة بعد'));
  const b = el('button', 'sh-btn');
  b.type = 'button';
  b.innerHTML = glyph('refresh', { size: 20 });
  b.append(el('span', null, 'زامن الآن'));
  b.onclick = () => { b.disabled = true; void Promise.resolve(run()).finally(() => { b.disabled = false; }); };
  card.append(mark, text, b);
  return card;
}

/** من أنت هنا، وبماذا يُحمى حسابك. */
export function accountHead({ el, avatar, name, handle, server, open }) {
  const card = el('button', 'sh-me');
  card.type = 'button';
  const text = el('span', 'sg-text');
  const who = el('strong', null, name);
  who.dir = 'auto';
  const at = el('small', null, handle);
  at.dir = 'auto';
  text.append(who, at);
  if (server) { const s = el('small', 'sh-me-server', server); s.dir = 'auto'; text.append(s); }
  card.append(avatar, text);
  card.setAttribute('aria-label', `ملفّك: ${name}`);
  card.onclick = open;
  return card;
}

export function aboutHead({ el, version, channel, pic = null }) {
  const card = el('section', 'sh-about');
  if (pic) card.append(image(pic));
  const text = el('div');
  const word = el('strong', null, 'VANTARA');
  word.dir = 'ltr';
  text.append(word, el('small', null, `الإصدار ${version}${channel ? ` · ${channel}` : ''}`));
  card.append(text);
  return card;
}
