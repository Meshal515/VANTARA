/**
 * «أبلغ عن مشكلة» (30 ديسمبر 2026): الورقة الحقيقية من الإعدادات بحساب محلي (المسودة تبقى، والأزرار تُفتح بالكتابة)، ثم الورقة
 * نفسها بخادم بديل داخل WebView: «محفوظ» قبل الإقرار و«أُرسل» بعده. الوصول إلى المالك يثبته problem-report.test.js على الخادم.
 * دوال `page.evaluate`: يستعملها المحاكي (run.mjs) والحزام (ui-qa/app-journeys.mjs).
 */
export async function reportFromSettings() {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const find = (sel, text) => [...document.querySelectorAll(sel)].find((b) => b.textContent.includes(text));
  const open = async () => { [...document.querySelectorAll('.setting')].find((b) => b.querySelector('strong')?.textContent === 'أبلغ عن مشكلة').click(); await wait(500); return document.querySelector('#sheetBody textarea'); };
  document.querySelector('#bottomNav [data-arg="settings"]').click();
  await wait(700);
  find('.sg-row, .settings-cats .setting', 'المساعدة').click();
  await wait(900);
  const seen = (n) => { const r = n.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.width > 0 && r.height > 0 && (top === n || n.contains(top)); };
  let note = await open();
  const copy = () => find('#sheetBody button', 'نسخ');
  const empty = { seen: seen(note) && seen(copy()), disabled: copy().disabled, line: document.querySelector('#sheetBody .an-note').textContent };
  note.value = 'الفصل ما يفتح';
  note.dispatchEvent(new Event('input', { bubbles: true }));
  const typed = copy().disabled;
  document.querySelector('#sheet').click();
  await wait(500);
  note = await open();
  const kept = note.value;
  document.querySelector('#sheet').click();
  return { empty, typedDisabled: typed, kept };
}

export async function reportToServer() {
  const { openReport } = await import('/v35/problem-report.js');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const host = document.createElement('div');
  const said = [], listeners = new Set(), sent = [];
  let state = 'pending';
  const sync = { serverId: 'journey', user: { userId: 'journey' }, supports: () => true, health: () => ({}), opState: () => state, onChange: (f) => { listeners.add(f); return () => listeners.delete(f); }, enqueue: (kind, payload) => { sent.push({ kind, payload }); return 'op'; } };
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  openReport({ sync, el, screen: 'صفحة العمل: X', toast: (t) => said.push(t), closeSheet: () => host.replaceChildren(), openSheet: (build) => build(host) });
  const button = [...host.querySelectorAll('button')].find((b) => b.textContent === 'إرسال');
  const before = button.disabled;
  const note = host.querySelector('textarea');
  note.value = 'نص';
  note.dispatchEvent(new Event('input'));
  button.click();
  await wait(6500);
  const waiting = [...said];
  state = 'committed';
  for (const f of [...listeners]) f();
  return { before, waiting, after: said, sent };
}

export function judgeReport(local, server) {
  if (!local.empty.seen || !local.empty.disabled || !local.empty.line.includes('محلي') || local.typedDisabled || local.kept !== 'الفصل ما يفتح') throw new Error('الحساب المحلي: ' + JSON.stringify(local));
  if (!server.before || server.sent.length !== 1 || server.sent[0].kind !== 'report.send' || server.waiting.join() !== 'محفوظ وسيُرسل عند الاتصال' || server.after.at(-1) !== 'أُرسل لمالك الخادم') throw new Error('مع خادم: ' + JSON.stringify(server));
}
