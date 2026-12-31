/**
 * إحصائيات المتابعة وسطر الوقت على الجهاز (31 ديسمبر 2026). تُحقن في صفحة التطبيق الحقيقية فوق شاشتها، بوحدات الإحصائيات
 * نفسها التي في الـAPK وأنماطها، وبأعضاء من هذه الرحلة: السيرفر الحقيقي لا يُلمس، والحساب لا يُقرأ.
 */

/** يفتح الدائرة بعدد من الأعضاء لهم ساعات مختلفة، وواحد أقفل أعماله، وآخر أقفل مجموعه. */
export async function mountStats(members) {
  const { createInsights } = await import('/v35/insights.js');
  document.querySelector('#journeyStats')?.remove();
  const box = Object.assign(document.createElement('div'), { id: 'journeyStats' });
  box.style.cssText = 'position:fixed;inset:0;z-index:99999;overflow:auto;background:#000';
  box.innerHTML = '<div class="insights-body" id="journeyCircle" style="container-type:inline-size;padding:16px"></div><div id="journeyPerson" hidden style="container-type:inline-size;padding:16px"></div><h1 id="journeyTitle" hidden></h1>';
  document.querySelector('.v35').append(box);
  const HOUR = 3_600_000, names = ['أنا', 'سارة', 'فهد', 'نورة', 'خالد', 'ريان', 'لمى', 'عبدالرحمن الطويل اسمه', 'سالم', 'هند'].slice(0, members), at = Date.now();
  const works = (k) => [1, 2, 3].map((n) => ({ section: n === 3 ? 'manga' : 'anime', seriesRef: `${n === 3 ? 'ext:رحلة' : 'anime:90000'}${n}`, title: `عمل الرحلة ${n}`, activeMs: (k * HOUR) / n, completed: n * 2 }));
  const reply = (i) => (i === members - 1 && members > 3 ? { locked: true, hidden: true, totalMs: 0, sections: { manga: 0, anime: 0, cinema: 0 }, content: [] }
    : i === 2 ? { locked: true, totalMs: 9 * HOUR, sections: { manga: 2 * HOUR, anime: 7 * HOUR, cinema: 0 }, content: [] }
      : { timeShared: true, progressShared: true, totalMs: works(20 - i * 2).reduce((t, x) => t + x.activeMs, 0), content: works(20 - i * 2) });
  const mine = { chapter_marks: [1, 2, 3].map((n) => ({ user_id: 'u0', chapter_key: `anime:900001#ep:${n}`, series_ref: 'anime:900001', read: 1, updated_at: at - n * 86_400_000 })) };
  const sync = { user: { userId: 'u0' }, privacyCapability: async () => ({ insightViewers: true }), insights: async (uid) => reply(Number(uid.slice(1))), rows: (t, pick = () => true) => (t === 'accounts' ? names.map((n, i) => ({ user_id: `u${i}`, username: n })) : mine[t] ?? []).filter(pick) };
  const get = (id) => box.querySelector(id), art = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="teal"/></svg>';
  window.__journeyStats = createInsights({
    sync, host: get('#journeyCircle'), personHost: get('#journeyPerson'), personTitle: get('#journeyTitle'), openPage: () => { get('#journeyCircle').hidden = true; get('#journeyPerson').hidden = false; box.scrollTop = 0; },
    mountImage: async (n) => { const i = new Image(); i.src = art; n.append(i); await i.decode(); }, workFromRef: (id, title, cover) => ({ id, title: { english: title }, coverImage: { large: cover } }), previewWork() {}, toast() {}, openSheet() {}, closeSheet() {}, mySettings: () => ({}), setMySettings() {},
  });
  await window.__journeyStats.show();
  await new Promise((r) => setTimeout(r, 900));
}
/** ما يراه المستخدم: الدوائر والهامش حول رقمها، ومن في الشاشة، وهل قُصّ شيء، ومن المختار. */
export function readStats() {
  const box = document.querySelector('#journeyStats'), rect = (n) => n.getBoundingClientRect(), shown = (n) => { const r = rect(n); return r.width > 2 && r.bottom <= innerHeight + 1 && r.top >= 0; };
  const words = (n) => { const g = document.createRange(); g.selectNodeContents(n); return g.getBoundingClientRect(); };
  const rings = [...box.querySelectorAll('.ins-pie')].map((n) => { const hole = rect(n).width * (126 / 196), widest = Math.max(...[...n.querySelectorAll('.ins-mid b, .ins-mid i, .ins-mid small')].map((x) => words(x).width)); return { top: Math.round(rect(n).top), margin: Math.round((hole - widest) / 2), slices: [...n.querySelectorAll('.ins-sl')].filter((c) => parseFloat(c.getAttribute('stroke-dasharray')) > 1).length }; });
  return {
    rings, total: box.querySelector('.ins-head .ins-total')?.textContent, mid: box.querySelector('.ins-mid')?.textContent, on: box.querySelector('.ins-legend li.on .ins-nm')?.textContent, works: box.querySelector('.ins--circle .ins-works h2')?.textContent,
    rows: box.querySelectorAll('.ins-legend li').length, rowsInView: [...box.querySelectorAll('.ins-legend li')].filter(shown).length, tops: [...box.querySelectorAll('.ins-legend li')].map((n) => Math.round(rect(n).top)),
    doors: [...box.querySelectorAll('.ins-door:not([hidden])')].map((n) => Math.round(Math.min(rect(n).width, rect(n).height))), shut: [...box.querySelectorAll('.ins-legend li.shut .ins-h')].map((n) => n.textContent),
    cut: [...box.querySelectorAll('.ins-nm, .ins-h, .ins-says, .ins-row strong')].filter((n) => n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 2).map((n) => n.textContent), wide: box.scrollWidth > innerWidth,
    person: !box.querySelector('#journeyPerson').hidden && { total: box.querySelector('#journeyPerson .ins-total')?.textContent, days: box.querySelectorAll('#journeyPerson .ins-cell:not(.is-out)').length, viewers: box.querySelector('#journeyPerson .ins-viewers')?.textContent },
  };
}
export const pressStats = (part, name) => { const li = [...document.querySelectorAll('#journeyStats .ins-legend li')].find((n) => n.querySelector('.ins-nm').textContent === name); li.querySelector(part === 'door' ? '.ins-door' : '.ins-mate').click(); };
export const closeStats = () => { document.querySelector('#journeyStats')?.remove(); delete window.__journeyStats; };

