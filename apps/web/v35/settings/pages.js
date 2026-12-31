/**
 * صفحات الإعدادات: ما فيها، وأين. كل فعل في صفحة واحدة (pages.test.js يمر على الصفحات كلها ويفشل إن تكرر)، وكل صفحة أسطر
 * قليلة بقيمها (rows.js). ما يخص الخادم كله في «إدارة الخادم»، وحماية الحساب كلها في «الحساب والأمان».
 */
import { createRows } from './rows.js';
import { aboutHead, accountHead, alertsHead, storageHead, syncHead } from './heads.js';
import { friendMirror } from './overview.js';
import { ART_CREDIT } from '../live-preview/art-credit.js';
import { mirrorOf } from './own-art.js';
import { renderServer } from './server-page.js';
import { renderTrust } from './trust-page.js';

/** ما يراه الأصدقاء: كل واحد مفتاحه في إعدادات الحساب وافتراضيه. */
const SHARES = Object.freeze([
  ['shareCurrent', 'ما تتابعه الآن'], ['showRecentViews', 'آخر المشاهدات'], ['shareLibrary', 'المكتبة'], ['shareFavorites', 'المفضلة'], ['shareReadLater', 'لاحقًا'], ['shareCollections', 'المجموعات'],
  ['shareTop', 'أفضل 5'], ['shareActivity', 'النشاط والتقييمات'], ['shareCompletions', 'إنهاء الفصول والحلقات'], ['shareInsights', 'إحصائيات المتابعة', false],
]);
const INSIGHTS = Object.freeze([['shareInsightTime', 'مدة المتابعة'], ['shareInsightProgress', 'التقدم']]);
const shared = (p, [key, , fallback = true]) => (fallback ? p[key] !== false : p[key] === true);

