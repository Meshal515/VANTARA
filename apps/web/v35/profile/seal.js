/**
 * القفل والعين على أقسام ملفك (المالك، 30 ديسمبر 2026): قفل = لا يرى هذا سواك، وعين = يراه أصدقاؤك. لصاحب الملف وحده،
 * ومن إعدادات الخصوصية نفسها (مجموعة «ما يراه أصدقاؤك»). الضغط يشرح في مكانه ويغيّر مباشرة، والرمز يتحوّل بحركة.
 */
import { glyph } from '../icons.js';
import { DUR, EASE, run, weave } from '../motion-system.js';

/** كل قسم: إعداده، وما فوقه من إعداد يقفله معه (والخادم يفرضها: privacy-policy.ts). */
export const SEALS = Object.freeze({
  recent: { key: 'showRecentViews', name: 'آخر مشاهداتك' },
  list: { key: 'shareLibrary', name: 'مكتبتك', echoes: true },
  favorite: { key: 'shareFavorites', over: ['shareCollections'], name: 'المفضلة', echoes: true },
  later: { key: 'shareReadLater', over: ['shareCollections'], name: 'لاحقًا' },
  done: { key: 'shareCompletions', over: ['shareActivity'], name: 'ما أكملته', also: '، ومعه تنبيه «أنهى الفصل»' },
  top: { key: 'shareTop', name: 'أفضل 5' },
  now: { key: 'shareCurrent', name: 'ما تتابعه الآن' },
  numbers: { key: 'shareInsights', over: ['shareInsightTime', 'shareInsightProgress'], name: 'أرقامك', shut: true },
});

/**
 * حال قسم من إعدادات الخصوصية: مفتوح أو مقفل، وما يُقال عنه بصدق، وما يغيّره.
 * `sealed`: الخادم يمنع أيضًا خبر «أضاف إلى مكتبته» عن قسم مقفل. خادم لم يُحدَّث لا يمنعه، فيُقال ذلك.
 */
export function sealState(id, settings = {}, { local = false, sealed = true } = {}) {
  const { key, over = [], also = '', echoes = false, shut = false } = SEALS[id];
  if (local) return { open: false, line: 'على هذا الجهاز وحده', act: null };
  if (settings.privateAll === true) return { open: false, line: 'الخصوصية الشاملة مفعّلة، فلا يرى هذا سواك', act: 'settings', label: 'إعدادات الخصوصية' };
  if (over.some((k) => settings[k] === false)) return { open: false, line: 'مقفل من إعداد أوسع في الخصوصية، فلا يرى هذا سواك', act: 'settings', label: 'إعدادات الخصوصية' };
  const open = shut ? settings[key] === true : settings[key] !== false;
  if (open) return { open, line: `يراه أصدقاؤك${also}`, act: { [key]: false }, label: 'اجعله لك وحدك' };
  return { open, line: echoes && !sealed ? 'مخفي في صفحتك. قد يظهر لأصدقائك أنك أضفت عملًا، حتى يُحدَّث الخادم' : 'لا يرى هذا سواك', act: { [key]: true }, label: 'أظهره لأصدقائك' };
}

/**
 * @param {{ el: Function, host: HTMLElement, read: () => { settings: object, local: boolean, sealed: boolean }, write: (fields: object, id: string) => Promise<boolean>|boolean, openSettings: () => void }} o
 */
export function createSeals({ el, host, read, write, openSettings }) {
  const marks = new Map(); // القسم ← زره
  let note = null;
  const stateOf = (id) => { const { settings, local, sealed } = read(); return sealState(id, settings, { local, sealed }); };

  function paint(id) {
    const b = marks.get(id), s = stateOf(id);
    b.dataset.state = s.open ? 'open' : 'shut';
    b.setAttribute('aria-label', `${SEALS[id].name}: ${s.line}`);
  }
  function mark(id) {
    const b = el('button', 'pf-seal');
    b.type = 'button';
    b.innerHTML = `<span class="pf-seal-mark" aria-hidden="true">${glyph('lock', { size: 19 })}${glyph('eye', { size: 20 })}</span>`;
    b.setAttribute('aria-expanded', 'false');
    b.onclick = (e) => { e.stopPropagation(); if (note?.id === id) close(); else open(id); };
    marks.set(id, b);
    paint(id);
    return b;
  }

  function fill() {
    const s = stateOf(note.id);
    note.says = JSON.stringify(s);
    const rows = [el('p', 'pf-seal-line', s.line)];
    if (s.act) {
      const act = el('button', 'pf-seal-act', s.label);
      act.type = 'button';
      act.onclick = async () => {
        if (s.act === 'settings') { close(); return void openSettings(); }
        const id = note?.id;
        act.disabled = true;
        const done = await write(s.act, id);
        act.disabled = false;
        if (done) refresh();
      };
      rows.push(act);
    }
    note.body.replaceChildren(...rows);
  }
  /** تحت الرمز نفسه، داخل حدود الصفحة. */
  function place(b) {
    const r = b.getBoundingClientRect(), h = host.getBoundingClientRect(), w = note.node.offsetWidth, x = r.left + r.width / 2;
    const left = Math.min(Math.max(x - w / 2, h.left + 12), h.right - 12 - w);
    note.node.style.insetInlineStart = 'auto';
    note.node.style.left = `${left - h.left}px`;
    note.node.style.top = `${r.bottom - h.top + 2}px`;
    note.node.style.transformOrigin = `${x - left}px 0`;
    note.node.style.setProperty('--tip', `${x - left}px`);
  }
  function open(id) {
    close();
    const node = el('div', 'pf-seal-note'), body = el('div', 'pf-seal-body');
    node.setAttribute('role', 'status');
    node.append(body);
    note = { id, node, body };
    fill();
    host.append(node);
    place(marks.get(id));
    marks.get(id).setAttribute('aria-expanded', 'true');
    run(node, [{ opacity: 0, transform: 'scale(0.94)' }, { opacity: 1, transform: 'none' }], { duration: DUR.small, easing: EASE.enter });
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape, true);
  }
  function close() {
    if (!note) return false;
    const { node, id } = note;
    note = null;
    marks.get(id)?.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', escape, true);
    run(node, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.97)' }], { duration: DUR.tap, easing: EASE.exit, onDone: () => node.remove() });
    return true;
  }
  const outside = (e) => { if (note && !note.node.contains(e.target) && !marks.get(note.id)?.contains(e.target)) close(); };
  const escape = (e) => { if (e.key === 'Escape' && close()) e.stopPropagation(); };
  /** تغيّرت الخصوصية (من هنا، أو من الإعدادات، أو من جهاز آخر). */
  function refresh() {
    for (const id of marks.keys()) paint(id);
    if (note && note.says !== JSON.stringify(stateOf(note.id))) weave(note.body, fill);
  }
  return { mark, refresh, close, forget: () => { close(); marks.clear(); } };
}
