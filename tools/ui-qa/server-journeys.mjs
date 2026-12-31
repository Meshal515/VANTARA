// رحلات حساب على خادم حقيقي (server-rig.mjs): كل خيار في الإعدادات يصل الخادم ويبقى، وكلمة مرور المالك، والبلاغ.
// node --experimental-transform-types tools/ui-qa/server-journeys.mjs [جزء من اسم الرحلة]
import { sleep } from './app-rig.mjs';
import { launchOnServer } from './server-rig.mjs';

const only = process.argv[2] ?? '';
let failed = 0;
const expect = (ok, why) => { if (!ok) throw new Error(why); };
const visibleText = (p, sel) => p.evaluate((sel) => [...document.querySelectorAll(sel)].filter((x) => x.getBoundingClientRect().width).map((x) => x.innerText).join('\n'), sel);
const back = async (p) => { await p.evaluate(() => window.__app.emit('backButton', { canGoBack: false })); await sleep(700); };
const category = async (p, name) => { await p.evaluate(() => document.querySelector('#bottomNav [data-arg="settings"]').click()); await sleep(600); await p.evaluate((n) => [...document.querySelectorAll('.sg-row, .settings-cats .setting')].find((x) => x.querySelector('strong')?.textContent.trim() === n).click(), name); await sleep(900); };
const row = async (p, name) => { await p.evaluate((n) => [...document.querySelectorAll('.setting')].filter((x) => x.getBoundingClientRect().width).find((x) => x.querySelector('strong')?.textContent.trim() === n).click(), name); await sleep(1300); };
const restart = async (p) => { await p.reload(); await p.waitForFunction(() => Boolean(document.querySelector('#home.active')), null, { timeout: 15_000 }); await sleep(2500); };
const manage = async (p) => { await category(p, 'الحساب والأمان'); await row(p, 'إدارة الخادم'); };
async function journey(name, options, run) {
  if (only && !name.includes(only)) return;
  const h = await launchOnServer(options);
  try { await h.enter(); await run(h.page, h); if (h.log.errors.length) throw new Error(`خطأ JavaScript: ${h.log.errors[0]}`); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}: ${e.message}`); }
  await h.close();
}

const SWITCH = '.page.active input[type=checkbox]';
const switches = (p) => p.evaluate((sel) => [...document.querySelectorAll(sel)].filter((x) => x.closest('label')?.getBoundingClientRect().width).map((x) => [x.closest('label').querySelector('strong').textContent, x.checked]), SWITCH);
const flip = async (p, name) => { await p.evaluate(([sel, n]) => [...document.querySelectorAll(sel)].find((x) => x.closest('label')?.querySelector('strong')?.textContent === n).click(), [SWITCH, name]); await sleep(2600); };
for (const as of ['owner', 'member']) {
  await journey(`كل خيارات الخصوصية والإشعارات تصل الخادم وتبقى بعد إعادة التشغيل (${as})`, { as }, async (p, h) => {
    const stored = () => h.db.prepare('SELECT data FROM settings WHERE user_id = ?').get(as === 'owner' ? h.ownerId : h.memberId)?.data ?? '';
    const want = new Map();
    for (const page of ['الخصوصية والأصدقاء', 'الإشعارات']) {
      await category(p, page);
      const list = await switches(p);
      expect(list.length >= 3, `${page}: ${list.length} خيارات`);
      for (const [name, was] of list) {
        await category(p, page);
        const before = stored();
        await flip(p, name);
        const now = new Map(await switches(p)).get(name);
        // «من هذا الجهاز»: محفوظ على الجهاز وحده عن قصد (lib/device-presence.js)، فلا يُنتظر على الخادم
        expect(now === !was && (name.includes('من هذا الجهاز') || stored() !== before), `«${name}» لم يتغيّر على الخادم`);
        // الإخفاء الشامل يقلب غيره: يُعاد قبل البقية
        if (name === 'الخصوصية الشاملة') { await flip(p, name); want.set(`${page}|${name}`, was); } else want.set(`${page}|${name}`, now);
      }
    }
    await restart(p);
    for (const page of ['الخصوصية والأصدقاء', 'الإشعارات']) { await category(p, page); for (const [name, on] of await switches(p)) if (want.has(`${page}|${name}`)) expect(want.get(`${page}|${name}`) === on, `«${name}» رجع بعد إعادة التشغيل`); }
  });
}

await journey('كلمة مرور المالك: اقتراح يُفتح ويُغلق بالرجوع، وتُطلب مرة على الجهاز الداخل من قبل، والخطأ يُقال ويُحسب مرة', { password: 'owner-pass-1234' }, async (p, h) => {
  await manage(p);
  await row(p, 'احمِ ملكيتك بكلمة مرور');
  expect(/تعيين كلمة مرور/.test(await visibleText(p, '#sheetBody')), 'ورقة كلمة المرور لم تفتح');
  await back(p);
  expect(!(await visibleText(p, '#sheetBody')) && /إدارة الخادم/.test(await visibleText(p, '.page.active')), 'الرجوع لم يغلق الورقة وحدها');
  await h.setOwnerPassword();
  await row(p, 'أعضاء الخادم');
  expect(/كلمة مرور المالك/.test(await visibleText(p, '.vacct')), 'لم تُطلب كلمة المرور');
  // زر الإظهار على حافة الخانة الأخرى، لا فوق ما يُكتب
  const eye = await p.evaluate(() => { const i = document.querySelector('.vacct__pw-field .vacct__input').getBoundingClientRect(); const e = document.querySelector('.vacct__pw-field button').getBoundingClientRect(); return e.right < i.left + 60; });
  expect(eye, 'زر الإظهار فوق النص');
  await back(p);
  expect(!(await visibleText(p, '.vacct')) && /حاول مجددًا/.test(await visibleText(p, '#sheetBody')), `بعد الرجوع: ${await visibleText(p, '#sheetBody')}`);
  await back(p); await sleep(1500);
  await row(p, 'أعضاء الخادم');
  const submit = async (value) => { await p.fill('.vacct__input', value); await p.click('.vacct__create'); await sleep(1500); };
  await submit('wrong-pass');
  expect(/غير صحيحة/.test(await visibleText(p, '.vacct')), 'الخطأ لم يُقل');
  expect(h.db.prepare('SELECT failed FROM account_passwords WHERE user_id = ?').get(h.ownerId).failed === 1, 'خطأ واحد حُسب أكثر من مرة');
  await submit('owner-pass-1234');
  expect(!(await visibleText(p, '.vacct')) && /سارة/.test(await visibleText(p, '#sheetBody')), 'قائمة الأعضاء لم تكمل');
  await restart(p); await manage(p);
  expect(!/احمِ ملكيتك/.test(await visibleText(p, '.page.active')), 'الاقتراح باقٍ بعد وضعها');
  await row(p, 'أعضاء الخادم');
  expect(!(await visibleText(p, '.vacct')) && /سارة/.test(await visibleText(p, '#sheetBody')), 'طُلبت مرة ثانية');
});

await journey('أبلغ عن مشكلة: عضو يكتب من الإعدادات فيصل المالك', { as: 'member' }, async (p, h) => {
  await category(p, 'المساعدة وعن التطبيق'); await row(p, 'أبلغ عن مشكلة');
  await p.fill('#sheetBody textarea', 'الفصل ما يفتح'); await p.evaluate(() => [...document.querySelectorAll('#sheetBody button')].find((b) => b.textContent === 'إرسال').click()); await sleep(2500);
  const got = h.db.prepare("SELECT user_id, actor_id, body FROM notifications WHERE kind = 'SYSTEM'").all();
  expect(got.length === 1 && got[0].user_id === h.ownerId && got[0].actor_id === h.memberId && got[0].body === 'الفصل ما يفتح', JSON.stringify(got));
});

console.log(failed ? `\n${failed} رحلة فشلت` : '\nserver-journeys: كلها نجحت');
process.exit(failed ? 1 : 0);
