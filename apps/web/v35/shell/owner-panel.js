// Extracted from shell.js (mountV35) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through ctx getters so reassignments stay visible.
import { getAddonRuntime } from '../../addons/runtime.js';
import { glyph } from '../icons.js';
import engine from '../../lib/extension-engine.js';
import { countLabel } from '../plural.js';
import { repositories as animeRepositories } from '../../lib/anime-engine.js';
import { canManageDangerZone } from '../../lib/identity.js';
import { currentPlatform } from '../../lib/capabilities.js';
import { collectBackup, fileName as backupFileName, serialize as serializeBackup, summary as backupSummary } from '../../lib/backup.js';
import { collectExtensions } from '../../lib/extensions-transfer.js';

export function createOwnerPanel(ctx) {
  const { deps, el, iAmOwner, openAddons, paintRail, renderSettings, showPage, sync, timeAgo, toast, unreadNotifications } = ctx;
  // live: closeSheet, openSheet, root, state

  // ───────────────────────── لوحة المالك ─────────────────────────
  // الحسابات وأجهزتها ومفاتيح استعادة الـPIN والإيقاف والحذف. الشارة يفحصها الخادم لكل عملية
  // (services/sync-worker/src/admin.ts)؛ الواجهة تخفي اللوحة عن غيره فقط.
  const ago = (ms) => (ms ? timeAgo(ms) : 'ما دخل بعد');

  function adminFace(a, size = 44) {
    const face = el('span', 'admin-face');
    face.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;overflow:hidden;flex:none;display:grid;place-items:center;background:var(--surface-3);font-weight:800`;
    if (a.avatarKey) {
      const img = el('img');
      img.src = a.avatarKey;
      img.alt = '';
      img.style.cssText = 'width:100%;height:100%;object-fit:cover';
      img.onerror = () => img.replaceWith(document.createTextNode([...String(a.displayName || '؟')][0]));
      face.append(img);
    } else face.textContent = [...String(a.displayName || '؟')][0];
    return face;
  }

  function adminStatus(a) {
    if (a.owner) return 'المالك';
    if (a.lifecycle === 'PENDING_DELETE') return 'يُحذف الآن';
    const parts = [a.suspended ? 'موقوف' : `آخر ظهور ${ago(a.lastSeen)}`, `${a.devices} ${a.devices === 1 ? 'جهاز' : 'أجهزة'}`];
    if (a.pin) parts.push('عليه رقم سري');
    if (a.keyExpires) parts.push('عنده مفتاح استعادة');
    return parts.join(' · ');
  }

  async function openAdminPanel() {
    if (!iAmOwner()) return;
    ctx.openSheet((body) => {
      const paint = async () => {
        body.replaceChildren(el('h3', null, 'لوحة المالك'), el('p', 'settings-note', 'جارٍ التحميل…'));
        const out = await sync.adminCall('accounts').catch(() => null);
        if (!out?.ok) {
          body.replaceChildren(el('h3', null, 'لوحة المالك'), el('p', 'settings-note', out?.status === 403 ? 'هذه اللوحة للمالك وحده.' : 'تعذّر الوصول للخادم. حاول مرة ثانية.'));
          return;
        }
        const list = el('div', 'settings-list');
        for (const a of out.data.accounts) {
          const line = el('button', 'setting');
          line.type = 'button';
          line.style.cssText = 'width:100%;text-align:start;gap:12px';
          const t = el('div');
          t.style.cssText = 'flex:1;min-width:0';
          const name = el('strong', null, a.displayName);
          name.dir = 'auto';
          const handle = el('small', 'settings-note', `@${a.username} · ${adminStatus(a)}`);
          handle.style.display = 'block';
          t.append(name, handle);
          line.append(adminFace(a), t);
          if (a.owner) line.disabled = true;
          else line.onclick = () => openAdminAccount(a, paint);
          list.append(line);
        }
        body.replaceChildren(el('h3', null, 'لوحة المالك'), el('p', 'settings-note', 'الحسابات وأجهزتها. اضغط حسابًا لإدارته.'), list);
      };
      void paint();
    }, { tone: 'manga' });
  }

  function openAdminAccount(a, refresh) {
    const act = async (path, payload, done) => {
      const out = await sync.adminCall(path, { userId: a.userId, ...payload }).catch(() => null);
      if (!out?.ok) {
        toast(out?.status === 403 ? 'للمالك وحده' : 'تعذّر. حاول مرة ثانية');
        return null;
      }
      if (done) toast(done);
      return out.data;
    };
    const confirmThen = (title, text, label, run) => ctx.openSheet((body) => {
      body.append(el('h3', null, title), el('p', null, text));
      const actions = el('div', 'sheet-actions');
      const no = el('button', 'btn btn-secondary', 'لا، خلّه');
      no.type = 'button';
      no.onclick = () => ctx.closeSheet();
      const yes = el('button', 'btn btn-danger', label);
      yes.type = 'button';
      yes.onclick = async () => {
        yes.disabled = true;
        await run();
        ctx.closeSheet();
        void openAdminPanel();
      };
      actions.append(no, yes);
      body.append(actions);
    });
    ctx.openSheet((body) => {
      const head = el('div');
      head.style.cssText = 'display:flex;align-items:center;gap:12px;margin-bottom:12px';
      const who = el('div');
      const name = el('h3', null, a.displayName);
      name.dir = 'auto';
      name.style.margin = '0';
      who.append(name, el('small', 'settings-note', `@${a.username} · ${adminStatus(a)}`));
      head.append(adminFace(a, 52), who);
      const keyBox = el('div');
      const list = el('div', 'settings-list');
      const item = (icon, title, sub, run, danger = false) => {
        const b = el('button', 'setting');
        b.type = 'button';
        b.style.cssText = `width:100%;text-align:start${danger ? ';color:var(--danger, #ff6b7d)' : ''}`;
        b.innerHTML = glyph(icon);
        const t = el('div');
        t.append(el('strong', null, title), el('small', 'settings-note', sub));
        b.append(t);
        b.onclick = run;
        return b;
      };
      list.append(
        item('lock', 'مفتاح استعادة الرقم', 'إذا نسي رقمه: مفتاح لمرة وحدة يدخل فيه ويحط رقمًا جديدًا', async () => {
          const data = await act('pin-key', {});
          if (!data?.key) return;
          const code = el('code', null, data.key);
          code.dir = 'ltr';
          code.style.cssText = 'display:block;margin:12px 0 8px;padding:14px;border-radius:14px;background:var(--surface-3);font:700 17px/1.4 ui-monospace,Menlo,monospace;letter-spacing:.06em;text-align:center;user-select:all';
          const copy = el('button', 'btn btn-primary', 'نسخ المفتاح');
          copy.type = 'button';
          copy.style.width = '100%';
          copy.onclick = async () => {
            try {
              await navigator.clipboard.writeText(data.key);
              toast('نُسخ. أرسله له');
            } catch {
              toast('انسخه يدويًا');
            }
          };
          keyBox.replaceChildren(code, copy, el('p', 'settings-note', 'صالح 24 ساعة ولمرة وحدة. ما يكشف رقمه ولا أحد يقدر يشوفه بعد ما تقفل هذه الصفحة.'));
        }),
        item(a.suspended ? 'check' : 'pause', a.suspended ? 'إرجاع الحساب' : 'إيقاف الحساب', a.suspended ? 'يقدر يدخل من جديد' : 'ما يقدر يدخل ولا توصله إشعارات، وبياناته باقية', async () => {
          await act('suspend', { on: !a.suspended }, a.suspended ? 'رجع الحساب' : 'أُوقف الحساب');
          ctx.closeSheet();
          void openAdminPanel();
        }),
        item('logout', 'إخراج من كل الأجهزة', 'كل أجهزته تحتاج اعتمادًا جديدًا منك', () => confirmThen(
          `تخرج ${a.displayName} من كل أجهزته؟`, 'ما يقدر يرجع إلا إذا اعتمدت جواله من جديد.', 'أخرجه', () => act('signout', {}, 'أُخرج من كل أجهزته'),
        )),
        item('trash', 'حذف الحساب', 'يمسح الحساب وكل بياناته نهائيًا', () => confirmThen(
          `تحذف حساب ${a.displayName}؟`, 'يُمسح الحساب وكل بياناته (المكتبة والتقدم والرسائل) نهائيًا بعد ثوانٍ. ما فيه رجوع.', 'احذفه نهائيًا', () => act('delete', {}, 'حُذف الحساب'),
        ), true),
      );
      body.append(head, list, keyBox);
      return () => refresh?.();
    }, { tone: 'manga' });
  }

  /** فئة الإعدادات المفتوحة: صفحتها بنظام الصفحات نفسه (تلاشٍ ورجوع)، والرئيسية قائمة الفئات. */
  function openSettingsPane(id) {
    if (id === 'addons') return void openAddons();
    ctx.state.settingsPane = id;
    showPage('settingsPane');
  }

  // ‹2› stateful statements in between stay in shell.js
  /** كل ما في منطقة الخطر يمرّ بسؤال واحد واضح قبل أن يفعل شيئًا. */
  function confirmDanger(what) {
    // Recheck even for stale buttons/sheets after switching accounts.
    if (!canManageDangerZone(sync)) return;
    const api = deps.settings;
    const copy = {
      serverUrl: ['تغيّر عنوان الخادم؟', 'لو كتبت عنوانًا غلط ينفصل التطبيق عن حساباتكم ومزامنتكم. غيّره بس إذا طُلب منك.', 'أبغى أغيّره', () => openServerSheet()],
      rebuild: ['تعيد بناء البيانات؟', 'يمسح النسخة اللي على جهازك ويجيب كل شي من الخادم من جديد. تحتاج اتصال، وتاخذ دقيقة.', 'أعد البناء', async () => {
        toast('جارٍ إعادة البناء…');
        await api.resync().catch(() => {});
        toast('خلصت');
        renderSettings();
      }],
      retry: ['تعيد محاولة المرفوض؟', 'يرجع العمليات اللي رفضها الخادم للطابور ويحاول يرسلها مرة ثانية.', 'أعد المحاولة', () => {
        const n = api.retryQuarantined();
        toast(`أُعيدت ${countLabel(n, 'op')} للطابور`);
        renderSettings();
      }],
    }[what];
    if (!copy) return;
    const [title, text, label, run] = copy;
    ctx.openSheet((body) => {
      body.append(el('h3', null, title), el('p', null, text));
      const actions = el('div', 'sheet-actions');
      const cancel = el('button', 'btn btn-secondary', 'لا، خلّه');
      cancel.type = 'button';
      cancel.onclick = () => ctx.closeSheet();
      const go = el('button', 'btn btn-danger', label);
      go.type = 'button';
      go.onclick = () => {
        ctx.closeSheet();
        if (!canManageDangerZone(sync)) return;
        void run();
      };
      actions.append(cancel, go);
      body.append(actions);
    });
  }

  function hostOf(url) {
    if (!url) return 'غير مضبوط';
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  }

  /**
   * «جسرك الخاص»: جالب ينشره المستخدم في حساب Cloudflare الخاص به (apps/web/bridge/vantara-bridge.js)، فتمر صفحات
   * المصادر وصورها عبر حسابه هو لا عبر خادم فانتارا. الفحص قبل الحفظ يثبت أن الرابط جسر يعمل وأن المفتاح سره.
   */
  /** الملف إلى الجهاز: مشاركة في الجوال (اختر «حفظ في الملفات»)، وتنزيل في الويب وويندوز. */
  async function saveTextFile(name, content, title) {
    const native = globalThis.Capacitor?.Plugins?.SystemUi;
    if (globalThis.Capacitor?.getPlatform?.() === 'android' && native?.shareFile) return native.shareFile({ name, text: content, mime: 'application/json', title });
    const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
    const a = el('a');
    a.href = url; a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  /** «إضافاتي» داخل النسخة: نفس ملف التصدير في صفحة الإضافات، فيُستورد من هناك بحالة كل إضافة. */
  async function extensionsSnapshot() {
    try {
      const addons = await getAddonRuntime(); await addons.ready;
      const stores = [
        { id: 'manga', api: engine.repositories?.() ?? null },
        { id: 'anime', api: animeRepositories() },
        { id: 'cloudstream', api: (await addons.cloudstreamRepositories?.()) ?? null },
      ].filter((x) => x.api);
      return await collectExtensions({ stores, registry: addons.registry, sites: engine.sites?.() ?? null, platform: currentPlatform() });
    } catch { return null; }
  }

  async function exportBackup() {
    toast('نجهّز نسختك…');
    try {
      const doc = await collectBackup({ sync, extensions: await extensionsSnapshot(), platform: currentPlatform() });
      const count = backupSummary(doc);
      await saveTextFile(backupFileName(), serializeBackup(doc), 'نسختي من فانتارا');
      toast(`نسختك جاهزة: ${count.library} في المكتبة، و${count.chapters} فصلًا بتقدمها`);
    } catch (error) {
      toast(String(error?.message ?? 'تعذّر تجهيز النسخة'));
    }
  }

  // ‹3› stateful statements in between stay in shell.js
  function openServerSheet() {
    if (!canManageDangerZone(sync)) return;
    const api = deps.settings;
    const ep = api.endpoints();
    ctx.openSheet((body) => {
      body.append(el('h3', null, 'عناوين الخادم'));
      body.append(el('p', null, 'التطبيق يُعاد تشغيله بعد الحفظ: العناوين تُقرأ عند الإقلاع.'));
      const field = (label, value) => {
        const wrap = el('label', 'field');
        wrap.append(el('span', 'field-label', label));
        const input = el('input', 'field-input');
        input.value = value ?? '';
        input.placeholder = 'https://…';
        input.dir = 'ltr';
        input.inputMode = 'url';
        input.autocomplete = 'off';
        wrap.append(input);
        body.append(wrap);
        return input;
      };
      const syncInput = field('خادم المزامنة (Cloudflare)', ep.sync);
      const apiInput = field('خادم المحتوى', ep.api);
      const save = el('button', 'btn btn-primary btn-block', 'احفظ وأعد التشغيل');
      save.type = 'button';
      const status = el('p', 'settings-note');
      save.onclick = async () => {
        if (!canManageDangerZone(sync)) return;
        const valid = (v) => !v || /^https:\/\/[^\s]+$/i.test(v);
        const next = { sync: syncInput.value.trim().replace(/\/+$/, ''), api: apiInput.value.trim().replace(/\/+$/, '') };
        if (!next.sync) return void (status.textContent = 'عنوان خادم المزامنة مطلوب.');
        if (!valid(next.sync) || !valid(next.api)) return void (status.textContent = 'العنوان لازم يبدأ بـ https://');
        // لا يُحفظ عنوان لا يردّ: غلطة كتابة واحدة كانت تفصل الجهاز عن حساباته
        save.disabled = true;
        save.textContent = 'نتأكد من الخادم…';
        const reachable = async (url, path, check) => {
          try {
            const r = await fetch(`${url}${path}`, { cache: 'no-store' });
            return r.ok && check(await r.json().catch(() => null));
          } catch {
            return false;
          }
        };
        const syncOk = await reachable(next.sync, '/health', (j) => j?.ok === true);
        // خادم المحتوى قد لا يرسل CORS لهذا المسار: يكفي أنه يردّ أصلًا
        const apiOk = !next.api || (await fetch(`${next.api}/healthz`, { mode: 'no-cors', cache: 'no-store' }).then(() => true, () => false));
        if (!syncOk || !apiOk) {
          save.disabled = false;
          save.textContent = 'احفظ وأعد التشغيل';
          status.textContent = !syncOk ? 'خادم المزامنة ما ردّ. ما حفظنا شي، والعنوان القديم باقي.' : 'خادم المحتوى ما ردّ. ما حفظنا شي.';
          return;
        }
        if (!canManageDangerZone(sync)) return;
        api.setEndpoints(next);
        save.textContent = 'حُفظ. جارٍ إعادة التشغيل…';
        setTimeout(() => window.location.reload(), 400);
      };
      body.append(save, status);
    });
  }

  function openProblemSheet() {
    const api = deps.settings;
    ctx.openSheet((body) => {
      body.append(el('h3', null, 'بلّغ عن مشكلة'));
      body.append(el('p', null, 'اختر نوعها واكتب اللي صار إن حبيت.'));
      let kind = api.reportKinds[0]?.[0];
      const chips = el('div', 'report-kinds');
      for (const [value, label] of api.reportKinds) {
        const c = el('button', 'chip-btn', label);
        c.type = 'button';
        c.setAttribute('aria-pressed', String(value === kind));
        c.onclick = () => {
          kind = value;
          chips.querySelectorAll('.chip-btn').forEach((x) => x.setAttribute('aria-pressed', String(x === c)));
        };
        chips.append(c);
      }
      const note = el('textarea', 'search-input share-note');
      note.rows = 3;
      note.maxLength = 2000;
      note.placeholder = 'وش صار؟ (اختياري)';
      const send = el('button', 'btn btn-primary btn-block', 'أرسل البلاغ');
      send.type = 'button';
      send.onclick = async () => {
        send.disabled = true;
        send.textContent = 'جارٍ الإرسال…';
        try {
          await api.reportProblem(kind, note.value.trim());
          ctx.closeSheet();
          toast('وصل البلاغ، شكرًا');
        } catch (error) {
          send.disabled = false;
          send.textContent = 'أرسل البلاغ';
          toast(error?.status === 0 ? 'تعذّر الإرسال. حاول بعد شوي.' : 'تعذّر الإرسال. خادم المحتوى غير متاح.');
        }
      };
      body.append(chips, note, send);
    });
  }

  function paintNotifyDots() {
    const unread = unreadNotifications();
    ctx.root.querySelectorAll('.notify-dot, .social-tab-dot').forEach((d) => (d.hidden = unread === 0));
    ctx.root.querySelectorAll('.has-dot').forEach((b) => b.setAttribute('aria-label', unread ? `الإشعارات، ${countLabel(unread, 'new')}` : 'الإشعارات'));
    paintRail();
  }

  return { confirmDanger, exportBackup, hostOf, openAdminPanel, openProblemSheet, openSettingsPane, paintNotifyDots };
}
