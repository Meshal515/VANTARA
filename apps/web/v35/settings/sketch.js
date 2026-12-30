/**
 * رسم مصغّر لكل شكل: توزيع الصفحة بخطوط قليلة فوق فن العمل التجريبي للقسم. يقول شكل الاختيار من نظرة، والمعاينة الحية فوقه
 * تريه كاملًا. الأرقام نسب مئوية [النوع، من اليمين، من فوق، العرض، الارتفاع]: w عريض، c غلاف، s لقطة، b زر، t سطر، g بلاطة.
 */
import { STARS } from '../live-preview/demo-works.js';

const rows = (y, n = 3, x = 8) => Array.from({ length: n }, (_, i) => [['g', x, y + i * 13, 16, 9], ['t', x + 21, y + 2 + i * 13, 46, 2.4], ['t', x + 21, y + 6.5 + i * 13, 28, 2]]).flat();
const grid = (y, cols = 4, lines = 3) => Array.from({ length: cols * lines }, (_, i) => ['g', 8 + (i % cols) * 22, y + Math.floor(i / cols) * 14, 18, 10]);
const SPECS = {
  'manga:page': [['c', 8, 9, 40, 41], ['t', 54, 20, 30, 4], ['t', 54, 28, 22, 2.4], ['b', 8, 56, 84, 8], ...rows(70, 2)],
  'manga:gallery': [['c', 27, 8, 46, 46], ['t', 32, 59, 36, 4], ['t', 10, 69, 20, 2.4], ['t', 40, 69, 20, 2.4], ['t', 70, 69, 20, 2.4], ...rows(77, 2)],
  'manga:profile': [['w', 0, 0, 100, 36], ['t', 8, 42, 44, 5], ['g', 8, 52, 25, 9], ['g', 37, 52, 25, 9], ['g', 66, 52, 25, 9], ['b', 8, 66, 84, 8], ...rows(80, 1)],
  'manga:resume': [['w', 6, 7, 88, 32], ['b', 12, 28, 34, 7], ['t', 8, 45, 40, 4], ...grid(54)],
  'manga:webtoon': [['c', 0, 0, 100, 62], ['t', 8, 50, 44, 5], ...rows(68, 2)],
  'anime:core': [['w', 0, 0, 100, 32], ['c', 32, 14, 36, 36], ['t', 34, 55, 32, 5], ['s', 8, 65, 84, 26]],
  'anime:platform': [['w', 0, 0, 100, 40], ['c', 8, 28, 27, 27], ['t', 41, 44, 42, 5], ['b', 8, 61, 84, 8], ...rows(75, 2)],
  'anime:card': [['w', 0, 0, 100, 30], ['c', 30, 10, 40, 42, -7], ['t', 34, 58, 32, 4], ['s', 8, 68, 38, 20], ['s', 50, 68, 38, 20]],
  'anime:screen': [['w', 6, 9, 88, 34], ['t', 32, 48, 36, 5], ['t', 8, 61, 84, 1.6], ['s', 8, 67, 25, 14], ['s', 37, 67, 25, 14], ['s', 66, 67, 25, 14]],
  'anime:episode': [['s', 6, 8, 88, 36], ['b', 12, 34, 32, 7], ['t', 8, 50, 40, 5], ...rows(62, 3)],
  'cinema:current': [['w', 0, 0, 100, 38], ['t', 8, 43, 36, 6], ['b', 8, 54, 84, 8], ...rows(68, 2)],
  'cinema:premiere': [['w', 0, 0, 100, 74], ['t', 30, 46, 40, 6], ['b', 22, 57, 56, 8], ['s', 8, 79, 38, 16], ['s', 50, 79, 38, 16]],
  'cinema:poster': [['w', 0, 0, 100, 100, 0, .3], ['c', 26, 9, 48, 48], ['b', 20, 63, 60, 8], ['t', 24, 77, 52, 2.4], ['t', 32, 83, 36, 2.4]],
  'cinema:marquee': [['w', 0, 10, 100, 30], ['t', 30, 46, 40, 6], ['b', 22, 57, 56, 8], ['t', 12, 72, 30, 2.2], ['t', 58, 72, 30, 2.2], ['t', 12, 79, 24, 2.2], ['t', 58, 79, 24, 2.2]],
  'cinema:series': [['w', 0, 0, 100, 26], ['c', 6, 32, 28, 27], ['c', 38, 32, 28, 27], ['c', 70, 32, 28, 27], ...rows(66, 2)],
  'home:cinematic': [['c', 0, 0, 100, 74], ['t', 32, 53, 36, 6], ['b', 26, 63, 48, 8], ['s', 6, 81, 27, 19], ['s', 37, 81, 27, 19], ['s', 68, 81, 27, 19]],
  'home:calm': [['w', 6, 13, 76, 32], ['s', 85, 13, 12, 32], ['t', 32, 51, 36, 5], ['b', 26, 60, 48, 7], ['s', 6, 75, 27, 21], ['s', 37, 75, 27, 21], ['s', 68, 75, 27, 21]],
};

export function styleSketch(section, id) {
  const box = document.createElement('span');
  box.className = 'ls-sketch';
  box.setAttribute('aria-hidden', 'true');
  const key = STARS[section === 'home' ? 'anime' : section].key;
  for (const [kind, x, y, w, h, turn = 0, opacity = 1] of SPECS[`${section}:${id}`] ?? SPECS['cinema:current']) {
    const art = kind === 'w' || kind === 'c' || kind === 's';
    const n = document.createElement(art ? 'img' : 'i');
    if (art) { n.src = `/v35/demo/${key}-${kind === 'c' ? 'cover' : 'wide'}.webp`; n.alt = ''; n.decoding = 'async'; }
    n.className = `sk-${kind}`;
    n.style.cssText = `right:${x}%;top:${y}%;width:${w}%;height:${h}%${turn ? `;transform:rotate(${turn}deg)` : ''}${opacity < 1 ? `;opacity:${opacity}` : ''}`;
    box.append(n);
  }
  return box;
}
