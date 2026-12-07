/**
 * PERF1 (تشخيص 7 ديسمبر): نبض الهيكل حركة لا نهائية، والغلاف لا يُجلب إلا حين يقترب من الشاشة (nearViewport)،
 * فكانت عشرات الهياكل خارج الشاشة تنبض بلا نهاية: إعادة ترتيب طبقات الرسم في كل إطار أخذت 3.6 ث من 5.5 ث من
 * عمل الخيط الرئيسي أثناء التمرير، وتعمل والجهاز ساكن (حرارة). الهيكل يولد ساكنًا (data-pulse="off") ولا ينبض
 * إلا وهو داخل الشاشة؛ مراقب واحد مشترك لكل الهياكل، ويترك ما خرج من المستند.
 */
let pulseWatch = null;
function pulseWhileVisible(node) {
  if (typeof IntersectionObserver !== 'function' || node?.nodeType !== 1) return;
  node.setAttribute('data-pulse', 'off');
  pulseWatch ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.target.isConnected) { pulseWatch.unobserve(entry.target); continue; }
      entry.target.setAttribute('data-pulse', entry.isIntersecting ? 'on' : 'off');
    }
  });
  pulseWatch.observe(node);
}

/** Loading art lives in the image host's own layout box, even if the host is static. */
export function imageLoadingNode(doc = document, { fill = false } = {}) {
  const node = doc.createElement('div');
  node.className = 'skeleton';
  pulseWhileVisible(node);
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
