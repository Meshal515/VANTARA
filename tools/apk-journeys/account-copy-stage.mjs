// نسخة الحساب إلى ملف أندرويد (1 يناير 2027) داخل APK الحقيقي. رسالة الجسر تُحلَّل على خيط الواجهة، وهو الذي يمرر اللمس ويعرض الإطارات، فوقفته بقدر
// حجمها. تُقاس رسالة واحدة وأجزاء على الجهاز نفسه بمسجل التطبيق (MainThreadWatch)، بحجم حساب حقيقي وبأربعة أضعافه (المسجل لا يكتب ما دون 32ms
// ومعالج المحاكي أسرع من الجوال). ولا شيء يُرسم أثناء القياس: إطارات الشاشة على المحاكي وحدها 60ms، فكانت تُحسب على النسخ.

// تُرسل إلى الصفحة وحدها: لا تعتمد على شيء خارجها.
export async function copyAccount() {
  const { SystemUi, AccountBackup } = globalThis.Capacitor.Plugins;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const { createAccountStore } = await import('/lib/account-store.js');
  const was = (await SystemUi.diagnostics({})).visible;
  await SystemUi.diagnostics({ visible: true });
  const userId = 'local:journey-copy', kind = 'snapshot', shown = document.documentElement.style.display;
  const libraryOf = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${userId}/manga:${i}`, { user_id: userId, series_ref: `manga:${i}`, title: `عمل الرحلة ${i}`, cover: `https://covers.example/${i}.jpg`, note: 'ص'.repeat(120), at: 1_700_000_000_000 + i }]));
  /** أطول وقفة لخيط الواجهة في كل مرة من ثلاث. */
  const stalls = async (run) => {
    const longest = [], seen = [];
    for (let i = 0; i < 3; i += 1) {
      await wait(500);
      const from = performance.now();
      await run(i);
      await wait(200);
      const { blocks = [] } = await SystemUi.mainThreadStalls();
      const all = blocks.filter((b) => b.agoMs < performance.now() - from).sort((a, b) => b.ms - a.ms);
      longest.push(all[0]?.ms ?? 0);
      if (all[0]) seen.push(`${all[0].ms}ms ${(all[0].stack ?? []).slice(0, 5).join(' < ') || all[0].what}`);
    }
    return { longest, middle: [...longest].sort((a, b) => a - b)[1], seen };
  };
  const compare = async (n) => {
    const library = libraryOf(n), text = JSON.stringify({ cursor: 1, mirror: { library }, userId, savedAt: 1 });
    const whole = await stalls(() => AccountBackup.write({ userId, kind, value: text }));
    const store = createAccountStore({ page: null });
    const parts = await stalls(async (i) => {
      const from = Date.now();
      if (!await store.write(kind, userId, { cursor: 2 + i, mirror: { library } })) throw new Error('لم تُحفظ في قاعدة المتصفح');
      const until = performance.now() + 60_000;
      while (!((await AccountBackup.peek({ userId, kind })).savedAt >= from) && performance.now() < until) await wait(250);
    });
    const back = JSON.parse((await AccountBackup.read({ userId, kind })).value ?? 'null');
    return { chars: text.length, whole, parts, same: back?.cursor === 4 && back.userId === userId && JSON.stringify(back.mirror.library) === JSON.stringify(library) };
  };
  try {
    document.documentElement.style.display = 'none';
    await wait(1500);
    const still = await stalls(() => wait(1200));
    return { still, real: await compare(9000), big: await compare(36_000) };
  } finally {
    document.documentElement.style.display = shown;
    await AccountBackup.write({ userId, kind, value: JSON.stringify({ userId, cursor: 0, mirror: {} }) });
    await new Promise((resolve) => { const open = indexedDB.open('vantara-account-recovery', 1); open.onerror = resolve; open.onsuccess = () => { const t = open.result.transaction(kind, 'readwrite'); t.objectStore(kind).delete(userId); t.oncomplete = t.onerror = () => { open.result.close(); resolve(); }; }; });
    await SystemUi.diagnostics({ visible: was });
  }
}

// بنر الرئيسية والسحب (1 يناير 2027): كان كل رفع إصبع يفصل حركة البنر عن التمرير، وكل لمسة تعيدها، في كل نسخ WebView. يُعدّ ما فُصل في سحبات حقيقية.
export function watchHero() {
  const out = window.__hero = { cut: 0, lifts: 0, far: 0, engine: /Chrome\/(\d+)/.exec(navigator.userAgent)?.[1] ?? null, linked: !document.querySelector('.v35.no-scroll-timeline') };
  out.seen = new MutationObserver((list) => { for (const m of list) if (/animation\s*:/.test(m.target.getAttribute('style') ?? '')) out.cut += 1; });
  out.seen.observe(document.querySelector('#home'), { subtree: true, attributes: true, attributeFilter: ['style'] });
  addEventListener('touchend', () => { out.lifts += 1; }, { passive: true });
  addEventListener('scroll', () => { out.far = Math.max(out.far, Math.round(scrollY)); }, { passive: true });
}
export const readHero = () => { const { seen, ...out } = window.__hero; seen.disconnect(); scrollTo(0, 0); return out; };
