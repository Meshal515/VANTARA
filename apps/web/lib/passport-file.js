/**
 * ملف VANTARA Passport إلى الجهاز: طريق واحد لكل الشاشات (الإعدادات، الخروج الآمن، نقل الحساب).
 *
 * «حُفظ» يعني ملفًا دائمًا يجده المستخدم بعد إعادة تشغيل الجهاز، قُرئ من التخزين وطابقت بصمته ما كُتب:
 * - Android: منتقي النظام (ACTION_CREATE_DOCUMENT)، كتابة على قطع، ثم قراءة ومطابقة (SystemUiPlugin).
 * - Windows: نافذة «حفظ باسم»، ثم قراءة ومطابقة (main.cjs: save-text-file).
 * - المتصفح: تنزيل لا يمكن التحقق منه؛ النتيجة «downloaded» وتقول ذلك صراحة.
 * المشاركة طريق آخر منفصل («share_opened»): فتح لوح المشاركة ليس حفظًا.
 */
import { MAX_BYTES } from './backup.js';

const CHUNK_CHARS = 256 * 1024;

async function sha256Hex(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const tooLarge = () => Object.assign(new Error(`النسخة أكبر من ${MAX_BYTES / 1024 / 1024}MB`), { code: 'TOO_LARGE' });

/**
 * يحفظ نصًّا في ملف دائم. يرجع `{ status: 'saved' | 'downloaded' | 'cancelled', bytes, name?, location? }` أو يرمي برسالة
 * عربية. `platform` و`native` و`desktop` قابلة للحقن في الاختبار.
 */
export async function savePassportFile({ name, content, mime = 'application/json' }, {
  native = globalThis.Capacitor?.Plugins?.SystemUi,
  isAndroid = globalThis.Capacitor?.getPlatform?.() === 'android',
  desktop = globalThis.VantaraDesktop,
  download = browserDownload,
} = {}) {
  const bytes = new TextEncoder().encode(content);
  if (bytes.length > MAX_BYTES) throw tooLarge();
  const sha256 = await sha256Hex(bytes);

  if (isAndroid && native?.createDocument) {
    let token;
    try {
      ({ token } = await native.createDocument({ name, mime }));
    } catch (error) {
      if (error?.code === 'CANCELLED' || /cancel|أُلغي/i.test(String(error?.message ?? ''))) return { status: 'cancelled' };
      throw error;
    }
    try {
      for (let i = 0; i < content.length; i += CHUNK_CHARS) await native.writeDocument({ token, text: content.slice(i, i + CHUNK_CHARS) });
      const out = await native.finishDocument({ token, sha256, bytes: bytes.length });
      if (out?.status !== 'saved') throw Object.assign(new Error('حُفظ الملف لكنه لا يطابق النسخة؛ احفظه مرة أخرى'), { code: 'VERIFY_FAILED' });
      return { status: 'saved', bytes: out.bytes, name: out.name ?? name, location: out.uri ?? null };
    } catch (error) {
      await native.abortDocument?.({ token }).catch(() => {});
      throw error;
    }
  }

  if (typeof desktop?.saveTextFile === 'function') {
    const out = await desktop.saveTextFile({ name, text: content, sha256 });
    if (out?.status === 'cancelled') return { status: 'cancelled' };
    if (out?.status !== 'saved') throw Object.assign(new Error('تعذّر حفظ الملف أو لم يطابق النسخة؛ احفظه مرة أخرى'), { code: 'VERIFY_FAILED' });
    return { status: 'saved', bytes: out.bytes, name, location: out.location ?? null };
  }

  download(name, content, mime);
  return { status: 'downloaded', bytes: bytes.length, name };
}

/** مشاركة الملف مع تطبيق آخر (Android). ليست حفظًا. */
export async function sharePassportFile({ name, content, title, mime = 'application/json' }, { native = globalThis.Capacitor?.Plugins?.SystemUi } = {}) {
  if (new TextEncoder().encode(content).length > MAX_BYTES) throw tooLarge();
  if (!native?.shareFile) throw Object.assign(new Error('المشاركة غير متاحة على هذا الجهاز'), { code: 'UNSUPPORTED' });
  await native.shareFile({ name, text: content, mime, title });
  return { status: 'share_opened' };
}

/** وصف عربي صادق لنتيجة الحفظ يعرضه التطبيق. */
export function describeSave(result) {
  if (result.status === 'saved') return `حُفظت النسخة وتحققنا منها${result.name ? `: «${result.name}»` : ''}`;
  if (result.status === 'downloaded') return 'نزّل المتصفح الملف؛ تأكد من وجوده في مجلد التنزيلات';
  if (result.status === 'cancelled') return 'أُلغي الحفظ؛ لم يُحفظ أي ملف';
  if (result.status === 'share_opened') return 'فُتحت نافذة المشاركة؛ النسخة تُحفظ فقط إن اخترت تطبيقًا يحفظها';
  return 'لم يُحفظ الملف';
}

function browserDownload(name, content, mime) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
