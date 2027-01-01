// نسخة الحساب إلى ملف أندرويد (1 يناير 2027) داخل APK الحقيقي. رسالة الجسر تُحلَّل كاملة على خيط الواجهة، وهو الذي يمرر اللمس ويعرض الإطارات:
// حساب في رسالة واحدة يوقف الشاشة بقدر حجمه. المسجل لا يكتب ما دون 32ms ومعالج المحاكي أسرع من الجوال، فالحساب هنا أربعة أضعاف الحقيقي. تُقاس الطريقتان على الجهاز نفسه بمسجل التطبيق (MainThreadWatch)، والنسخة تُقرأ وتُطابق.

// تُرسل إلى الصفحة وحدها: لا تعتمد على شيء خارجها.
export async function copyAccount() {
  const { SystemUi, AccountBackup } = globalThis.Capacitor.Plugins;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const { createAccountStore } = await import('/lib/account-store.js');
  const was = (await SystemUi.diagnostics({})).visible;
  await SystemUi.diagnostics({ visible: true });
  const userId = 'local:journey-copy', kind = 'snapshot';
  const library = Object.fromEntries(Array.from({ length: 36_000 }, (_, i) => [`${userId}/manga:${i}`, { user_id: userId, series_ref: `manga:${i}`, title: `عمل الرحلة ${i}`, cover: `https://covers.example/${i}.jpg`, note: 'ص'.repeat(120), at: 1_700_000_000_000 + i }]));
  const bridge = /JSONTokener|JSONObject|JSObject|MessageHandler|WebMessage/;
  /** أطول وقفة لخيط الواجهة سببها رسالة الجسر، أثناء `run`. */
  const stalls = async (run) => {
    const from = performance.now();
    await run();
    const took = Math.round(performance.now() - from);
    await wait(200);
    const { blocks = [] } = await SystemUi.mainThreadStalls();
    const all = blocks.filter((b) => b.agoMs < performance.now() - from), mine = all.filter((b) => bridge.test(`${b.what} ${(b.stack ?? []).join(' ')}`));
    const seen = [...all].sort((a, b) => b.ms - a.ms).slice(0, 4).map((b) => `${b.ms}ms ${(b.stack ?? []).slice(0, 4).join(' < ') || b.what}`);
    return { seen, took, longest: Math.max(0, ...mine.map((b) => b.ms)), count: mine.length, where: mine[0]?.stack?.slice(0, 3) ?? [] };
  };
  try {
    const text = JSON.stringify({ cursor: 1, mirror: { library }, userId, savedAt: 1 });
    await wait(800);
    const whole = await stalls(() => AccountBackup.write({ userId, kind, value: text }));
    // وبحجم حساب حقيقي (نحو 2.8 مليون حرف): للعلم، لا للحكم
    await wait(800);
    const real = JSON.stringify({ cursor: 1, mirror: { library: Object.fromEntries(Object.entries(library).slice(0, 9000)) }, userId, savedAt: 1 });
    const usual = await stalls(() => AccountBackup.write({ userId, kind, value: real }));
    await wait(800);
    const store = createAccountStore({ page: null });
    const parts = await stalls(async () => {
      if (!await store.write(kind, userId, { cursor: 2, mirror: { library } })) throw new Error('لم تُحفظ في قاعدة المتصفح');
      const until = performance.now() + 60_000;
      while (!((await AccountBackup.peek({ userId, kind })).savedAt > 1) && performance.now() < until) await wait(250);
    });
    const back = JSON.parse((await AccountBackup.read({ userId, kind })).value ?? 'null');
    return { chars: text.length, whole, usual, parts, same: back?.cursor === 2 && back.userId === userId && JSON.stringify(back.mirror.library) === JSON.stringify(library) };
  } finally {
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
