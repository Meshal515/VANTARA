// Extracted from sync.js (createSync) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { withIdentity } from '../identity.js';
import { getCachedLocalMediaUrl, isLocalMediaRef, resolveLocalMedia } from '../local-media.js';

export function createSyncLocalRead(ctx) {
  // live: emit, mirror, valuesCache

  // ───────────────────────── القراءة المحلية ─────────────────────────

  /** صف لكيان داخلي (فحص/اختبار): مراجعه تبدأ بـ`__`. */
  const INTERNAL = /^__/;

  const isInternalRow = (r) =>
    INTERNAL.test(String(r?.series_ref ?? '')) || INTERNAL.test(String(r?.chapter_key ?? '')) || INTERNAL.test(String(r?.username ?? '')) || INTERNAL.test(String(r?.user_id ?? ''));

  /** صفوف جدول من المرآة، مُرشَّحة اختياريًا. */
  /** الشاشات ترى الملفات بهويتها الأساسية مكان الفارغ؛ المرآة نفسها لا تتغير. */
  const resolveProfileMedia = (ref) => {
    if (!isLocalMediaRef(ref)) return ref;
    const cached = getCachedLocalMediaUrl(ref);
    if (cached) return cached;
    void resolveLocalMedia(ref).then((resolved) => {
      if (resolved) {
        ctx.valuesCache.delete('profiles');
        ctx.emit(['profiles']);
      }
    });
    return null;
  };

  const view = (table, value) => {
    if (table !== 'profiles' || !value) return value;
    const withId = withIdentity(value, ctx.mirror.accounts?.[value.user_id]?.username);
    if (isLocalMediaRef(withId.avatar_key) || isLocalMediaRef(withId.banner_key)) {
      return {
        ...withId,
        avatar_key: resolveProfileMedia(withId.avatar_key),
        banner_key: resolveProfileMedia(withId.banner_key),
      };
    }
    return withId;
  };

  return { isInternalRow, view };
}
