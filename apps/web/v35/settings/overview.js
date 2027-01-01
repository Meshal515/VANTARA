/**
 * الإعدادات الرئيسية (المالك، 31 ديسمبر 2026): البحث، ثم حسابك، ثم «إدارة الخادم» لمالكه، ثم أسماء الصفحات. لا بطاقات مصورة ولا
 * شرح تحت الأسماء. على الكمبيوتر هذه القائمة عمود ثابت والصفحة بجانبها.
 */
import { pendingUpdate, updateMark } from '../../lib/update-mark.js';

const image = (src) => Object.assign(new Image(), { src, alt: '', decoding: 'async' });

/**
 * @param {HTMLElement} body
 * @param {{ el, glyph, me: { node: Node, name: string, line: string, open: Function }, server: { node: Node, name: string, line: string, waiting?: Promise<number>|null }|null,
 *   categories: object[], current: string|null, wide: boolean, warn: Record<string, string>, values?: Record<string, string|null>, open: (id: string, at?: object|null) => void, version: string, index: () => Array<{ cat: string, title: string, text: string, row?: string }> }} o
 */
export function renderSettingsHome(body, o) {
  const { el, glyph } = o;
  const root = el('div', `sg${o.wide ? ' sg--wide' : ''}`);
  const search = el('label', 'sg-search');
  search.innerHTML = glyph('search', { size: 20 });
  const input = Object.assign(el('input'), { type: 'search', placeholder: 'ابحث في الإعدادات', enterKeyHint: 'search' });
  input.setAttribute('aria-label', 'ابحث في الإعدادات');
  search.append(input);

  const results = el('div', 'sg-results');
  results.hidden = true;
  results.setAttribute('role', 'region');
  results.setAttribute('aria-live', 'polite');
  const main = el('div', 'sg-main');
  const byId = new Map(o.categories.map((c) => [c.id, c]));

  /** حسابك، وخادمك: وجه واسم وسطر. */
  const card = (id, { node, name, line }, run) => {
    const b = el('button', `sg-me${id && o.current === id ? ' is-current' : ''}`);
    b.type = 'button';
    if (id) b.dataset.cat = id;
    if (id && o.current === id) b.setAttribute('aria-current', 'page');
    const text = el('span', 'sg-text');
    const title = el('strong', null, name), small = el('small', null, line);
    title.dir = small.dir = 'auto';
    text.append(title, small);
    b.append(node, text);
    b.insertAdjacentHTML('beforeend', glyph('chevron', { cls: 'icon sg-chev', size: 18 }));
    b.onclick = run;
    return b;
  };
  const who = el('div', 'sg-who');
  who.append(card(null, o.me, o.me.open));
  if (o.server) {
    const mine = card('serverManage', o.server, () => o.open('serverManage'));
    who.append(mine);
    // من ينتظر موافقتك يُعرف من هنا
    void Promise.resolve(o.server.waiting).then((n) => { if (n) { const small = mine.querySelector('small'); small.textContent = n === 1 ? 'طلب انضمام ينتظرك' : n === 2 ? 'طلبا انضمام ينتظرانك' : n > 10 ? `${n} طلب انضمام ينتظرك` : `${n} طلبات انضمام تنتظرك`; small.classList.add('is-warn'); } }).catch(() => {});
  }

  const row = (c) => {
    const b = el('button', `sg-row${o.current === c.id ? ' is-current' : ''}`);
    b.type = 'button';
    b.dataset.cat = c.id;
    if (o.current === c.id) b.setAttribute('aria-current', 'page');
    b.innerHTML = glyph(c.icon, { size: 24, solid: true });
    const text = el('span', 'sg-text');
    text.append(el('strong', null, c.title));
    if (o.warn[c.id]) text.append(el('small', 'is-warn', o.warn[c.id]));
    b.append(text);
    if (o.values?.[c.id]) b.append(el('span', 'sg-value', o.values[c.id]));
    if (c.id === 'about' && pendingUpdate()) b.append(updateMark());
    b.insertAdjacentHTML('beforeend', glyph('chevron', { cls: 'icon sg-chev', size: 18 }));
    b.onclick = () => o.open(c.id);
    return b;
  };
  const bands = [...new Set(o.categories.map((c) => c.band))].map((band) => {
    const g = el('nav', 'sg-group');
    g.setAttribute('aria-label', band === 1 ? 'الإعدادات' : 'الحساب والمساعدة');
    g.append(...o.categories.filter((c) => c.band === band).map(row));
    return g;
  });
  main.append(who, ...bands, el('p', 'sg-version', o.version));

  let index = null;
  const fold = (s) => String(s ?? '').toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
  input.oninput = () => {
    const needle = fold(input.value.trim());
    main.hidden = Boolean(needle);
    results.hidden = !needle;
    // القائمة قصرت: الحقل يبقى أمام العين لا خلف الترويسة
    search.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
    if (!needle) return;
    index ??= [...o.categories.map((c) => ({ cat: c.id, title: c.title, text: c.words ?? '' })), ...o.index()];
    const words = needle.split(/\s+/);
    const seen = new Set();
    const hits = index.filter((x) => { const hay = fold(`${x.title} ${x.text} ${x.in ?? byId.get(x.cat)?.title ?? ''}`); const key = `${x.cat}|${x.title}`; return words.every((w) => hay.includes(w)) && !seen.has(key) && seen.add(key); })
      .sort((a, b) => Number(!fold(a.title).includes(needle)) - Number(!fold(b.title).includes(needle))).slice(0, 24);
    if (!hits.length) return void results.replaceChildren(el('p', 'sg-none', 'لا شيء بهذا الاسم في الإعدادات.'));
    results.replaceChildren(...hits.map((x) => {
      const b = el('button', 'sg-row');
      b.type = 'button';
      b.innerHTML = glyph(x.icon ?? byId.get(x.cat)?.icon ?? 'sliders', { size: 24, solid: true });
      const text = el('span', 'sg-text');
      const place = x.in ?? byId.get(x.cat)?.title;
      text.append(el('strong', null, x.title), ...(place && place !== x.title ? [el('small', null, place)] : []));
      b.append(text);
      b.insertAdjacentHTML('beforeend', glyph('chevron', { cls: 'icon sg-chev', size: 18 }));
      b.onclick = () => o.open(x.cat, x);
      return b;
    }));
  };

  root.append(search, results, main);
  body.append(root);
  return { root };
}

