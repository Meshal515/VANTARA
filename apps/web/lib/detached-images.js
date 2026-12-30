/**
 * صورة لم تكتمل على بطاقة أُزيلت تمسك البطاقة وكل ما حولها. في WebView 113 وأقدم الصورة الكسولة (`loading=lazy`) التي لم يصلها
 * التمرير لا تكتمل أبدًا بعد إزالتها، فتبقى للأبد: كل إعادة رسم للرئيسية كانت تترك بطاقاتها السابقة في الذاكرة.
 * مراقب واحد للصفحة: ما أُزيل وبقي خارجها ثوانيَ تُوقف صوره الناقصة، وإن رجع أُكملت. الصورة المكتملة لا تُمس.
 */
const GRACE_MS = 3000;
const PAUSED = 'data-paused-src';
const imagesOf = (node, selector) => [...(node.matches?.(selector) ? [node] : []), ...(node.querySelectorAll?.(selector) ?? [])];

export function pauseImages(node) {
  for (const img of imagesOf(node, 'img[src]')) {
    if (img.complete && !(img.loading === 'lazy' && !img.naturalWidth)) continue;
    img.setAttribute(PAUSED, img.getAttribute('src'));
    img.removeAttribute('src');
  }
}

export function resumeImages(node) {
  for (const img of imagesOf(node, `img[${PAUSED}]`)) {
    const src = img.getAttribute(PAUSED);
    img.removeAttribute(PAUSED);
    if (!img.getAttribute('src')) img.setAttribute('src', src);
  }
}

export function watchDetachedImages(doc = globalThis.document, { Observer = globalThis.MutationObserver, later = setTimeout } = {}) {
  if (!doc?.documentElement || !Observer) return null;
  let removed = new Set();
  const sweep = () => {
    const gone = removed;
    removed = new Set();
    for (const node of gone) if (!node.isConnected) pauseImages(node);
  };
  const observer = new Observer((records) => {
    for (const { addedNodes, removedNodes } of records) {
      for (const node of addedNodes) if (node.nodeType === 1) resumeImages(node);
      for (const node of removedNodes) {
        if (node.nodeType !== 1) continue;
        if (!removed.size) later(sweep, GRACE_MS);
        removed.add(node);
      }
    }
  });
  observer.observe(doc.documentElement, { childList: true, subtree: true });
  return observer;
}
