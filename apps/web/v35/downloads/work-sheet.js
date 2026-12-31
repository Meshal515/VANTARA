// قسم من downloads.js: ما على الجهاز من عمل واحد. تشغيله وقراءته من هنا مباشرة، وحذف ما تريد منه.
// هي ⋮ والضغط المطوّل والزر الأيمن على بطاقته، و«تحميل» في صفحته حين تُفتح من الجهاز. واحدة في الأقسام الثلاثة.
import { STATES, countText, localWork } from '../../lib/downloads/model.js';
import { formatBytes } from '../../lib/downloads/units.js';
import { glyph } from '../icons.js';
import { inOrder, isFailed, mixedCount, nextOf, sizeOf, startWord, stateWord, unitText } from './words.js';

export function createDownloadsWorkSheet($ctx) {
  const { closeSheet, confirmDelete, consumed, deps, el, line, ltr, openSheet, openWork, ready, select, sheetButton, sheetHead, startItem, trail } = $ctx;
  // live: ctx
  const position = (item) => deps.resumeAt?.(item) ?? 0;

  async function manage(ref) {
    await ready();
    const read = () => localWork($ctx.ctx.manager.list(), ref);
    if (!read().ready.length) return deps.toast('لا شيء من هذا العمل على الجهاز');
    openSheet((body) => {
      body.classList.add('dl-sheet');
      const data = read(), items = inOrder(data.ready), first = items[0], next = nextOf(items, consumed, position), seen = items.filter(consumed), { work } = data;
      const from = { ...first, work: { ...first.work, ...work } };
      const { head } = sheetHead(from, countText(data.kind, items.length), data.bytes > 0 ? ltr(el, formatBytes(data.bytes)) : null);
      const act = (cls, label, run) => { const b = el('button', `btn ${cls}`, label); b.type = 'button'; b.onclick = () => { closeSheet(); void run(); }; return b; };
      const acts = el('div', 'sheet-actions');
      const inPage = ['anime', 'cinema', 'detail'].includes(deps.currentPage?.());
      acts.append(act('btn-primary', startWord(next.item, next), () => startItem(next.item)));
      if (!inPage) acts.append(act('btn-secondary', 'افتح صفحته', () => openWork(ref)));
      body.append(head, acts);

      const list = el('div', 'dl-units');
      for (const item of items) {
        const row = el('div', 'dl-unit-row'), go = el('button', 'sheet-item'), del = el('button', 'icon-btn'), done = consumed(item), size = formatBytes(sizeOf(item));
        go.type = 'button';
        go.innerHTML = glyph(done ? 'check' : item.kind === 'manga' ? 'book' : 'play');
        go.append(el('span', null, item.kind === 'movie' ? 'الفيلم' : unitText(item)));
        if (done) { go.classList.add('is-done'); go.append(el('span', 'dl-seen', item.kind === 'manga' ? 'قرأته' : 'شاهدته')); }
        if (size && sizeOf(item)) go.append(trail(ltr(el, size)));
        go.onclick = () => { closeSheet(); void startItem(item); };
        del.type = 'button';
        del.innerHTML = glyph('trash', { size: 20 });
        del.setAttribute('aria-label', `احذف ${unitText(item)} من الجهاز`);
        del.onclick = () => { closeSheet(); confirmDelete([item], { title: `حذف ${unitText(item)}` }); };
        row.append(go, del);
        list.append(row);
      }
      body.append(list);
      const waiting = $ctx.ctx.manager.list().filter((i) => i.state !== STATES.ready && $ctx.sameRef(i.work.ref) === $ctx.sameRef(ref));
      if (waiting.length) body.append(line('dl-hint', `${mixedCount(waiting)} في الطابور`, waiting.length === 1 || waiting.every(isFailed) ? stateWord(waiting[0].state) : null));
      if (seen.length && seen.length < items.length) body.append(sheetButton('check', `احذف ${data.kind === 'manga' ? 'ما قرأته' : 'ما شاهدته'} (${countText(data.kind, seen.length)})`, () => { closeSheet(); confirmDelete(seen, { title: `حذف ${data.kind === 'manga' ? 'ما قرأته' : 'ما شاهدته'} من ${work.title}` }); }, true));
      if (deps.currentPage?.() === 'downloads') body.append(sheetButton('layers', 'حدّد أكثر من عمل', () => { closeSheet(); select('device', [ref]); }));
      if (items.length > 1) body.append(sheetButton('trash', 'احذف العمل كله من الجهاز', () => { closeSheet(); confirmDelete(items, { title: `حذف ${work.title} من الجهاز`, all: true, ref }); }, true));
      const art = el('p', 'dl-hint');
      art.hidden = true;
      body.append(art);
      // صور لم تصل مع التحميل: تُقال، فلا يُظن العمل ناقصًا وهو بلا إنترنت
      const names = { cover: 'الغلاف', banner: 'البنر', logo: 'الشعار' };
      void Promise.all(Object.keys(names).filter((k) => work[k]).map(async (k) => [k, await $ctx.ctx.store.getArt(`${ref}|${k}`).catch(() => null)])).then((all) => {
        const missing = all.filter(([, v]) => !v?.data).map(([k]) => names[k]);
        if (!missing.length || !body.isConnected) return;
        art.textContent = `المحتوى محفوظ كاملًا. لم تُحفظ بعد صورة ${missing.join(' و')}.`;
        art.hidden = false;
      });
    }, { tone: read().section });
  }

  /** ما يُكمله من عمل على الجهاز. */
  const nextIn = (ref) => nextOf(localWork($ctx.ctx.manager.list(), ref).ready, consumed, position);

  return { manage, nextIn };
}