export function createSettingsPages(ctx) {
  const { el, glyph, sync, toast, deps } = ctx;
  const again = () => ctx.renderSettings();

  const PAGES = {
    // ───── الأصدقاء والخصوصية ─────
    privacy(body, { group, row, toggle }) {
      const p = ctx.mySettings(), all = p.privateAll === true;
      const set = (fields) => { ctx.setMySettings(fields); again(); };
      const mine = sync.rows('profiles', (x) => x.user_id === ctx.me())[0];
      const name = mine?.display_name || sync.user?.displayName || sync.user?.username || 'أنت';
      body.append(friendMirror({ el, privacy: p, name, avatar: ctx.avatarNode({ avatarKey: mine?.avatar_key ?? sync.user?.avatarKey, displayName: name }, 52), mine: mirrorOf({ views: ctx.myViews(), library: sync.rows('library', (r) => r.user_id === ctx.me() && !r.removed), collections: sync.rows('collections', (r) => r.user_id === ctx.me()), works: sync.rows('works') }) }));
      const on = SHARES.filter((s) => shared(p, s)).length;
      group(null, [
        toggle('أخفِ كل شيء', all, (v) => set({ privateAll: v }), { about: 'الخصوصية الشاملة: تخفي نشاطك وقوائمك ومكتبتك، وتحفظ اختياراتك' }),
        all ? null : row('ما يراه أصدقاؤك', { value: on === SHARES.length ? 'كل شيء' : on ? `${on} من ${SHARES.length}` : 'لا شيء', run: openShares, about: SHARES.map((s) => s[1]).join(' ') }),
      ], { scope: 'account' });
      group(null, [
        toggle('شارك نشاطي من هذا الجهاز', ctx.devicePresenceOn(), (v) => { if (!ctx.setDevicePresence(v)) toast('الجهاز رفض الحفظ، فلم يتغيّر شيء.'); ctx.tellDiscord(); again(); }, { about: 'متصل وما تتابعه حين تستعمل هذا الجهاز' }),
      ], { scope: 'device' });
      group(null, [toggle('اعرض لي ما يقرؤه أصدقائي', p.feedReading !== 'hide', (v) => set({ feedReading: v ? 'show' : 'hide' }), { about: 'في آخر ما صار، يخصك وحدك' })], { scope: 'account' });
      if (ctx.discordAvailable()) {
        const d = ctx.readDiscord();
        const save = (change) => { if (!ctx.writeDiscord(change)) toast('الجهاز رفض الحفظ، فلم يتغيّر شيء.'); ctx.tellDiscord(); again(); };
        group('Discord', [
          toggle('اعرض نشاطي هناك', d.on, (v) => save({ on: v }), { about: 'Discord: ما تشاهده أو تقرؤه يظهر في ملفك. يحتاج التطبيق مفتوحًا' }),
          d.on ? toggle('مع اسم العمل وغلافه', d.titles, (v) => save({ titles: v })) : null,
        ], { scope: 'device' });
      }
    },

    // ───── الإشعارات ─────
    alerts(body, { group, row, toggle }) {
      const api = deps.settings;
      if (!api) return void body.append(el('p', 'settings-empty', 'الإشعارات تُضبط في تطبيق أندرويد وويندوز.'));
      const now = api.popups(), phone = api.phone?.() ?? null, native = Boolean(phone?.native && !sync.localMode);
      const save = (change) => { api.setPopups({ ...api.popups(), ...change }); again(); };
      const kinds = Object.keys(api.labels).filter((k) => !sync.localMode || k === 'NEW_UNIT'), on = kinds.filter((k) => now.kinds[k] !== false).length;
      body.append(alertsHead({ el, popups: now, phone: native, pic: ctx.art()('anime', 'wide') }));
      group(null, [
        native ? toggle('على الجوال', now.phone, (v) => { save({ phone: v }); if (v) void phone.requestPermission(); }, { about: 'إشعارات تصل والتطبيق مقفل، خلال ربع ساعة' }) : null,
        native && now.phone ? toggle('المحتوى على شاشة القفل', now.lockPreview, (v) => save({ lockPreview: v }), { about: 'مطفأ: رسالة جديدة بلا اسم ولا نص' }) : null,
        toggle('داخل التطبيق', now.enabled, (v) => save({ enabled: v }), { about: 'التنبيهات المنبثقة والتطبيق مفتوح' }),
        row('الأنواع', { value: on === kinds.length ? 'كلها' : on ? `${on} من ${kinds.length}` : 'لا شيء', run: () => openKinds(kinds), about: kinds.map((k) => api.labels[k]).join(' ') }),
        native ? row('الصوت والاهتزاز', { run: () => phone.openSettings(), about: 'من إعدادات الجوال' }) : null,
      ], { scope: 'account' });
    },

    // ───── المحتوى ─────
    content(body, { group, row }) {
      group(null, [
        row('الإضافات والمصادر', { run: () => ctx.openAddons(), about: 'مستودعات Stremio CloudStream Aniyomi مصادر المانجا' }),
        row('الكتالوجات', { run: () => ctx.openSettingsPane('myHome'), about: 'أضف كتالوجًا قائمة تصنيف إلى الرئيسية رئيسيتي' }),
        row('التحميلات', { run: () => ctx.openDownloads(), about: 'الحلقات والأفلام والفصول المحمّلة' }),
        ctx.hasStorage() ? row('المساحة', { run: () => ctx.openSettingsPane('storage'), about: 'التخزين وحذف المؤقت' }) : null,
      ]);
      if (!ctx.hasStorage()) body.append(storageHead({ el }));
    },
    storage(body) { ctx.mountStorage(body); },

    // ───── القراءة ─────
    read(body, { group, row, toggle, choice }) { ctx.renderReading(body, { group, row, toggle, choice }); },

    // ───── الحساب والأمان ─────
    accounts(body, { group, row, toggle }) {
      const local = Boolean(sync.localMode), mine = sync.rows('profiles', (x) => x.user_id === ctx.me())[0];
      const name = mine?.display_name || sync.user?.displayName || sync.user?.username || 'حسابي', digits = sync.user?.pinDigits, password = Boolean(sync.user?.hasPassword);
      body.append(accountHead({ el, name, handle: local ? 'حساب محلي على هذا الجهاز' : sync.user?.username ? `@${sync.user.username}` : 'ملفّك الشخصي', avatar: ctx.avatarNode({ avatarKey: mine?.avatar_key ?? sync.user?.avatarKey, displayName: name }, 76), server: local ? null : ctx.serverName(), open: () => ctx.openProfile(ctx.me()) }));
      group('حماية حسابك', [
        !local && sync.setPassword ? row('كلمة المرور', { value: password ? 'مفعّلة' : 'بلا', tone: password ? null : 'warn', run: ctx.openPasswordSheet, about: 'تحمي ملكية الحساب والأجهزة الجديدة' }) : null,
        sync.setPin ? row('رمز PIN', { value: digits ? `${digits} أرقام` : 'بلا', tone: digits || (!local && password) ? null : 'warn', run: digits ? ctx.managePin : ctx.createPin, about: 'قفل عند فتح الحساب' }) : null,
        // للمالك مكانها «إدارة الخادم»
        !local && sync.listTrust && !ctx.owner() ? row('من يساعدك على الاسترداد', { run: () => ctx.openSettingsPane('trust'), about: 'الاسترداد والثقة VANTARA Trust رمز استرداد' }) : null,
      ], { scope: 'account' });
      const quick = !local && sync.user?.userId ? ctx.quickAccount() : null;
      group('حساباتك', [
        row('بدّل الحساب', { run: ctx.confirmSwitchAccount, about: 'الحسابات المحلية وحسابات الخادم' }),
        deps.openServersGate ? row('الخوادم', { run: () => deps.openServersGate(), about: 'انضم إلى خادم أو أنشئ خادمك أو بدّله' }) : null,
        quick ? toggle('في التبديل السريع', quick.on, (v) => { quick.set(v); again(); }, { about: 'تبديل بين حساباتي' }) : null,
      ], { scope: 'device' });
      group('الخروج', [
        deps.signOutAccount ? row('اخرج من الحساب', { run: () => deps.signOutAccount() }) : null,
        !local && deps.exitServer ? row('اخرج من الخادم', { run: ctx.confirmExitServer }) : null,
        !local && sync.deleteAccount ? row('احذف الحساب', { danger: true, run: ctx.confirmDeleteAccount }) : null,
      ]);
    },
    trust(body) {
      if (sync.localMode || !sync.listTrust) return void body.append(el('p', 'settings-empty', 'متاحة داخل الخوادم فقط.'));
      renderTrust(body, ctx);
    },

    // ───── إدارة الخادم ─────
    serverManage(body, kit) {
      if (!ctx.owner()) return void body.append(el('p', 'settings-empty', 'إدارة الخادم لمالكه وحده.'));
      renderServer(body, kit, ctx);
    },

    // ───── المزامنة والنسخ ─────
    sync(body, { group, row }) {
      const api = deps.settings;
      if (!sync.localMode && api) {
        const health = api.health(), bad = health.state !== 'ok' && health.state !== 'syncing';
        body.append(syncHead({ el, glyph, message: health.message, when: health.lastSyncAt ? api.ago(health.lastSyncAt) : null, bad, run: async () => {
          toast('جارٍ المزامنة…');
          await api.syncNow().catch(() => {});
          // كتابة وصلت ليست مرآة كاملة مؤكدة: تُقال الحال كما هي
          const after = api.health();
          toast(after.state === 'ok' ? 'اكتملت المزامنة' : after.message);
          again();
        } }));
        // رمز بلا معلومات حساب: فشل الاسترداد يُعرف سببه
        if (bad && ctx.diagnostics()) group(null, [row('رمز التشخيص', { value: health.lastError?.code || (health.lastError?.status ? `HTTP ${health.lastError.status}` : 'غير محدد'), tone: 'warn' })]);
      }
      group('حسابات أخرى', ctx.linkRows?.(row) ?? []);
      if (sync.signedIn || sync.localMode) {
        group('نسختي', [
          row('احفظها في ملف', { run: ctx.openExportPassportSheet, about: 'تصدير VANTARA Passport نسخة احتياطية مكتبتك وتقدمك وإعداداتك' }),
          row('استعد من ملف', { run: ctx.openRestoreSheet, about: 'استعادة نسخة احتياطية' }),
        ]);
        body.append(el('p', 'settings-note', 'مكتبتك وتقدمك وقوائمك في ملف عندك، بلا كلمة مرورك. تستعيده ولو تغيّر الخادم.'));
      }
      // للمالك مكانها «إدارة الخادم»؛ وهذا لمن بقي عنده إخفاء محلي قديم
      if (!ctx.owner() && ctx.hiddenCount()) group(null, [row('أعمال أخفيتها', { value: String(ctx.hiddenCount()), run: ctx.openHiddenArchive })]);
    },

    // ───── المساعدة ─────
    about(body, { group, row }) {
      body.append(aboutHead({ el, version: ctx.version(), channel: ctx.debugBuild() ? 'Debug' : null, pic: ctx.art()('cinema', 'wide') }));
      const up = ctx.updateCheck();
      group(null, [
        row('أبلغ عن مشكلة', { run: ctx.openReport }),
        row('ما الجديد', { run: ctx.openWhatsNew }),
        up ? row('ابحث عن تحديث', { value: up.value, run: up.run, about: 'تحديث التطبيق الإصدار' }) : row('الإصدار', { value: ctx.version() }),
        ctx.hasAdvanced() ? row('المتقدم', { run: () => ctx.openSettingsPane('advanced'), about: 'أدوات الفحص Debug' }) : null,
      ]);
      // شرط رخصة الرسوم: الرسام والرخصة داخل التطبيق. مكانها هنا لا تحت المعاينة (المالك، 30 ديسمبر 2026)
      group(null, [row('رسوم المعاينة', { run: openCredits, about: 'الرسامون والرخصة Creative Commons' })], { id: 'quiet' });
    },
    advanced(body, { group, row, toggle }) { ctx.renderAdvanced({ group, row, toggle }); },
  };

  // ───── ما يُفتح من سطر ─────
  /** ورقة مفاتيح تُحدَّث وهي مفتوحة، والصفحة تحتها بعد إغلاقها. */
  function switches(title, note, build) {
    ctx.openSheet((sheet) => {
      const box = el('div', 'st-sheet');
      sheet.append(box);
      const paint = () => { const list = el('div', 'st-list'); const kit = createRows({ el, glyph, body: list }); list.append(...build(kit, paint).filter(Boolean)); box.replaceChildren(el('h2', null, title), ...(note ? [el('p', 'st-note', note)] : []), list); };
      paint();
      return () => again();
    });
  }
  function openCredits() {
    ctx.openSheet((sheet) => {
      const box = el('div', 'st-sheet st-credits'), links = el('p');
      for (const [name, href] of ART_CREDIT.links) { const a = Object.assign(el('a', null, name), { href, target: '_blank', rel: 'noopener noreferrer' }); a.dir = 'ltr'; links.append(a, ' '); }
      box.append(el('h2', null, 'رسوم المعاينة'), el('p', 'st-note', ART_CREDIT.text.replace(/:$/, '.')), links);
      sheet.append(box);
    });
  }
  function openShares() {
    switches('ما يراه أصدقاؤك', 'ما تطفئه يختفي من أجهزتهم أيضًا.', ({ toggle }, paint) => {
      const p = ctx.mySettings();
      const set = async (key, v) => {
        // سحب السجل من أجهزة الأصدقاء يحتاج خادمًا يعرفه: لا يُقال «أُخفي» وهو باقٍ عندهم
        if (key === 'showRecentViews' && !(await sync.privacyCapability().catch(() => null))?.recentViewsRevocable) toast('حماية السجل تنتظر تحديث الخادم. حاول بعد قليل');
        else ctx.setMySettings({ [key]: v });
        paint();
      };
      return SHARES.flatMap((s) => [toggle(s[1], shared(p, s), (v) => void set(s[0], v)), ...(s[0] === 'shareInsights' && shared(p, s) ? INSIGHTS.map(([key, name]) => toggle(name, p[key] !== false, (v) => void set(key, v))) : [])]);
    });
  }
  function openKinds(kinds) {
    const api = deps.settings;
    switches('ما يصلك', 'ما تطفئه يبقى في صفحة الإشعارات.', ({ toggle }) => kinds.map((k) => toggle(api.labels[k], api.popups().kinds[k] !== false, (v) => { const now = api.popups(); api.setPopups({ ...now, kinds: { ...now.kinds, [k]: v } }); })));
  }

  return {
    render(pane, body) { PAGES[pane]?.(body, createRows({ el, glyph, body, openSheet: ctx.openSheet, closeSheet: ctx.closeSheet })); },
    has: (pane) => Object.hasOwn(PAGES, pane ?? ''),
  };
}
