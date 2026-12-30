/**
 * تبديل الحساب عشر مرات (30 ديسمبر 2026): كل تبديل يبني قشرة جديدة، والقديمة تُحرَّر. كانت تبقى كلها في الذاكرة فيتضاعف عدد
 * العقد. الدالة `page.evaluate`، وعدد العقد بعد جمع القمامة من CDP نفسه في WebView.
 */
export async function switchAccount(name) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const row = (label) => [...document.querySelectorAll('.setting')].find((b) => b.getBoundingClientRect().width && b.querySelector('strong')?.textContent.trim() === label);
  document.querySelector('#bottomNav [data-arg="settings"]').click(); await wait(600);
  row('الحساب والأمان').click(); await wait(800);
  row('الخروج من الحساب').click(); await wait(1500);
  const card = document.querySelector('.gate__enter') ?? [...document.querySelectorAll('#root button')].find((b) => b.textContent.includes(name));
  card.click();
  for (let i = 0; i < 40 && !document.querySelector('#home.active'); i += 1) await wait(250);
  if (!document.querySelector('#home.active')) throw new Error('الرئيسية لم تفتح بعد تبديل الحساب');
  await wait(1500);
}

/** ما يُمسك القشرة القديمة يُقرأ من لقطة الذاكرة نفسها (tools/apk-journeys/heap-retainers.mjs)، لا يُخمَّن. */
async function heapSnapshot(cdp) {
  const chunks = [];
  cdp.on('HeapProfiler.addHeapSnapshotChunk', ({ chunk }) => chunks.push(chunk));
  await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
  return chunks.join('');
}

export async function switchTenTimes(page, name, { snapshot = null } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const count = async () => { await cdp.send('HeapProfiler.collectGarbage'); return cdp.send('Memory.getDOMCounters'); };
  await page.evaluate(switchAccount, name);
  const once = await count();
  for (let i = 0; i < 9; i += 1) await page.evaluate(switchAccount, name);
  const ten = await count();
  const leaked = ten.nodes > once.nodes * 1.5 || ten.jsEventListeners > once.jsEventListeners * 1.5;
  if (leaked && snapshot) snapshot(await heapSnapshot(cdp));
  if (leaked) throw new Error('القشرة القديمة باقية: ' + JSON.stringify({ once, ten }));
  return { once, ten };
}
