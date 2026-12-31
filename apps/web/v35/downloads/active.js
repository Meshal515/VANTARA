// قسم من downloads.js: بطاقة «جاري التحميل». مكوّن واحد للأنمي والمانجا والسينما ولكل حالاتها: غلاف العمل كاملًا بطوله، وبجانبه
// اسمه وحلقاته ونسبته وشريطه وجملة واحدة عن حاله، وزر واحد في مكانه.
// الأداء: العقدة تبقى من أول الدفعة إلى آخرها، والتقدّم يكتب نصها وشريطها وحدهما (transform: scaleX) ولا يطلب صورة.
import { STATES } from '../../lib/downloads/model.js';
import { artUrl } from '../../lib/downloads/art.js';
import { formatBytes, formatEta } from '../../lib/downloads/units.js';
import { glyph } from '../icons.js';
import { asButton, moreButton } from '../watch-menu.js';
import { countLabel } from '../plural.js';
import { failure, isFailed, stateWord, tell, unitsText } from './words.js';

export function createDownloadsActive($ctx) {
  const { el, ltr, pressable, storage, deps } = $ctx;
  // live: ctx, openItem, openGroup

  /**
   * غلاف العمل: المحفوظ على الجهاز، ثم الشبكة. مكانه محجوز بلونه، ولا يُعرض إلا مفكوكًا. ما كان في الذاكرة يُعرض مع مكانه بلا ظهور:
   * تكرار الظهور كل مرة تُفتح ورقة وميض.
   */
  function cover(cls, { work }) {
    const box = el('span', cls);
    if (work.color) box.style.setProperty('--work-color', work.color);
    void (async () => {
      const from = performance.now();
      for (const src of [await artUrl($ctx.ctx.store, work.ref, 'cover').catch(() => null), navigator.onLine !== false ? work.cover : null]) {
        if (!src) continue;
        const img = el('img');
        img.alt = '';
        img.decoding = 'async';
        img.src = src;
        try { await img.decode(); } catch { continue; }
        if (performance.now() - from < 80) img.className = 'is-loaded'; else requestAnimationFrame(() => requestAnimationFrame(() => img.classList.add('is-loaded')));
        return void box.append(img);
      }
      box.append(initial(work.title));
    })();
    return box;
  }

  /** لا غلاف وصل ولا محفوظ: أول حرف من الاسم، كبطاقات «آخر المشاهدات»، لا مستطيل فارغ. */
  const initial = (title) => el('b', 'dl-initial', [...String(title ?? '').trim()][0]?.toUpperCase() ?? '؟');

  /** أجزاء بينها نقطة. النقطة من الجزء الذي بعدها وتُقص إن بدأ سطرًا: لا نقطة يتيمة أول السطر ولا آخره. */
  function line(cls, ...parts) {
    const p = el('span', cls), row = el('span', 'dl-line');
    for (const n of parts.filter(Boolean)) { const s = el('span', null, typeof n === 'string' ? n : null); if (typeof n !== 'string') s.append(n); row.append(s); }
    p.append(row);
    return p;
  }
  /** آخر سطر في ورقة: حجم أو حال. الرقم معزول داخله، فيبقى الدفع إلى النهاية لا إلى البداية. */
  const trail = (n) => { const s = el('span', 'trail dl-size'); s.append(n); return s; };
  const amount = (item) => {
    if (item.kind === 'manga') return item.pagesTotal ? `${item.pages ?? 0} من ${countLabel(item.pagesTotal, 'page')}` : null;
    if (!(item.bytes > 0 || item.total > 0)) return null;
    const done = el('span');
    done.append(ltr(el, formatBytes(item.bytes ?? 0)));
    if (item.total > 0) done.append(' من ', ltr(el, formatBytes(item.total)));
    return done;
  };
  const write = (node, text) => { if (node.textContent !== text) node.textContent = text; };

  /** ما يحل السبب: من البطاقة نفسها، ومن ورقتها. */
  function repair(items) {
    const { fix } = failure(items[0]), { work } = items[0];
    const run = {
      retry: () => { for (const i of items) $ctx.ctx.manager.retry(i.id); },
      space: () => void storage.open(),
      verify: () => deps.openAddons?.(),
      source: () => deps.openOnline?.({ ref: work.ref, title: work.title, cover: work.cover }),
    };
    return { label: fix.label, key: fix.key, run: run[fix.key] ?? run.retry };
  }

  /** يعمل منها شيء: أوقفها كلها. كلها متوقفة: استأنفها. إيقاف الفصل وحده كان يبدأ الذي بعده فورًا. */
  function toggle(ids) {
    const items = ids.map((id) => $ctx.ctx.manager.get(id)).filter(Boolean), moving = items.filter((i) => i.state !== STATES.paused && !isFailed(i));
    if (moving.length) for (const i of moving) $ctx.ctx.manager.pause(i.id);
    else for (const i of items) $ctx.ctx.manager.resume(i.id);
  }

  function jobCard(first) {
    let now = first;
    const { work, key } = first, open = () => (now.items.length === 1 ? $ctx.openItem(now.items[0].id) : $ctx.openGroup(key));
    const card = asButton(el('article', 'dl-row'), work.title);
    card.dataset.world = first.section;
    const body = el('div', 'dl-body'), name = el('span', 'dl-name'), title = el('b', 'dl-title', work.title), unit = el('span', 'dl-unit'), pct = ltr(el, '', 'dl-pct'), bar = el('span', 'dl-bar'), fill = el('i'), state = el('span', 'dl-state'), ctl = el('button', 'btn btn-secondary dl-ctl'), word = el('span');
    title.dir = 'auto';
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', work.title);
    bar.append(fill);
    ctl.type = 'button';
    ctl.append(el('i', 'dl-ctl-icon'), word);
    ctl.addEventListener('pointerdown', (e) => e.stopPropagation());
    ctl.onclick = (e) => { e.stopPropagation(); if (now.state === 'failed') repair(now.items).run(); else toggle(now.items.map((i) => i.id)); };
    name.append(title);
    body.append(name, unit, pct, bar, state, ctl);
    card.append(cover('dl-cover', first), body, moreButton(el, open, `خيارات ${work.title}`));
    pressable(card, { scope: 'queue', ids: () => now.items.map((i) => i.id), open, menu: open });
    let drawn = '', cuts = 0, act = '';
    return { node: card, patch(next) {
      now = next;
      const t = tell(next), to = `scaleX(${t.ratio.toFixed(3)})`, units = unitsText(next.items), percent = `${t.percent}%`;
      if (card.dataset.state !== next.state) card.dataset.state = next.state;
      if (drawn !== to) { drawn = to; fill.style.transform = to; bar.setAttribute('aria-valuenow', String(t.percent)); }
      if (bar.classList.contains('is-indeterminate') !== t.sweeping) bar.classList.toggle('is-indeterminate', t.sweeping);
      if (cuts !== t.cuts) { cuts = t.cuts; bar.classList.toggle('is-cut', cuts > 0); bar.style.setProperty('--dl-n', String(cuts || 1)); }
      if (unit.textContent !== units) { unit.textContent = units; card.setAttribute('aria-label', `${work.title}، ${units}`); }
      write(pct, percent);
      write(state, t.eta != null ? `بقي ${formatEta(t.eta)}` : t.text);
      const [icon, label] = next.state === 'failed' ? [{ retry: 'refresh', space: 'chart', verify: 'puzzle', source: 'server' }[failure(next.items[0]).fix.key], repair(next.items).label] : next.state === 'paused' ? ['play', 'استأنف'] : ['pause', 'أوقف مؤقتًا'];
      if (act === label) return;
      act = label;
      ctl.firstElementChild.innerHTML = glyph(icon, { size: 18 });
      word.textContent = label;
    } };
  }

  return { amount, cover, initial, jobCard, line, repair, stateWord, toggle, trail };
}