/** سجل الأنمي الحقيقي في «مكتبتي»: سطر الوقت واحد بمحاذاة الاسم، والشريط بين المثلث والملصق بطرفيه. */
export function readHistoryLine() {
  const r = (n) => n.getBoundingClientRect(), words = (n) => { const g = document.createRange(); g.selectNodeContents(n); return g.getBoundingClientRect(); };
  return [...document.querySelectorAll('#animeLibrary .an-hc')].slice(0, 6).map((c) => {
    const title = words(c.querySelector('.an-hc-title')), time = c.querySelector('.an-hc-time'), bar = r(c.querySelector('.an-hc-bar')), play = r(c.querySelector('.an-hc-play svg')), poster = r(c.querySelector('.an-hc-poster'));
    return { off: Math.round(Math.abs(title.right - words(time).right)), lines: Math.round(words(time).height / parseFloat(getComputedStyle(time).fontSize) / 1.4), text: time.textContent, whole: [...time.children].every((n) => { const b = r(n); return b.top > r(time).bottom - 2 || (b.left >= r(time).left - 1 && b.right <= r(time).right + 1); }), inPage: r(c).left >= 8 && r(c).right <= innerWidth - 8, barClear: bar.right <= play.left + 6 && bar.left >= poster.right };
  });
}
