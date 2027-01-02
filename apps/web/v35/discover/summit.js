/**
 * القمة: منصة واحدة وقائمة أسماء. حين تختار اسمًا يظهر عمله فوق السابق في مكانه، والسابق تحته حتى يكتمل: لا فراغ بينهما.
 */
import { shownCover } from './parts.js';
import { ratioOf } from '../shared-element.js';
import { DUR, EASE, reduced, run } from '../motion-system.js';

export function createSummit({ el, parts, open, onMore }) {
  const node = parts.section('dw-summit', 'الأعلى تقييمًا', { more: () => onMore() });
  const wrap = el('div', 'dw-summit-in');
  const stage = parts.btn('dw-stage', null, () => open(items[at], null));
  stage.dataset.join = 'stage';
  const art = el('span', 'dw-stage-art');
  const info = el('span', 'dw-stage-info');
  stage.append(art, el('i', 'dw-veil'), info);
  const list = el('div', 'dw-ranks');
  wrap.append(stage, list);
  node.append(wrap);
  let items = [], at = -1, token = 0, shownRef = null;

  /** صورة العمل بطبقة واحدة: مشهد يملأ، أو كتاب أمام ضوئه. */
  function shot(x) {
    const manga = x.kind === 'manga', src = manga ? x.cover : x.wide ?? x.cover;
    const layer = el('span', 'dw-shot'), pic = Object.assign(el('img', manga ? 'dw-stagebook' : 'dw-full'), { alt: '', decoding: 'async', referrerPolicy: 'no-referrer', src: shownCover(src) });
    if (src === x.cover && !manga) pic.style.objectPosition = '50% 20%';
    if (manga) layer.append(parts.light(x.small ?? x.cover));
    pic.onerror = () => { const small = x.official ?? x.small ?? x.cover; if (pic.src !== small && small) pic.src = small; };
    layer.append(pic);
    return { layer, ready: pic.decode?.().catch(() => {}) ?? Promise.resolve() };
  }
  function show(i, dir = 1) {
    const x = items[i];
    if (!x || (i === at && x.ref === shownRef)) return;
    at = i;
    const mine = ++token;
    stage.dataset.kind = x.kind;
    stage.setAttribute('aria-label', x.title);
    [...list.children].forEach((b, n) => { b.classList.toggle('on', n === i); b.setAttribute('aria-pressed', String(n === i)); });
    const text = el('span', 'dw-stage-text');
    text.append(el('span', 'dw-big', Number(x.score).toFixed(1)), parts.facts({ ...x, score: null }, { genres: 2 }));
    if (x.ref === shownRef) return;
    shownRef = x.ref;
    parts.stackTurn(info, text, { dir });
    const { layer, ready } = shot(x);
    void ready.then(() => {
      if (mine !== token) return;
      const old = [...art.children];
      art.append(layer);
      const done = () => { for (const n of old) n.remove(); };
      if (!old.length || reduced() || !art.isConnected) done();
      else run(layer, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.big, easing: EASE.move, fill: 'none', onDone: done });
    });
  }
  function set(next) {
    const now = items[at];
    items = next;
    list.replaceChildren(...items.map((x, i) => {
      const b = parts.btn('dw-rank', null, () => { const n = items.indexOf(x); if (n === at) open(x, null); else show(n, n > at ? 1 : -1); });
      b.dataset.join = `rank:${x.ref}`;
      const t = parts.text('span', 'dw-rank-t', x.title);
      b.append(el('span', 'dw-rank-n', String(i + 1)), el('span', 'dw-rank-s', Number(x.score).toFixed(1)), t);
      b.onmouseenter = () => { if (globalThis.matchMedia?.('(hover: hover) and (pointer: fine)').matches) { const n = items.indexOf(x); if (n !== at) show(n, n > at ? 1 : -1); } };
      void ratioOf(x.kind === 'manga' ? x.cover : x.wide ?? x.cover);
      return b;
    }));
    const stay = now ? items.findIndex((x) => x.ref === now.ref) : -1;
    at = -1;
    show(Math.max(0, stay));
  }
  return { node, set, items: () => items, destroy() { token += 1; } };
}
