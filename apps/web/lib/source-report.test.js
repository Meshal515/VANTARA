import { describe, expect, it } from 'vitest';
import * as reports from './source-report.js';

const { _pending, outcomeOf, reportSource, reportedSourceId } = reports;

// تشخيص المصادر: إضافة مثبّتة من مستودع معرّفها «حزمة#رقم»، والخادم يقبل [a-z0-9._@-] فقط. كانت تقاريرها تُسقط كلها
describe('source reports reach the server for installed extensions', () => {
  it('an installed extension id is sent in a form the server accepts, without ambiguity', () => {
    const million = 'eu.kanade.tachiyomi.extension.all.mangamillion#8929911308540155494';
    expect(reportedSourceId(million)).toBe('eu.kanade.tachiyomi.extension.all.mangamillion.8929911308540155494');
    expect(reportedSourceId(million)).toMatch(/^[a-z0-9._@-]{1,120}$/i);
    // معرّفات الحزمة القديمة والتكملة بلا تغيير
    expect(reportedSourceId('eu.kanade.tachiyomi.extension.ar.teamx')).toBe('eu.kanade.tachiyomi.extension.ar.teamx');
    expect(reportedSourceId('eu.kanade.tachiyomi.extension.all.mangadex@en')).toBe('eu.kanade.tachiyomi.extension.all.mangadex@en');
  });

  it('the queued event carries the accepted id', () => {
    reportSource({ section: 'manga', sourceId: 'eu.kanade.tachiyomi.extension.ar.hizomanga#123', stage: 'cover', outcome: 'timeout', reason: 'timeout', ms: 6000 });
    expect(_pending().at(-1)).toMatchObject({ sourceId: 'eu.kanade.tachiyomi.extension.ar.hizomanga.123', stage: 'cover', outcome: 'timeout' });
  });
});

// تقرير الصحة الميداني 29 ديسمبر: عمود «حماية» صفر لكل المصادر لأن طلب التحقق يصل من المحرك بالعربية وبرمز ثابت
describe('outcome and reason come from the engine code, not from guessing the text', () => {
  const nativeError = (message, code) => Object.assign(new Error(message), { code });
  it('counts a verification request as a challenge and a native deadline as a timeout', () => {
    expect(outcomeOf(nativeError('الموقع يطلب تحققًا قبل الجلب', 'VERIFICATION_REQUIRED'))).toBe('challenge');
    expect(outcomeOf(nativeError('المصدر يطلب تحققًا من المتصفح', 'challenge'))).toBe('challenge');
    expect(outcomeOf(nativeError('الطلب تأخر', 'OPERATION_TIMEOUT'))).toBe('timeout');
    expect(outcomeOf(nativeError('الموقع رفض الطلب (403)', 'SITE_HTTP_403'))).toBe('error');
    expect(outcomeOf(new Error('timeout'))).toBe('timeout');
  });
  it('adds the engine code to the step, and never the message or a link', () => {
    expect(reports.reasonOf?.(nativeError('رفض https://site.example/x?token=1', 'SITE_HTTP_403'), 'search_failed')).toBe('search_failed:SITE_HTTP_403');
    expect(reports.reasonOf?.(new Error('https://site.example/secret'), 'search_failed')).toBe('search_failed');
    expect(reports.reasonOf?.(nativeError('x', 'https://site.example/a'), 'search_failed')).toBe('search_failed');
  });
});
