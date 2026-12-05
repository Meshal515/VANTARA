// يولّد ترويسة القارئ وأسفله من الكود الحقيقي نفسه (reader.js) بأيقونات icons.js، بلا تعديل
import { writeFileSync } from 'node:fs';
const { glyph, iconButton } = await import('../../../apps/web/v35/icons.js');
const top = `<header class="rd-top" id="rdTop">
      ${iconButton('back', 'رجوع', { act: 'exit' })}
      <button class="rd-titles rd-titles--chapters" type="button" data-act="chapters"><strong dir="auto">Solo Leveling</strong><span dir="auto">الفصل 120</span></button>
      <button class="rd-tl-btn" type="button" data-act="translate" aria-pressed="false">${glyph('translateAr', { size: 20 })}<span>ترجمة</span></button>
      ${iconButton('camera', 'فريم', { act: 'frame', cls: 'icon-btn rd-camera' })}
      ${iconButton('more', 'خيارات', { act: 'menu' })}
    </header>`;
const bottom = `<footer class="rd-bottom" id="rdBottom">
      ${iconButton('skipPrev', 'الفصل السابق', { act: 'prevChapter', cls: 'icon-btn rd-prev' })}
      <div class="rd-progress"><span id="rdPageLabel">12 / 38</span><div class="progress-bar rd-scrub" role="slider"><i style="width:31%"></i><b class="rd-knob" style="inset-inline-start:31%"><em>12</em></b></div></div>
      ${iconButton('skipNext', 'الفصل التالي', { act: 'nextChapter', cls: 'icon-btn rd-next' })}
    </footer>`;
const icons = Object.fromEntries(['sliders', 'info', 'translateAr', 'layers', 'share', 'users', 'flag', 'check', 'downloaded', 'spark', 'flame', 'eye', 'scroll', 'pages'].map(k => [k, glyph(k, { size: 22 })]));
writeFileSync(new URL('./real.json', import.meta.url), JSON.stringify({ top, bottom, icons }));
console.log('ok');
