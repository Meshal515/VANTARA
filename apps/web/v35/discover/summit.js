/**
 * القمة: منصة واحدة وقائمة أسماء. المنصة نافذة لا تُستبدل: حين تختار اسمًا تنقلب إليه من جهته (أعلى أو أسفل)، والكتاب
 * يُفتح إلى مشهد والمشهد ينطوي إلى كتاب. وتبديل العالم يُبقيها في مكانها وتتحوّل هي نفسها.
 */
import { createJoint, knownRatio, ratioOf } from '../shared-element.js';

const BOOK = { r: 9, ry: 12, p: 900, shadow: 1, gloss: 1 };
const FULL = { r: 0, bleed: 30 };

export function createSummit({ el, parts, open, onMore }) {
  const node = parts.section('dw-summit', 'الأعلى تقييمًا', { more: () => onMore() });
  const wrap = el('div', 'dw-summit-in');
  const stage = parts.btn('dw-stage', null, () => open(items[at], win.node));
  stage.dataset.join = 'stage';
  const art = el('span', 'dw-stage-art');
  const glow = parts.glow();
  const box = el('span', 'dw-win');
  art.append(glow.node, box);
  const win = createJoint(box, { className: 'dw-jt' });
  const info = el('span', 'dw-stage-info');
  stage.append(art, el('i', 'dw-veil'), info);
  const list = el('div', 'dw-ranks');
  wrap.append(stage, list);
  node.append(wrap);
  let items = [], at = -1, token = 0;

  const specOf = (x, a, src) => ({
    id: x.ref, image: { src, a, x: 0.5, y: src === x.cover && x.kind !== 'manga' ? 0.2 : 0.5 },
    place: (n) => { n.className = `jt dw-jt ${x.kind === 'manga' ? 'is-stagebook' : 'is-full'}`; }, rest: x.kind === 'manga' ? BOOK : FULL,
  });
  function show(i, dir = 1) {
    if (i === at && items[i]?.ref === win.spec?.id) return;
    const was = items[at];
    at = i;
    const x = items[i], mine = ++token;
    stage.dataset.kind = x.kind;
    stage.setAttribute('aria-label', x.title);
    [...list.children].forEach((b, n) => { b.classList.toggle('on', n === i); b.setAttribute('aria-pressed', String(n === i)); });
    const text = el('span', 'dw-stage-text');
    text.append(el('span', 'dw-big', Number(x.score).toFixed(1)), parts.facts({ ...x, score: null }, { genres: 2 }));
    parts.stackTurn(info, text, { dir, axis: 'y', far: 60 });
    const src = x.kind === 'manga' ? x.cover : x.wide ?? x.cover;
    const run = (a) => {
      if (mine !== token || !a) return;
      const book = x.kind === 'manga', spec = specOf(x, a, src);
      const flip = Boolean(book && was?.kind === 'manga' && win.spec);
      glow.settle(true);
      if (!win.spec) { win.show(spec); glow.set(x.small ?? x.cover); return; }
      win.go(spec, { ...(flip ? { flip: true, turn: dir, lift: 120 } : { tip: -dir * 30, dip: book ? 0 : 0.16, lift: 70 }), link: () => glow.turn(x.small ?? x.cover), onEnd: (on) => glow.settle(on) });
    };
    const a = knownRatio(src);
    if (a) run(a); else void ratioOf(src).then((r) => (r ? run(r) : ratioOf(x.small ?? x.cover).then(() => {})));
  }
  function set(next) {
    const now = items[at];
    items = next;
    list.replaceChildren(...items.map((x, i) => {
      const b = parts.btn('dw-rank', null, () => { const n = items.indexOf(x); if (n === at) open(x, win.node); else show(n, n > at ? 1 : -1); });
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
  return { node, set, items: () => items, source: () => ({ x: items[at], win }), destroy: () => win.destroy() };
}