/** يُبرز خيارًا وصل إليه المستخدم من البحث: ينزل إليه ويومض مرة. */
export function pointTo(host, title, run) {
  const target = [...host.querySelectorAll('.setting, .ls-toggle, .ls-tool, .ls-group-head')].find((n) => n.querySelector('strong, span')?.textContent === title);
  if (!target) return false;
  target.scrollIntoView({ block: 'center', behavior: 'instant' });
  run(target);
  return true;
}

/**
 * «كيف يراك أصدقاؤك»: بطاقتك عندهم الآن، بما تسمح به خياراتك. تتغير مع كل مفتاح تحتها.
 * @param {{ el, avatar: Node, name: string, privacy: object, mine: { now?: object, shareLibrary?: string, shareFavorites?: string, showRecentViews?: string, shareReadLater?: string } }} o `mine`: ما في حسابه فعلًا
 */
export function friendMirror({ el, avatar, name, privacy, mine }) {
  const all = privacy.privateAll === true;
  const on = (key) => !all && privacy[key] !== false;
  const card = el('section', 'sg-mirror');
  card.setAttribute('aria-label', 'كيف يراك أصدقاؤك الآن');
  const scene = el('span', 'sg-mirror-scene');
  const now = on('shareCurrent') ? mine?.now : null;
  if (now?.pic) scene.append(image(now.pic));
  const text = el('span', 'sg-text');
  const who = el('strong', null, name);
  who.dir = 'auto';
  text.append(who, el('small', null, now ? `${now.verb} «${now.title}» الآن` : all ? 'لا يظهر شيء من نشاطك' : 'متصل'));
  const line = el('div', 'sg-mirror-me');
  line.append(avatar, text);
  const shelf = el('div', 'sg-mirror-shelf');
  const parts = [['shareLibrary', 'المكتبة'], ['shareFavorites', 'المفضلة'], ['showRecentViews', 'آخر المشاهدات'], ['shareReadLater', 'لاحقًا']];
  for (const [key, label] of parts) {
    const f = el('figure', on(key) ? null : 'is-hidden');
    const pic$ = el('span');
    if (on(key) && mine?.[key]) pic$.append(image(mine[key]));
    f.append(pic$, el('figcaption', null, label));
    shelf.append(f);
  }
  // بلا عمل الآن لا مشهد فارغ: اسمك وحالك وقوائمك
  card.classList.toggle('is-quiet', !scene.childElementCount);
  card.append(...(scene.childElementCount ? [scene] : []), line, shelf);
  return card;
}
