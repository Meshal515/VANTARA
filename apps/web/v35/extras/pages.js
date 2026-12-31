/** ما تشترك فيه المزايا: متابعة صفحة العمل المفتوحة، وأسلوبها. يُحذف مع آخر ميزة. */

/** أسلوب الميزة في ملفها: يدخل معها ويخرج معها. */
export function style(doc, id, css) {
  const node = doc.createElement('style');
  node.id = `extra-${id}`;
  node.textContent = css;
  doc.head.append(node);
  return () => node.remove();
}

/**
 * ينادي `paint(page, work, section)` كلما تغيّر ما في صفحة العمل المفتوحة، مرة في الإطار. `paint` لا يكتب إلا ما تغيّر،
 * فكتابته نفسها لا تدور.
 */
export function watchPages({ root, works }, paint) {
  const raf = globalThis.requestAnimationFrame ?? ((fn) => setTimeout(fn, 16));
  const stops = Object.keys(works).map((section) => {
    const page = root.querySelector(`#${section}`);
    if (!page) return () => {};
    let queued = false, off = false;
    const run = () => { queued = false; const work = off ? null : works[section](); if (work) paint(page, work, section); };
    const seen = new MutationObserver(() => { if (!queued) { queued = true; raf(run); } });
    seen.observe(page, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    run();
    return () => { off = true; seen.disconnect(); };
  });
  return () => { for (const stop of stops) stop(); };
}
