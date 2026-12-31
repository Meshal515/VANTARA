/**
 * إعدادات الإضافة التي كتبها صاحبها (ConfigurableSource في Mihon، وConfigurableAnimeSource في Aniyomi) بلغة إعداداتنا: أسطر بقيمها.
 * الجسر يقرأ شاشتها ويكتب فيها (plugins/SourcePreferences.kt). نصوصها منها كما هي.
 */
import { createRows } from './rows.js';

const plugin = (kind) => globalThis.Capacitor?.Plugins?.[kind === 'mihon' ? 'ExtensionEngine' : 'AnimeEngine'];
/** @returns {Promise<object[]>} فارغة: لا إعدادات لها، أو لا يعرفها هذا الجهاز */
export async function readSourceSettings(kind, sourceId) {
  const items = (await plugin(kind)?.sourcePreferences?.({ sourceId }))?.items;
  return Array.isArray(items) ? items : [];
}
const write = async (kind, sourceId, key, value) => (await plugin(kind).setSourcePreference({ sourceId, key, value })).items;
const nameOf = (item, id) => item.options.find((o) => o.id === id)?.name ?? '';

export function renderSourceSettings(host, { el, glyph, toast, name, kind, sourceId, items }) {
  const box = el('div', 'st-sheet st-source');
  host.append(box);
  let list = items;
  const save = async (item, value) => {
    try { list = await write(kind, sourceId, item.key, value); } catch { toast('لم تقبل الإضافة هذه القيمة.'); }
    front();
  };
  function front() {
    const rows = el('div');
    const kit = createRows({ el, glyph, body: rows });
    const groups = new Map();
    for (const item of list) { const g = item.group ?? ''; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(line(kit, item)); }
    for (const [title, nodes] of groups) kit.group(title || null, nodes);
    const head = el('h2', null, name);
    head.dir = 'auto';
    box.replaceChildren(head, rows);
  }
  function line(kit, item) {
    let node;
    if (item.type === 'toggle') node = kit.toggle(item.title, item.value === true, (v) => void save(item, v), { note: item.note || null });
    else if (item.type === 'note') { node = el('p', 'st-note', [item.title, item.note].filter(Boolean).join('\n')); } else {
      const value = item.type === 'choice' ? nameOf(item, item.value) : item.type === 'many' ? `${item.value.length} من ${item.options.length}` : item.secret ? (item.filled ? 'مكتوب' : 'بلا') : item.value || 'بلا';
      node = kit.row(item.title, { value, run: () => open(kit, item) });
    }
    if (item.enabled === false) { node.setAttribute('aria-disabled', 'true'); node.inert = true; }
    return node;
  }
  /** ضبط واحد مفتوح مكان القائمة، والرجوع إليها. */
  function open(kit, item) {
    const head = el('div', 'tn-title'), back = el('button', 'tn-back'), title = el('h2', null, item.title);
    back.type = 'button';
    back.setAttribute('aria-label', 'رجوع');
    back.innerHTML = glyph('back', { size: 22 });
    back.onclick = front;
    title.dir = 'auto';
    head.append(back, title);
    const parts = [head];
    if (item.note) parts.push(el('p', 'st-note', item.note));
    if (item.type === 'choice') parts.push(kit.optionList({ title: item.title, options: item.options, value: item.value, pick: (id) => (id === item.value ? front() : void save(item, id)) }));
    else if (item.type === 'many') {
      const on = new Set(item.value);
      parts.push(...item.options.map((o) => kit.toggle(o.name, on.has(o.id), (v) => { on[v ? 'add' : 'delete'](o.id); })), done(() => save(item, [...on])));
    } else {
      const field = Object.assign(el('input', 'st-field'), { type: item.secret ? 'password' : 'text', value: item.value ?? '', dir: 'auto', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, placeholder: item.secret && item.filled ? 'مكتوب. اكتب غيره لتبدله' : '' });
      field.setAttribute('aria-label', item.title);
      parts.push(field, done(() => save(item, field.value)));
    }
    box.replaceChildren(...parts);
    box.querySelector('input.st-field')?.focus?.({ preventScroll: true });
  }
  function done(run) { const b = el('button', 'btn btn-primary btn-block', 'احفظ'); b.type = 'button'; b.onclick = () => void run(); return b; }
  front();
}
