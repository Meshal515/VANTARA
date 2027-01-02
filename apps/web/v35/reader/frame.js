// Extracted from reader.js (openSmartReader) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';
import { MAX_FRAME_PAGES, buildFramePayload } from '../../lib/frame.js';

export function createReaderFrame($ctx) {
  const { closeSheet, deps, el, openSheet, readerTogetherSection, setChrome, toast, toggleFramePage } = $ctx;
  // live: q, root

  // ───────────────────────── فريم ─────────────────────────

  function enterFrameMode() {
    if (!readerTogetherSection().state.slots.length) return;
    readerTogetherSection().state.frameMode = true;
    readerTogetherSection().state.frame = new Map();
    const slot = readerTogetherSection().state.slots[readerTogetherSection().state.current];
    if (slot) readerTogetherSection().state.frame.set(readerTogetherSection().state.current, slot.page);
    $ctx.root.classList.add('rd--frame');
    $ctx.q('rdTop').hidden = true;
    $ctx.q('rdFrameTop').hidden = false;
    $ctx.q('rdBottom').hidden = true;
    $ctx.q('rdTray').hidden = false;
    setChrome(true);
    paintFrame();
  }

  function exitFrameMode() {
    if (!readerTogetherSection().state.frameMode) return false;
    readerTogetherSection().state.frameMode = false;
    $ctx.root.classList.remove('rd--frame');
    $ctx.q('rdTop').hidden = false;
    $ctx.q('rdFrameTop').hidden = true;
    $ctx.q('rdBottom').hidden = false;
    $ctx.q('rdTray').hidden = true;
    for (const s of readerTogetherSection().state.slots) {
      s.frame.classList.remove('rd-page--picked');
      s.frame.removeAttribute('data-order');
    }
    setChrome(false);
    return true;
  }

  // ‹2› stateful statements in between stay in reader.js
  function paintFrame() {
    const order = [...readerTogetherSection().state.frame.keys()];
    for (const s of readerTogetherSection().state.slots) {
      const i = Number(s.frame.dataset.index);
      const at = order.indexOf(i);
      s.frame.classList.toggle('rd-page--picked', at >= 0);
      if (at >= 0) s.frame.dataset.order = String(at + 1);
      else s.frame.removeAttribute('data-order');
    }
    $ctx.q('rdFrameCount').textContent = `${readerTogetherSection().state.frame.size} من ${MAX_FRAME_PAGES}`;
    $ctx.q('rdFrameNext').disabled = readerTogetherSection().state.frame.size === 0;
    $ctx.q('rdTrayHint').hidden = readerTogetherSection().state.frame.size > 1;
    $ctx.q('rdTrayStrip').replaceChildren(
      ...order.map((i, n) => {
        const b = el('button', 'rd-thumb');
        b.type = 'button';
        b.setAttribute('aria-label', `شيل صفحة ${i + 1}`);
        const src = readerTogetherSection().state.slots[i]?.src;
        if (src) {
          const img = el('img');
          img.src = src;
          img.alt = '';
          b.append(img);
        }
        b.append(el('span', null, String(n + 1)));
        b.onclick = () => toggleFramePage(i);
        return b;
      }),
    );
  }

  /** الإرسال خطوتان: لمن، ثم (لشخص) مَن يُخفى عنه في المجلس. */
  function openFrameSend() {
    if (!readerTogetherSection().state.frame.size || !deps.sendFrame) return;
    const friends = deps.friends?.() ?? [];
    const message = { value: '' };
    const pick = (body) => {
      body.append(el('h3', null, 'أرسل الفريم إلى'));
      const preview = el('div', 'rd-send-preview');
      for (const i of readerTogetherSection().state.frame.keys()) {
        const src = readerTogetherSection().state.slots[i]?.src;
        const cell = el('div', 'rd-send-page');
        if (src) {
          const img = el('img');
          img.src = src;
          img.alt = `صفحة ${i + 1}`;
          cell.append(img);
        }
        preview.append(cell);
      }
      body.append(preview);
      const note = el('textarea', 'search-input rd-send-note');
      note.rows = 2;
      note.maxLength = 500;
      note.placeholder = 'كلمة معه (اختياري)';
      note.value = message.value;
      note.oninput = () => (message.value = note.value);
      body.append(note);
      body.append(personRow({ displayName: 'الجميع', everyone: true }, () => choose(null)));
      for (const f of friends) body.append(personRow(f, () => choose(f)));
    };
    const choose = (target) => {
      const body = $ctx.q('rdSheetBody');
      body.innerHTML = '<div class="sheet-handle"></div>';
      const head = el('div', 'rd-send-head');
      const back = el('button', 'icon-btn');
      back.type = 'button';
      back.setAttribute('aria-label', 'رجوع');
      back.title = 'رجوع';
      back.innerHTML = glyph('back');
      back.onclick = () => {
        body.innerHTML = '<div class="sheet-handle"></div>';
        pick(body);
      };
      const titleBox = el('div');
      titleBox.append(el('h3', null, target ? `إلى ${target.displayName}` : 'إلى الجميع'));
      // لشخص: في محادثتكما وحدها (قرار المالك). الإخفاء لما يُرسل للجميع
      titleBox.append(el('p', null, target ? 'في محادثتكما الخاصة، ولا يراها غيركما.' : 'يظهر في المجلس لأصدقائك. أخفِه عمّن تشاء.'));
      head.append(back, titleBox);
      body.append(head);
      const hidden = new Set();
      const others = target ? [] : friends;
      for (const f of others) {
        const row = el('label', 'rd-switch-row');
        row.append(avatar(f, 36));
        row.append(el('span', null, `إخفاء عن ${f.displayName}`));
        const input = el('input');
        input.type = 'checkbox';
        input.className = 'switch-input';
        input.setAttribute('role', 'switch');
        input.onchange = () => (input.checked ? hidden.add(f.userId) : hidden.delete(f.userId));
        row.append(input);
        body.append(row);
      }
      const send = el('button', 'btn btn-primary btn-block rd-send-go');
      send.type = 'button';
      send.innerHTML = `${glyph('send')}<span>أرسل الفريم</span>`;
      send.onclick = () => {
        deps.sendFrame(
          buildFramePayload({
            toId: target?.userId ?? null,
            sourceId: readerTogetherSection().state.row.sourceId,
            manga: readerTogetherSection().state.row.manga,
            chapter: readerTogetherSection().state.row.chapter,
            pages: [...readerTogetherSection().state.frame.entries()].map(([index, page]) => ({ index, url: page.url ?? '', imageUrl: page.imageUrl ?? null })),
            message: message.value,
            hiddenFrom: [...hidden],
          }),
        );
        closeSheet();
        toast(target ? `انرسل لـ ${target.displayName}` : 'انرسل للجميع');
        exitFrameMode();
      };
      body.append(send);
    };
    openSheet(pick);
  }

  function avatar(person, size) {
    if (person.everyone) {
      const s = el('span', 'avatar-letter rd-everyone');
      s.innerHTML = glyph('users', { size: 20 });
      s.style.cssText = `width:${size}px;height:${size}px;border-radius:99px;flex:none`;
      return s;
    }
    if (person.avatarKey) {
      const img = el('img');
      img.src = person.avatarKey;
      img.alt = '';
      img.style.cssText = `width:${size}px;height:${size}px;border-radius:99px;object-fit:cover;flex:none`;
      return img;
    }
    const s = el('span', 'avatar-letter', [...String(person.displayName || '؟')][0]);
    s.style.cssText = `width:${size}px;height:${size}px;border-radius:99px;flex:none`;
    return s;
  }

  function personRow(person, run) {
    const b = el('button', 'sheet-item');
    b.type = 'button';
    b.append(avatar(person, 40), el('span', null, person.displayName));
    b.insertAdjacentHTML('beforeend', glyph('chevron', { cls: 'icon chev' }));
    b.onclick = run;
    return b;
  }

  return { enterFrameMode, exitFrameMode, openFrameSend, paintFrame };
}
