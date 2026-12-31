// «التحميلات» داخل WebView الحقيقي (المالك، 31 ديسمبر 2026: «افصل جاري التحميل عن على الجهاز… وصفر وميض، وعلى أضعف جهاز»): سجلات حقيقية
// في مخزن التنزيلات، ثم الصفحة كما يراها المستخدم. لا يُنزَّل شيء: ما لم يكتمل متوقف، فلا يطلب المحاكي مصدرًا.
// كل دالة تُرسل إلى الصفحة وحدها: لا تعتمد على شيء خارجها.

/** يزرع 60 عملًا مكتملًا وثلاثة لم تكتمل (أنمي ومانجا وسينما). بعدها تُعاد الصفحة: المدير يقرأ مخزنه عند الإقلاع. */
export async function plantDownloads({ cover }) {
  const { openStore } = await import('/lib/downloads/store.js');
  const store = await openStore(), T = Date.now(), MB = 1024 ** 2;
  const item = (o) => ({ id: `journey_${o.work}_${o.n ?? 0}`, key: `${o.ref}|${o.n ?? 'movie'}`, error: null, bytes: 0, total: null, pages: 0, pagesTotal: null, speed: 0, source: { mode: 'smart' }, request: {}, transport: 'pages', createdAt: T, updatedAt: T, ...o,
    work: { ref: o.ref, title: o.work, cover, banner: null, logo: null }, unit: { key: String(o.n ?? 'movie'), number: o.n ?? null, season: null, title: null } });
  const rows = [
    item({ ref: 'anime:990001', work: 'Journey Anime', kind: 'episode', section: 'anime', n: 3, state: 'paused', bytes: 40 * MB, total: 100 * MB, order: 9001 }),
    item({ ref: 'ext:journey manga', work: 'Journey Manga', kind: 'manga', section: 'manga', n: 21, state: 'paused', pages: 12, pagesTotal: 20, order: 9002 }),
    item({ ref: 'cinema:tt9900001', work: 'Journey Film', kind: 'movie', section: 'cinema', state: 'failed', error: { code: 'SOURCE', message: 'HTTP 404' }, order: 9003 }),
    ...Array.from({ length: 60 }, (_, i) => item({ ref: `ext:journey kept ${i}`, work: `Journey Kept ${i}`, kind: 'manga', section: 'manga', n: 1, state: 'ready', bytes: 5 * MB, pages: 20, pagesTotal: 20, order: i, createdAt: T - 1e9, finishedAt: T - i * 1000, storage: { bytes: 5 * MB, verified: true } })),
  ];
  for (const r of rows) await store.putItem(r);
  return rows.length;
}

/** يفتح الصفحة، ويقيس كل تبويب بما يُرى: ما يظهر في كل واحد، وارتفاع البطاقات، والإطارات والتبويب يتبدّل. */
export async function readDownloads() {
  const wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), seen = (n) => n.checkVisibility() && n.getBoundingClientRect().height > 0;
  const until = async (ok) => { for (let i = 0; i < 80; i += 1) { if (ok()) return true; await wait(100); } return false; };
  const from = performance.now();
  document.querySelector('[data-act="openDownloads"]')?.click();
  const opened = await until(() => document.querySelector('#downloads.active .dl-row'));
  const openMs = Math.round(performance.now() - from), page = document.querySelector('#downloads'), all = (s) => [...page.querySelectorAll(s)].filter(seen), tabs = [...page.querySelectorAll('.library-tab')];
  await until(() => all('.dl-row .dl-cover > *').length >= 3);
  const rows = all('.dl-row').map((r) => ({ title: r.querySelector('.dl-title').textContent, state: r.querySelector('.dl-state').textContent, act: r.querySelector('.dl-ctl').textContent, height: Math.round(r.getBoundingClientRect().height), more: Math.round(r.querySelector('.cw-more').getBoundingClientRect().width), art: Boolean(r.querySelector('.dl-cover > *')) }));
  const queue = { rows, cards: all('.dl-card').length, tab: page.querySelector('.library-tab.active').textContent };
  // تبديل التبويب: أطول إطار، ولا إطار خلا من الاثنين معًا
  const gaps = []; let blank = 0, last = performance.now(), run = true;
  const step = (t) => { gaps.push(t - last); last = t; const lit = [...page.querySelectorAll('.dl-pane')].some((n) => seen(n) && Number(getComputedStyle(n).opacity) > 0.3); if (!lit) blank += 1; if (run) requestAnimationFrame(step); };
  requestAnimationFrame(step);
  tabs[1].click(); await wait(700); run = false;
  const device = { cards: all('.dl-card').length, rows: all('.dl-row').length, tab: page.querySelector('.library-tab.active').textContent };
  return { opened, openMs, queue, device, blank, longest: Math.round(Math.max(...gaps.slice(1))), sideways: document.documentElement.scrollWidth - innerWidth };
}

/** يمسح ما زرعته الرحلة وحده. */
export async function clearDownloads() {
  const { openStore } = await import('/lib/downloads/store.js');
  const store = await openStore();
  let n = 0;
  for (const i of await store.allItems()) if (i.id.startsWith('journey_')) { await store.deleteItem(i.id); n += 1; }
  return n;
}
