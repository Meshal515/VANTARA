'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { visitorProfile, nextArguments, createVisitorCommand } = require('./visitor.cjs');

test('كل زيارة مجلد جديد فارغ، ولا يُحذف إلا مجلدات الزوار، وStable لا زائر فيها', async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'visitor-test-'));
  const first = visitorProfile('debug', { argv: ['app', '--visitor'], temp });
  fs.writeFileSync(path.join(first, 'x'), 'بيانات زائر');
  fs.mkdirSync(path.join(temp, 'vantara-visitor', 'not-ours'));
  const second = visitorProfile('debug', { argv: ['app', '--visitor'], temp });
  assert.notEqual(first, second);
  assert.deepEqual(fs.readdirSync(second), []);
  for (let i = 0; fs.existsSync(first) && i < 50; i += 1) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual([fs.existsSync(first), fs.existsSync(path.join(temp, 'vantara-visitor', 'not-ours'))], [false, true]);
  assert.equal(visitorProfile('stable', { argv: ['app', '--visitor'], temp }), null);
  assert.equal(visitorProfile('debug', { argv: ['app'], temp }), null);
  fs.rmSync(temp, { recursive: true, force: true });
});

test('الدخول والرجوع إعادة فتح بالعلامة وبلاها، وبقية المعاملات كما هي', () => {
  const asked = [], app = { relaunch: (o) => asked.push(o.args), quit: () => asked.push('quit') };
  const argv = ['C:\\VANTARA.exe', '--keep'];
  const command = createVisitorCommand({ app, channel: 'debug', argv });
  assert.deepEqual(command(), { available: true, active: false });
  command({ on: true });
  assert.deepEqual(nextArguments(false, [...argv, '--visitor']), ['--keep']);
  assert.deepEqual(asked, [['--keep', '--visitor'], 'quit']);
  assert.throws(() => createVisitorCommand({ app, channel: 'stable', argv })({ on: true }), /الاختبار/);
});
