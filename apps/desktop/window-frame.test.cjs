'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { frameOptions, frameArguments, createWindowControl } = require('./window-frame.cjs');

function fakeWindow() {
  const on = {}, w = { max: false, full: false, bounds: { x: 100, y: 50, width: 1000, height: 700 }, did: [] };
  return Object.assign(w, {
    on: (n, f) => { on[n] = f; }, isMaximized: () => w.max, isFullScreen: () => w.full, isDestroyed: () => false, getBounds: () => ({ ...w.bounds }),
    maximize() { w.max = true; w.bounds = { x: 0, y: 0, width: 2000, height: 1000 }; on.maximize?.(); }, unmaximize() { w.max = false; w.bounds = { x: 100, y: 50, width: 1000, height: 700 }; on.unmaximize?.(); },
    minimize: () => w.did.push('minimize'), close: () => w.did.push('close'), setPosition: (x, y) => { w.bounds.x = x; w.bounds.y = y; },
  });
}

test('ويندوز وحده بلا حافة، والواجهة تُبلَّغ بذلك', () => {
  assert.deepEqual([frameOptions('win32'), frameOptions('darwin'), frameArguments('win32'), frameArguments('linux')], [{ titleBarStyle: 'hidden' }, {}, ['--vantara-frame=own'], []]);
});

test('الأزرار الثلاثة تعمل وتعلن الحال، وأمر غير معروف يُرفض', () => {
  const window = fakeWindow(), said = [], go = createWindowControl({ window, screen: {}, publish: (e) => said.push(e) });
  go({ action: 'minimize' }); go({ action: 'maximize' }); assert.equal(window.max, true);
  go({ action: 'maximize' }); assert.equal(window.max, false);
  go({ action: 'close' });
  assert.deepEqual(window.did, ['minimize', 'close']);
  assert.deepEqual(said.map((e) => [e.type, e.maximized]), [['window/state', true], ['window/state', false]]);
  assert.throws(() => go({ action: 'constructor' }), /غير معروف/);
  assert.throws(() => go(), /غير معروف/);
});

test('السحب من طبقة المشغّل: النافذة تتبع المؤشر، والمكبّرة تعود إلى مقاسها تحته، وتقف حين يُرفع', () => {
  const window = fakeWindow(), cursor = { x: 300, y: 60 }; let tick = null;
  const timers = { setInterval: (f) => { tick = f; return 1; }, clearInterval: () => { tick = null; } };
  const go = createWindowControl({ window, screen: { getCursorScreenPoint: () => ({ ...cursor }) }, timers });
  go({ action: 'drag-start' }); cursor.x = 302; tick(); assert.deepEqual([window.bounds.x, window.bounds.y], [100, 50], 'رعشة اليد ليست سحبًا');
  cursor.x = 350; cursor.y = 90; tick(); assert.deepEqual([window.bounds.x, window.bounds.y], [150, 80]);
  go({ action: 'drag-end' }); assert.equal(tick, null);
  window.maximize(); cursor.x = 1000; cursor.y = 10; go({ action: 'drag-start' }); cursor.y = 60; tick();
  assert.deepEqual([window.max, window.bounds.x, window.bounds.width], [false, 500, 1000], 'المؤشر في منتصفها كما كان');
  go({ action: 'drag-end' }); window.full = true; go({ action: 'drag-start' }); assert.equal(tick, null);
});

test('F11 على ويندوز: الحدث يسبق الحالة، والأزرار تعرف الجديد', () => {
  const window = fakeWindow(), said = []; const on = {}; window.on = (n, f) => { on[n] = f; };
  createWindowControl({ window, screen: {}, publish: (e) => said.push(e) });
  on['enter-full-screen'](); window.full = true; on['leave-full-screen'](); window.full = false;
  assert.deepEqual(said.map((e) => e.fullscreen), [true, false]);
});
