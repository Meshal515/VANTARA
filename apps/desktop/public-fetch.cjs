const { assertPublicHttpsUrl, isPrivateHost } = require('./security.cjs');

/**
 * ملف من رابط HTTPS عام (مستودعات إضافات المانجا وملفاتها)، كل قفزة تُفحص قبل أن يخرج طلبها.
 *
 * net.request لا net.fetch: مع `redirect: 'manual'` يرمي net.fetch «Redirect was cancelled» بدل أن يعيد 3xx
 * (electron#43715)، ومع 'follow' تُنفَّذ القفزات الوسيطة قبل أن نراها. وfollowRedirect يجب أن يُستدعى في الحدث نفسه فلا يتسع
 * لفحص DNS: نترك القفزة تُلغى ونبدأ طلبًا جديدًا لوجهتها.
 */
const MAX_REDIRECTS = 5;

/** نطاق 198.18/15 يعطيه الـVPN بوضع Fake-IP لكل اسم عام: ليس شبكة المستخدم. مكتوبًا في الرابط نفسه يبقى مرفوضًا. */
const privateAnswer = (address) => isPrivateHost(address) && !/^198\.1[89]\./.test(String(address));

async function checkDestination(url, resolve) {
  const target = assertPublicHttpsUrl(url);
  let answers = [];
  // خلف وكيل النظام قد لا يُحل الاسم محليًا، والوكيل يصل إليه: الفشل ليس دليلًا على وجهة خاصة
  try { answers = (await resolve(target.hostname))?.endpoints ?? []; } catch { return target; }
  if (answers.some(({ address }) => privateAnswer(address))) throw new Error('عنوان الوجهة داخل الشبكة المحلية؛ لا يُسمح بالاتصال به');
  return target;
}

/** طلب واحد بلا تتبع: `{ redirect }` أو `{ body }`. */
function once(net, url, limit, timeoutMs) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const request = net.request({ method: 'GET', url, redirect: 'manual' });
    const finish = (fn, value) => { if (settled) return; settled = true; clearTimeout(timer); fn(value); };
    const fail = (error) => { finish(reject, error); request.abort(); };
    // مهلة سكون لا مهلة كاملة: APK كبير على نت بطيء يصل ما دامت بياناته تصل
    let timer;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => fail(new Error('توقف الموقع عن الإرسال')), timeoutMs); };
    alive();
    request.on('redirect', (_status, _method, next) => finish(resolve, { redirect: next }));
    request.on('response', (response) => {
      if (response.statusCode < 200 || response.statusCode >= 300) return fail(Object.assign(new Error(`تعذر الوصول (HTTP ${response.statusCode})`), { status: response.statusCode }));
      const declared = Number([response.headers?.['content-length']].flat()[0]);
      const tooBig = () => fail(new Error('الملف أكبر من الحد المسموح'));
      if (declared > limit) return tooBig();
      const parts = []; let size = 0;
      response.on('data', (chunk) => { alive(); size += chunk.length; if (size > limit) return tooBig(); parts.push(chunk); });
      response.on('end', () => finish(resolve, { body: Buffer.concat(parts) }));
      response.on('aborted', () => fail(new Error('انقطع التنزيل قبل اكتماله')));
      response.on('error', fail);
    });
    // بعد قفزة لم نتبعها يصل «Redirect was cancelled»: حُسم الطلب قبله
    request.on('error', (error) => finish(reject, error));
    request.end();
  });
}

async function fetchPublicBytes(url, limit, { net, resolve = (host) => net.resolveHost(host), timeoutMs = 45_000 }) {
  let current = String(url);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const target = await checkDestination(current, resolve);
    const result = await once(net, target.href, limit, timeoutMs);
    if (result.body) return result.body;
    current = new URL(result.redirect, target).href;
  }
  throw new Error('تحويلات الموقع أكثر من الحد');
}

module.exports = { fetchPublicBytes };
