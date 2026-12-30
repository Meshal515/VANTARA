/**
 * سؤال المستودع الجديد: حسابك يذكر مستودع إضافات ليس على هذا الجهاز، والإضافة كود يعمل داخل التطبيق، فتُضاف بضغطتك.
 * بطاقة واحدة غير حاجبة تجمع المنتظر: لا تأخذ التركيز ولا توقف ما تحتها، وتبقى حتى تجيب.
 *
 * الاسم والرابط يكتبهما الخادم: نص فقط (textContent)، بلا محارف تحكم أو اتجاه، والنطاق الحقيقي يظهر دائمًا.
 */

const plain = (value, max) => String(value ?? '').replace(/\p{C}/gu, '').replace(/\s+/g, ' ').trim().slice(0, max);

/** النطاق كما يتصل به الجهاز؛ وعلى GitHub صاحب المستودع أيضًا، لأن النطاق وحده لا يميّزه. */
export function repositoryPlace(url) {
  const u = new URL(url);
  const github = /^(?:github\.com|raw\.githubusercontent\.com)$/.test(u.hostname);
  return plain([u.hostname, ...(github ? u.pathname.split('/').filter(Boolean).slice(0, 2) : [])].join('/'), 120);
}

export const extensionCount = (n) => (n === 0 ? 'بلا إضافات في حسابك' : n === 1 ? 'إضافة واحدة' : n === 2 ? 'إضافتان' : n <= 10 ? `${n} إضافات` : `${n} إضافة`);

let card = null;

/** يعرض المنتظر أو يخفي البطاقة. `decide(repository, yes)` من extension-sync.js. */
export function showExtensionConsent(list, decide, doc = globalThis.document) {
  card?.remove();
  card = null;
  if (!list?.length) return null;
  const el = (tag, cls, text) => { const node = doc.createElement(tag); if (cls) node.className = cls; if (text != null) node.textContent = text; return node; };
  card = el('section', 'vask');
  card.setAttribute('role', 'status');
  card.append(el('strong', 'vask__title', list.length === 1 ? 'في حسابك مستودع إضافات جديد على هذا الجهاز' : 'في حسابك مستودعات إضافات جديدة على هذا الجهاز'));
  card.append(el('p', 'vask__note', 'أضفه إن كنت تعرفه: إضافاته تعمل داخل التطبيق.'));
  const rows = el('div', 'vask__rows');
  for (const repository of list) {
    const row = el('div', 'vask__row');
    const copy = el('div', 'vask__copy');
    const place = el('bdi', 'vask__place', repositoryPlace(repository.url));
    place.setAttribute('dir', 'ltr');
    copy.append(el('bdi', 'vask__name', plain(repository.name, 60) || 'مستودع بلا اسم'), place, el('span', 'vask__count', extensionCount(repository.count)));
    const buttons = [];
    const button = (cls, text, yes) => {
      const b = el('button', cls, text);
      b.type = 'button';
      b.setAttribute('aria-label', `${text}: ${repositoryPlace(repository.url)}`);
      b.addEventListener('click', () => { for (const x of buttons) x.disabled = true; void decide(repository, yes); });
      buttons.push(b);
      return b;
    };
    row.append(copy, button('vask__no', 'لا', false), button('vask__yes', 'أضف', true));
    rows.append(row);
  }
  card.append(rows);
  doc.body.append(card);
  return card;
}
