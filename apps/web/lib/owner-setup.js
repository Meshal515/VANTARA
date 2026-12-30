/** يضع كلمة السر والرمز المختارين ويرجع ما تعذّر منهما. رفض الخادم يرجع `ok: false` بلا رمي، فيُفحص هو أيضًا. */
export async function applySecrets(sync, { password = null, pin = null } = {}) {
  const failed = [];
  if (password && (await sync.setPassword(password).catch(() => ({ ok: false })))?.ok === false) failed.push('كلمة السر');
  if (pin && (await sync.setPin(pin).catch(() => ({ ok: false })))?.ok === false) failed.push('الرمز');
  return failed;
}

/**
 * اختيارات المالك في معالج إنشاء الخادم: صورة الخادم، وصورته، وكلمة سره، ورمزه. كانت تُطبَّق فقط إن نجح الدخول وقت
 * الإنشاء، وتُرمى بصمت إن فشل (بلاغ 4 ديسمبر 2026: حرف «Ĥ» بدل الصورة، وحساب المالك بلا رمز). الآن:
 * - `apply` يطبّقها بعد الدخول ويقول صراحة ما تعذّر (لا يظن المالك حسابه محميًا وهو بلا رمز).
 * - `defer` يحفظها لهذا التشغيل (فيها ملف الصورة) إن تعذّر الدخول، و`take` يطبّقها عند أول دخول لحساب المالك نفسه.
 */
export function createOwnerSetup({ getSync, saveServer, resolveMediaUrl, prepareAvatar, notify }) {
  let pending = null;

  async function apply({ server, ownerSpec = null, serverAvatarFile = null }) {
    const sync = getSync();
    let finalServer = server;
    const failed = [];
    if (serverAvatarFile) {
      try {
        const prepared = await prepareAvatar(serverAvatarFile).catch(() => serverAvatarFile);
        const uploaded = await sync.uploadMedia(prepared);
        if (!uploaded?.url) throw new Error('upload_failed');
        if ((await sync.updateServerMeta({ avatarKey: uploaded.url }))?.ok === false) throw new Error('meta_refused');
        const avatarKey = resolveMediaUrl(uploaded.url, server.url);
        saveServer({ id: server.id, url: server.url, name: server.name, avatarKey, membershipStatus: 'ACTIVE' });
        finalServer = { ...server, avatarKey };
      } catch { failed.push('صورة الخادم'); }
    }
    try {
      if (ownerSpec?.avatarBlobFactory) {
        const blob = await ownerSpec.avatarBlobFactory();
        if (blob) {
          const uploaded = await sync.uploadMedia(blob);
          if (!uploaded?.url) throw new Error('upload_failed');
          sync.enqueue('profile.patch', { fields: { avatarKey: uploaded.url } });
        }
      } else if (ownerSpec?.avatarKey) {
        sync.enqueue('profile.patch', { fields: { avatarKey: ownerSpec.avatarKey } });
      }
    } catch { failed.push('صورتك'); }
    failed.push(...await applySecrets(sync, ownerSpec ?? {}));
    if (failed.length) notify({ title: `تعذّر ضبط: ${failed.join('، ')}`, body: 'اضبطها من الإعدادات؛ الخادم وحسابك يعملان.' });
    return finalServer;
  }

  return {
    apply,
    defer(entry) { pending = entry; },
    get pending() { return pending; },
    async take(server, user) {
      if (!pending || !server || pending.serverId !== server.id || pending.userId !== user?.userId) return server;
      const entry = pending;
      pending = null;
      return apply({ server, ownerSpec: entry.ownerSpec, serverAvatarFile: entry.serverAvatarFile });
    },
  };
}
