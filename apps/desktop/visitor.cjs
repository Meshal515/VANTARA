'use strict';
/**
 * «وضع أول زائر» (المالك، 1 يناير 2027): ويندوز كأنه ثُبّت الآن، في نسخة Debug وحدها.
 *
 * كل بيانات التطبيق تحت userData. الزائر يأخذ مجلدًا جديدًا في المؤقت مع كل فتح، فلا يُقرأ ولا يُلمس مجلد صاحب الجهاز،
 * ومجلدات الزوار السابقين تُحذف باسمها وحدها.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FLAG = '--visitor';
const OURS = /^visitor-[0-9a-f]{12}$/;
const isVisitor = (channel, argv = process.argv) => channel === 'debug' && argv.includes(FLAG);

/** مجلد الزائر لهذا الفتح، أو null في التشغيل العادي. */
function visitorProfile(channel, { argv = process.argv, temp = os.tmpdir() } = {}) {
  if (!isVisitor(channel, argv)) return null;
  const home = path.join(temp, 'vantara-visitor');
  fs.mkdirSync(home, { recursive: true });
  for (const name of fs.readdirSync(home)) if (OURS.test(name)) fs.rm(path.join(home, name), { recursive: true, force: true }, () => {});
  const mine = path.join(home, `visitor-${crypto.randomBytes(6).toString('hex')}`);
  fs.mkdirSync(mine);
  return mine;
}

/** معاملات الفتح القادم: الزائر بعلامته، والعودة بلا علامة. */
const nextArguments = (on, argv = process.argv) => [...argv.slice(1).filter((arg) => arg !== FLAG), ...(on ? [FLAG] : [])];

/** أمر الواجهة: بلا `on` يقول الحال، ومعها يعيد فتح التطبيق بالوضع المطلوب. */
function createVisitorCommand({ app, channel, argv = process.argv }) {
  return ({ on } = {}) => {
    if (typeof on !== 'boolean') return { available: channel === 'debug', active: isVisitor(channel, argv) };
    if (channel !== 'debug') throw new Error('وضع الزائر في نسخة الاختبار وحدها');
    app.relaunch({ args: nextArguments(on, argv) });
    app.quit();
    return { available: true, active: on };
  };
}

module.exports = { FLAG, isVisitor, visitorProfile, nextArguments, createVisitorCommand };
