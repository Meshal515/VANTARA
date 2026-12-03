// Extracted from reader.js (openSmartReader) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { glyph } from '../icons.js';

export function createReaderToolbar($ctx) {
  const { el, followScroll, following, readerTogetherSection, settings } = $ctx;
  // live: followAnchor, root

  // ───────────────────────── الشريط والإعدادات ─────────────────────────

  function applySettings() {
    $ctx.root.dataset.mode = settings.mode;
    if ($ctx.followAnchor && following()) followScroll($ctx.followAnchor.position, true, $ctx.followAnchor.at, $ctx.followAnchor.chapter);
    $ctx.root.dataset.fit = settings.fit;
    $ctx.root.style.setProperty('--rd-gap', `${settings.gap}px`);
    // اللمس: بلا تكبير، المتصفح لا يُكبّر الصفحة بإصبعين ولا بلمستين
    $ctx.root.dataset.pinch = String(settings.pinchZoom);
  }

  function setChrome(on) {
    readerTogetherSection().state.chrome = on;
    $ctx.root.classList.toggle('rd--chrome', on || readerTogetherSection().state.frameMode);
  }

  // ‹2› stateful statements in between stay in reader.js
  function sheetItem(icon, label, run, { pressed, trail } = {}) {
    const b = el('button', 'sheet-item');
    b.type = 'button';
    b.innerHTML = glyph(icon);
    b.append(el('span', null, label));
    if (trail) {
      const t = el('span', 'value', trail);
      t.style.cssText = 'margin-inline-start:auto;color:var(--text-3);font-size:var(--fs-meta)';
      b.append(t);
    }
    if (pressed !== undefined) {
      b.setAttribute('aria-pressed', String(pressed));
      if (pressed) b.insertAdjacentHTML('beforeend', `<span class="trail">${glyph('check', { size: 20 })}</span>`);
    }
    b.onclick = run;
    return b;
  }

  return { applySettings, setChrome, sheetItem };
}
