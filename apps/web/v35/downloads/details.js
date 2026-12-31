// قسم من downloads.js: ورقة تنزيل واحد، وورقة عمل ينتظر منه أكثر من واحد.
// بابها واحد في كل مكان: لمس السطر، و⋮، والضغط المطوّل، والزر الأيمن.
import { STATES } from '../../lib/downloads/model.js';
import { formatBytes } from '../../lib/downloads/units.js';
import { failure, inOrder, isActive, isFailed, ratioOf, sizeOf, startWord, stateWord, technical, unitText, unitsText } from './words.js';

const dateText = (ms) => new Date(ms).toLocaleString('ar', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export function createDownloadsDetails($ctx) {
  const { closeSheet, confirmCancel, confirmCancelMany, confirmDelete, deps, el, ltr, openSheet, sheetButton, startItem, amount, cover, line, repair, toggle, select, trail } = $ctx;
  // live: ctx, board

  /** رأس كل أوراق التحميلات: غلاف العمل واسمه، وسطر تحته. */
  function sheetHead(item, ...facts) {
    const head = el('div', 'dl-head'), text = el('div', 'dl-head-text'), h = el('h3', null, item.work.title);
    h.dir = 'auto';
    const under = el('p');
    under.append(line(null, ...facts));
    text.append(h, under);
    head.dataset.world = item.section;
    head.append(cover('dl-thumb', item), text);
    return { head, under };
  }

  const button = (cls, label, run) => { const b = el('button', `btn ${cls}`, label); b.type = 'button'; b.onclick = run; return b; };
  /** ورقة تتابع ما فيها وهي مفتوحة: كانت النسبة تتجمد فيها على لحظة فتحها. */
  function live(ids, paint) {
    const set = new Set(ids);
    let frame = 0;
    const off = $ctx.ctx.manager.subscribe((e) => {
      if (e.id && !set.has(e.id)) return;
      frame ||= requestAnimationFrame(() => { frame = 0; paint(); });
    });
    return () => { off(); if (frame) cancelAnimationFrame(frame); };
  }

  function facts(host, rows) {
    const dl = el('dl', 'dl-facts');
    for (const [name, value, isLtr] of rows) {
      if (value == null || value === '') continue;
      const dd = el('dd');
      if (isLtr) dd.append(ltr(el, value)); else { const b = el('bdi', null, String(value)); b.dir = 'auto'; dd.append(b); }
      dl.append(el('dt', null, name), dd);
    }
    if (dl.childElementCount) host.append(dl);
    return dl.childElementCount > 0;
  }

  /** ما يعرفه المحرك ولا يحتاجه من يحمّل حلقة: مطوي، وكل قيمه في عمود واحد. */
  function technicalOf(item) {
    const media = item.media ?? {}, torrent = item.transport === 'torrent', yes = (v) => (v === true ? 'نعم' : v === false ? 'لا' : null);
    const box = el('details', 'dl-tech'), head = el('summary', null, 'تفاصيل تقنية');
    box.append(head);
    const any = facts(box, [
      ['الصيغة', media.container ?? (item.kind === 'manga' ? 'صور' : null), Boolean(media.container)],
      ['الترميز', media.codec, true],
      ['الصوت', $ctx.trackList(media.audio, 'لم يُحفظ')],
      ['الترجمات', $ctx.trackList(media.subtitles, 'لم تُحفظ')],
      ['السيرفر', item.source?.server ?? item.source?.routeCode, true],
      ['الاختيار', item.source?.mode === 'manual' ? 'اخترته بنفسك' : 'تلقائي'],
      ['الاتصال', item.transport === 'pages' ? null : item.transport ? String(item.transport).toUpperCase() : null, true],
      ['يستأنف من حيث وقف', yes(item.resumable)],
      ['المشاركون', torrent && item.torrent ? String(item.torrent.peers) : null, true],
      ['القطع', torrent && item.torrent?.piecesTotal ? `${item.torrent.pieces} / ${item.torrent.piecesTotal}` : null, true],
      ['الملف', item.state === STATES.ready ? (item.storage?.verified ? 'فُحص وهو سليم' : 'لم يُفحص') : null],
      ['المكان', item.storage?.location ?? (item.kind === 'manga' ? 'مخزن التطبيق على هذا الجهاز' : null)],
      ['رد المصدر', isFailed(item) || item.state === STATES.reconnecting ? technical(item.error) : null],
    ]);
    return any ? box : null;
  }

  function openItem(id) {
    const found = $ctx.ctx.manager.get(id);
    if (!found) return;
    openSheet((body) => {
      body.classList.add('dl-sheet');
      const { head, under } = sheetHead(found);
      const top = el('div', 'dl-now-line'), bar = el('span', 'dl-bar'), fill = el('i'), lead = el('p', 'dl-lead');
      bar.append(fill);
      top.append(bar, lead);
      const acts = el('div', 'sheet-actions'), more = el('div', 'dl-more');
      body.append(head, top, acts, more);
      let said = '';
      const paint = () => {
        const item = $ctx.ctx.manager.get(id);
        if (!item) return void closeSheet();
        const ratio = ratioOf(item), ready = item.state === STATES.ready;
        under.replaceChildren(line(null, unitText(item), stateWord(item.state)));
        top.hidden = ready;
        bar.hidden = ratio == null;
        fill.style.transform = `scaleX(${ratio ?? 0})`;
        lead.classList.toggle('is-bad', isFailed(item));
        lead.replaceChildren(isFailed(item) ? el('span', null, failure(item).why) : line(null, ratio == null ? null : ltr(el, `${Math.floor(ratio * 100)}%`, 'dl-pct'), amount(item), item.state === STATES.resolving ? item.stage : null));
        lead.hidden = !lead.textContent;
        if (said === item.state) return;
        said = item.state;
        // فعل أبيض واحد: ما ينقل هذا التحميل الآن. الجاري لا يحتاج شيئًا فإيقافه ثانوي
        const fix = isFailed(item) ? repair([item]) : null;
        acts.replaceChildren(...(ready ? [button('btn-primary', startWord(item), () => { closeSheet(); void startItem(item); })]
          : fix ? [button('btn-primary', fix.label, () => { closeSheet(); fix.run(); })]
            : item.state === STATES.paused ? [button('btn-primary', 'استأنف', () => toggle([id]))]
              : [button('btn-secondary', 'أوقف مؤقتًا', () => toggle([id]))]));
        const row = (icon, label, run, danger) => sheetButton(icon, label, () => { closeSheet(); run(); }, danger);
        const online = { ref: item.work.ref, title: item.work.title, cover: item.work.cover };
        const tech = technicalOf(item);
        const list = el('div');
        facts(list, [
          ['الجودة', item.source?.quality ? (item.source.quality >= 2000 ? '4K' : `${item.source.quality}p`) : null, true],
          ['الحجم', formatBytes(item.total > 0 ? item.total : sizeOf(item) || NaN), true],
          ['المصدر', item.source?.sourceName ?? item.source?.sourceId],
          ready ? ['اكتمل', item.finishedAt ? dateText(item.finishedAt) : null] : ['بدأ', item.startedAt ? dateText(item.startedAt) : null],
        ]);
        more.replaceChildren(
          ...(!ready && !fix && !isActive(item) ? [row('upload', 'قدّمه إلى أول الطابور', () => { $ctx.ctx.manager.prioritize([id]); deps.toast('أصبح أول الطابور'); })] : []),
          // صفحة العمل بابها واحد، واسمه ما جئت له: مصدر آخر لما فشل
          ...(deps.openOnline && fix?.key !== 'source' ? [row(fix ? 'server' : 'info', fix ? 'اختر مصدرًا آخر' : 'صفحة العمل', () => deps.openOnline(online))] : []),
          ...(ready ? [row('trash', `احذف ${unitText(item)} من الجهاز`, () => confirmDelete([item], { title: `حذف ${unitText(item)}` }), true)]
            : [row('check', 'حدّد أكثر من تحميل', () => select('queue', [id])), row('trash', 'ألغِ التحميل', () => confirmCancel(item), true)]),
          list, ...(tech ? [tech] : []),
        );
      };
      paint();
      return live([id], paint);
    }, { tone: found.section });
  }

  /** عشر حلقات من عمل واحد: تُدار معًا من فوق، وكل واحدة تفتح ورقتها. */
  function openGroup(key) {
    const found = $ctx.board().find((c) => c.key === key);
    if (!found) return;
    const { items } = found, ids = items.map((i) => i.id), bad = isFailed(items[0]);
    openSheet((body) => {
      body.classList.add('dl-sheet');
      const { head, under } = sheetHead(items[0], ' '), fix = bad ? repair(items) : null, acts = el('div', 'sheet-actions'), now = (run) => () => { closeSheet(); run(); };
      const list = el('div', 'dl-units'), rows = new Map();
      for (const i of inOrder(items)) {
        const b = el('button', 'sheet-item'), end = trail('');
        b.type = 'button';
        b.append(el('span', null, unitText(i)), end);
        b.onclick = () => openItem(i.id);
        rows.set(i.id, end);
        list.append(b);
      }
      let last = null;
      const paint = () => {
        const left = ids.map((id) => $ctx.ctx.manager.get(id)).filter((i) => i && i.state !== STATES.ready);
        if (!left.length) return void closeSheet();
        const paused = left.every((i) => i.state === STATES.paused);
        under.replaceChildren(line(null, unitsText(left), bad ? failure(items[0]).why : paused ? stateWord(STATES.paused) : stateWord((left.find(isActive) ?? left[0]).state)));
        for (const [id, end] of rows) {
          const i = $ctx.ctx.manager.get(id), r = i && i.state !== STATES.ready ? ratioOf(i) : null, text = !i ? '' : r > 0 && !isFailed(i) ? `${Math.floor(r * 100)}%` : stateWord(i.state);
          if (end.textContent !== text) end.replaceChildren(/%$/.test(text) ? ltr(el, text) : text);
        }
        if (last === paused) return;
        last = paused;
        acts.replaceChildren(fix ? button('btn-primary', fix.label, now(fix.run)) : paused ? button('btn-primary', 'استأنفها كلها', () => toggle(ids)) : button('btn-secondary', 'أوقفها مؤقتًا', () => toggle(ids)));
      };
      paint();
      body.append(head, acts, list);
      if (!bad) body.append(sheetButton('upload', 'قدّمها إلى أول الطابور', now(() => { $ctx.ctx.manager.prioritize(ids); deps.toast('أصبحت أول الطابور'); })));
      body.append(sheetButton('check', 'حدّد أكثر من تحميل', now(() => select('queue', ids))), sheetButton('trash', 'ألغِ تحميلها كلها', now(() => confirmCancelMany(items)), true));
      return live(ids, paint);
    }, { tone: items[0].section });
  }

  return { openGroup, openItem, sheetHead };
}
