/**
 * مكان الصورة قبل أن تصل: ساكن. كان ينبض، ثم صار يقف خارج الشاشة، والحركة الموقوفة تبقى طبقة رسوم لنفسها وتجبر ما فوقها على
 * طبقة: 80 من 118 طبقة في الرئيسية (قياس 31 ديسمبر 2026). بلا حركة لا طبقة.
 */
/** Loading art lives in the image host's own layout box, even if the host is static. */
export function imageLoadingNode(doc = document, { fill = false } = {}) {
  const node = doc.createElement('div');
  node.className = 'skeleton';
  if (fill) {
    // Positioned cover frames (aspect-ratio: 2/3): fill absolutely so Chromium/WebView
    // never collapses height:100% or shrinks/jitters cards during scroll.
    node.style.position = 'absolute';
    node.style.inset = '0';
    node.style.width = '100%';
    node.style.height = '100%';
    return node;
  }
  // The shared .skeleton rule is absolute for poster placeholders. An image
  // host in social/profile may be static, so absolute inset:0 would cover .app.
  node.style.position = 'relative';
  node.style.inset = 'auto';
  node.style.width = '100%';
  node.style.height = '100%';
  return node;
}

/** A failed cover must obey the same geometry as a loading cover. */
export function imageFallbackNode(label, doc = document, { fill = false, title = '' } = {}) {
  const node = doc.createElement('div');
  node.className = 'image-fallback';
  if (fill) {
    node.style.position = 'absolute';
    node.style.inset = '0';
    node.style.width = '100%';
    node.style.height = '100%';
  } else {
    node.style.position = 'relative';
    node.style.inset = 'auto';
    node.style.width = '100%';
    node.style.height = '100%';
  }
  const initial = doc.createElement('span');
  initial.textContent = label;
  node.append(initial);
  const cleanTitle = String(title ?? '').trim();
  if (fill && cleanTitle) {
    const caption = doc.createElement('small');
    caption.className = 'image-fallback-title';
    caption.textContent = cleanTitle;
    node.append(caption);
  }
  return node;
}
