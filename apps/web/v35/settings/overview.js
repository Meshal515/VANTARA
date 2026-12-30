/**
 * الإعدادات الرئيسية: بحث يصل إلى أي خيار في أي فئة، ثم بابا الشكل («المظهر» و«رئيسيتي») بأعمالك، ثم الفئات بحالتها الآن لا
 * بوصفها. على الكمبيوتر هذه القائمة عمود ثابت، والمحتوى بجانبها.
 */
// صور هذه الشاشة أعمال المستخدم نفسه (o.art). رسوم المعاينة مكانها «المظهر» وحده.
const image = (src) => Object.assign(new Image(), { src, alt: '', decoding: 'async' });
const OTHER = { manga: 'anime', anime: 'cinema', cinema: 'manga' };

/** بطاقة باب: مشهد عريض وغلاف يطل من زاويته وفعل مقتطع في حافته (لغة «آخر المشاهدات» في مكتبتي). */
function door({ el, glyph, id, title, line, section, icon, run, current, art }) {
  const b = el('button', `sg-door${current ? ' is-current' : ''}`);
  b.type = 'button';
  b.dataset.cat = id;
  if (current) b.setAttribute('aria-current', 'page');
  const scene = el('span', `sg-door-scene is-${section}`);
  const pic = art?.(section, 'wide');
  if (pic) scene.append(image(pic)); else scene.classList.add('is-bare');
  const small = art?.(OTHER[section], 'cover');
  const cover = el('span', 'sg-door-cover');
  if (small) cover.append(image(small));
  const cut = el('span', 'sg-door-cut');
  cut.innerHTML = glyph(icon, { size: 22, solid: true });
  const text = el('span', 'sg-door-text');
  text.append(el('strong', null, title), el('small', null, line));
  b.append(scene, ...(small ? [cover] : []), cut, text);
  b.onclick = run;
  return b;
}

/**
 * @param {HTMLElement} body
 * @param {{ el, glyph, me: {node: Node, name: string, line: string, open: Function}, categories: object[], current: string|null, wide: boolean,
 *   section: string, lines: Record<string, string>, warn: Set<string>, open: (id: string) => void, owner: Function|null, version: string, index: () => Array<{cat: string, title: string, text: string}> }} o
 */
