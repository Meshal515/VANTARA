// Extracted from sync.js (createSync) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { withIdentity } from '../identity.js';

export function createSyncLocalRead(ctx) {
  // live: mirror

  // ───────────────────────── القراءة المحلية ─────────────────────────

  /** صف لكيان داخلي (فحص/اختبار): مراجعه تبدأ بـ`__`. */
  const INTERNAL = /^__/;

  const isInternalRow = (r) =>
    INTERNAL.test(String(r?.series_ref ?? '')) || INTERNAL.test(String(r?.chapter_key ?? '')) || INTERNAL.test(String(r?.username ?? '')) || INTERNAL.test(String(r?.user_id ?? ''));

  /** صفوف جدول من المرآة، مُرشَّحة اختياريًا. */
  /** الشاشات ترى الملفات بهويتها الأساسية مكان الفارغ؛ المرآة نفسها لا تتغير. */
  const view = (table, value) => {
    if (table !== 'profiles' || !value) return value;
    return withIdentity(value, ctx.mirror.accounts?.[value.user_id]?.username);
  };

  return { isInternalRow, view };
}
