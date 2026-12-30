/** رجعت بعد غياب وفيه عدة إشعارات: تنبيه واحد لا كومة تغطي رأس الرئيسية (تقرير المقيّم، 31 ديسمبر 2026). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { digestNotifications } from './notifications.js';

let document;
beforeEach(() => {
  vi.useFakeTimers();
  ({ document } = parseHTML('<html><body></body></html>'));
  vi.stubGlobal('document', document);
  vi.stubGlobal('requestAnimationFrame', (fn) => { fn(); return 1; });
  vi.resetModules();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it('ملخص بعدده، والأحدث أولًا، وبلا تكرار الاسم', () => {
  const told = ['فهد رشّح لك', 'نورة', 'نورة', 'فهد · 2 رسائل', 'سارة'].map((title) => ({ title }));
  expect(digestNotifications(told)).toEqual({ title: '5 إشعارات جديدة', body: 'سارة · فهد · 2 رسائل · نورة وغيرها' });
  expect(digestNotifications(told.slice(0, 2))).toEqual({ title: 'إشعاران جديدان', body: 'نورة · فهد رشّح لك' });
  expect(digestNotifications(Array.from({ length: 12 }, () => told[0])).title).toBe('12 إشعارًا جديدًا');
});

it('تنبيه واحد في كل وقت: الجديد يدخل والقديم يتلاشى مكانه', async () => {
  const { showToast } = await import('./toast.js');
  const live = () => [...document.querySelectorAll('.toast')].filter((n) => !n.classList.contains('toast--out')).map((n) => n.querySelector('.toast__title').textContent);
  showToast({ title: 'الأول' }); showToast({ title: 'الثاني' }); showToast({ title: 'الثالث' });
  expect(live()).toEqual(['الثالث']);
  vi.advanceTimersByTime(500);
  expect(document.querySelectorAll('.toast')).toHaveLength(1);
  vi.advanceTimersByTime(6000);
  expect(document.querySelectorAll('.toast')).toHaveLength(0);
});