export function renderSettingsHome(body, o) {
  const { el, glyph } = o;
  const root = el('div', `sg${o.wide ? ' sg--wide' : ''}`);
  const search = el('label', 'sg-search');
  search.innerHTML = glyph('search', { size: 20 });
  const input = el('input');
  input.type = 'search';
  input.placeholder = 'ابحث في كل الإعدادات';
  input.setAttribute('aria-label', 'ابحث في كل الإعدادات');
  input.enterKeyHint = 'search';
  search.append(input);

  const results = el('div', 'sg-results');
  results.hidden = true;
  results.setAttribute('role', 'region');
  results.setAttribute('aria-live', 'polite');
  const main = el('div', 'sg-main');
  const byId = new Map(o.categories.map((c) => [c.id, c]));

  const me = el('button', 'sg-me');
  me.type = 'button';
  const who = el('span', 'sg-text');
  const name = el('strong', null, o.me.name);
  name.dir = 'auto';
  const handle = el('small', null, o.me.line);
  handle.dir = 'auto';
  who.append(name, handle);
  me.append(o.me.node, who);
  me.insertAdjacentHTML('beforeend', glyph('chevron', { cls: 'icon sg-chev', size: 18 }));
  me.onclick = o.me.open;

  const doors = el('div', 'sg-doors');
  doors.append(...[['appearance', 'palette', o.section], ['myHome', 'home', OTHER[o.section]]].filter(([id]) => byId.has(id)).map(([id, icon, section]) => door({ el, glyph, id, icon, section, art: o.art, title: byId.get(id).title, line: o.lines[id] ?? byId.get(id).sub, current: o.current === id, run: () => o.open(id) })));

  const row = (c) => {
    const b = el('button', `sg-row${o.current === c.id ? ' is-current' : ''}`);
    b.type = 'button';
    b.dataset.cat = c.id;
    if (o.current === c.id) b.setAttribute('aria-current', 'page');
    b.innerHTML = glyph(c.icon, { size: 24, solid: true });
    const text = el('span', 'sg-text');
    text.append(el('strong', null, c.title), el('small', o.warn?.has(c.id) ? 'is-warn' : null, o.lines[c.id] ?? c.sub));
    b.append(text);
    b.insertAdjacentHTML('beforeend', glyph('chevron', { cls: 'icon sg-chev', size: 18 }));
    b.onclick = () => o.open(c.id);
    return b;
  };
  const rest = o.categories.filter((c) => !['appearance', 'myHome'].includes(c.id));
  const groups = [...new Set(rest.map((c) => c.band))].map((band) => {
    const g = el('section', 'sg-group');
    g.append(el('h2', null, band || 'فانتارا'), ...rest.filter((c) => c.band === band).map(row));
    return g;
  });
  if (o.owner) {
    const b = row({ id: 'owner', icon: 'shield', title: 'لوحة المالك', sub: 'الحسابات والأجهزة ومفاتيح الاستعادة' });
    b.onclick = o.owner;
    (groups.find((g) => g.querySelector('[data-cat="accounts"]')) ?? groups.at(-1))?.append(b);
  }
  main.append(...(o.wide ? [me, ...groups] : [doors, me, ...groups]));
  // الكمبيوتر: البابان صفّان في أول القائمة أيضًا، فهي كل الإعدادات في عمود واحد
  if (o.wide) groups[0].querySelector('h2').after(...['appearance', 'myHome'].filter((id) => byId.has(id)).map((id) => row(byId.get(id))));
  main.append(el('p', 'sg-version', o.version));

  let index = null;
  const fold = (s) => String(s ?? '').toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
  input.oninput = () => {
    const needle = fold(input.value.trim());
    main.hidden = Boolean(needle);
    results.hidden = !needle;
    // القائمة قصرت: الحقل يبقى أمام العين لا خلف الترويسة
    search.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
    if (!needle) return;
    index ??= [...o.categories.map((c) => ({ cat: c.id, title: c.title, text: c.sub })), ...o.index()];
    const words = needle.split(/\s+/);
    const seen = new Set();
    const hits = index.filter((x) => { const hay = fold(`${x.title} ${x.text} ${byId.get(x.cat)?.title ?? ''}`); const key = `${x.cat}|${x.title}`; return words.every((w) => hay.includes(w)) && !seen.has(key) && seen.add(key); })
      .sort((a, b) => Number(!fold(a.title).includes(needle)) - Number(!fold(b.title).includes(needle))).slice(0, 24);
    if (!hits.length) return void results.replaceChildren(el('p', 'sg-none', 'لا شيء بهذا الاسم في الإعدادات.'));
    results.replaceChildren(...hits.map((x) => {
      const c = byId.get(x.cat);
      const b = el('button', 'sg-row');
      b.type = 'button';
      b.innerHTML = glyph(c.icon, { size: 24, solid: true });
      const text = el('span', 'sg-text');
      text.append(el('strong', null, x.title), el('small', null, x.title === c.title ? c.sub : `في ${c.title}`));
      b.append(text);
      b.insertAdjacentHTML('beforeend', glyph('chevron', { cls: 'icon sg-chev', size: 18 }));
      b.onclick = () => o.open(x.cat, x.title);
      return b;
    }));
  };

  root.append(search, results, main);
  body.append(root);
  return { root, doors };
}

/** الكمبيوتر قبل اختيار فئة: البابان بحجمهما، وما يُبدَّل كثيرًا تحتهما. */
export function renderSettingsWelcome(body, { el, glyph, doors, quick, now = [], open }) {
  const box = el('div', 'sg-welcome');
  box.append(doors);
  if (now.length) {
    const g = el('section', 'sg-now');
    g.append(el('h2', null, 'حالتك الآن'), ...now.map((x) => {
      const b = el('button', 'sg-row');
      b.type = 'button';
      b.innerHTML = glyph(x.icon, { size: 24, solid: true });
      const text = el('span', 'sg-text');
      text.append(el('strong', null, x.line), el('small', x.warn ? 'is-warn' : null, x.title));
      b.append(text);
      b.onclick = () => open(x.id);
      return b;
    }));
    box.append(g);
  }
  if (quick.length) { const g = el('section', 'sg-quick'); g.append(el('h2', null, 'بلمسة واحدة'), ...quick); box.append(g); }
  body.append(box);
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
  card.append(el('h2', null, 'كيف يراك أصدقاؤك'), scene, line, shelf);
  return card;
}
