import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { createExitGuard } from './back-exit.js';

it('leaving the app from its root takes two back presses inside the window', () => {
  let t = 1000;
  const notify = vi.fn();
  const press = createExitGuard({ notify, now: () => t });
  expect(press()).toBe(false);
  expect(notify).toHaveBeenCalledTimes(1);
  t += 1500;
  expect(press()).toBe(true);
  t += 5000; // انتهت المهلة: ضغطة جديدة تنبّه من جديد
  expect(press()).toBe(false);
  expect(notify).toHaveBeenCalledTimes(2);
});

it('the Android back button never exits from the home root without the guard', () => {
  const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const body = app.slice(app.indexOf('function attachBackButton()'), app.indexOf('async function enterLocalAccountAndGoHome'));
  expect(body).toContain("if (confirmExit()) void app.exitApp?.();");
});

// لوحة الرمز الحقيقية مع معالج زر الرجوع الحقيقي من app.js (كان المحدد ‎.pin والصنف vpin: الرجوع يمشي تحت اللوحة وهي باقية)
it('the Android back button closes the PIN pad on top, and never lifts an account lock', async () => {
  const { parseHTML } = await import('linkedom');
  const { window } = parseHTML('<html><body></body></html>');
  vi.stubGlobal('document', window.document);
  vi.stubGlobal('requestAnimationFrame', (fn) => setTimeout(fn, 0));
  vi.stubGlobal('KeyboardEvent', class extends window.Event { constructor(type, init) { super(type, init); this.key = init.key; } });
  vi.useFakeTimers();
  try {
    const { pinPad } = await import('../screens/pin-pad.js');
    const { backFromUpdatePanel, openUpdatePanel } = await import('./update-panel.js');
    const source = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
    const part = (from, to) => source.slice(source.indexOf(from), source.indexOf(to));
    const back = vi.fn(() => true), exitApp = vi.fn(); let press;
    const plugin = { addListener: (_name, fn) => { press = fn; }, exitApp };
    new Function('document', 'KeyboardEvent', 'globalThis', 'createExitGuard', 'showToast', 'state', 'GATE_ROUTE_NAMES', 'stepBackInSwitchPath', 'go', 'backFromUpdatePanel',
      `${part('function dismissOpenGateModal()', '/**\n * الخطوة الواحدة للخلف')}\n${part('function attachBackButton()', 'async function enterLocalAccountAndGoHome')}\nattachBackButton();`)(
      window.document, globalThis.KeyboardEvent, { Capacitor: { Plugins: { App: plugin } } }, createExitGuard, () => {}, { back, route: { name: 'home' } }, new Set(), () => false, () => {}, backFromUpdatePanel);
    const pads = () => window.document.querySelectorAll('.vpin').length;

    // بانل التحديث فوق كل شيء: الرجوع يغلقه وحده ولا يحرّك ما تحته
    openUpdatePanel({ version: '9', start: () => {}, doc: window.document }); vi.advanceTimersByTime(400);
    press(); vi.advanceTimersByTime(400);
    expect([window.document.querySelectorAll('.vup').length, back.mock.calls.length, exitApp.mock.calls.length]).toEqual([0, 0, 0]);

    const onCancel = vi.fn();
    pinPad({ mode: 'create', title: 'رمز', submit: async () => ({ ok: true }), onCancel });
    press(); vi.advanceTimersByTime(400);
    expect([pads(), onCancel.mock.calls.length, back.mock.calls.length]).toEqual([0, 1, 0]);

    const onSwitch = vi.fn();
    pinPad({ mode: 'enter', digits: 4, solid: true, title: 'قفل', cancelLabel: 'تبديل الحساب', submit: async () => ({ ok: true }), onCancel: onSwitch });
    press(); vi.advanceTimersByTime(400);
    expect([pads(), onSwitch.mock.calls.length, exitApp.mock.calls.length, back.mock.calls.length]).toEqual([1, 0, 0, 0]);
    press();
    expect(exitApp).toHaveBeenCalledTimes(1);
  } finally { vi.useRealTimers(); vi.unstubAllGlobals(); }
});

// «انتهت عضويتك» صفحة كاملة بصنف النوافذ نفسه: زر الرجوع كان يحسبها نافذة فيحذفها وتبقى شاشة سوداء بلا شيء
it('the Android back button on «your membership ended» steps back; it never deletes the page', async () => {
  const { parseHTML } = await import('linkedom');
  const { window } = parseHTML('<html><body><div id="root"></div></body></html>');
  vi.stubGlobal('document', window.document);
  try {
    const { screenSafeExit } = await import('../screens/safe-exit.js');
    screenSafeExit({ mount: (node) => window.document.querySelector('#root').append(node), serverName: 'العيال' });
    const source = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
    const body = source.slice(source.indexOf('function dismissOpenGateModal()'), source.indexOf('/**\n * الخطوة الواحدة للخلف'));
    const handled = new Function('document', `${body}\nreturn dismissOpenGateModal();`)(window.document);
    expect(handled).toBe(false);
    expect(window.document.querySelector('main.vacct')?.textContent).toContain('انتهت عضويتك');
  } finally { vi.unstubAllGlobals(); }
});
