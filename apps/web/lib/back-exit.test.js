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
