/** «إدارة الخادم»: كل ما للمالك في صفحة واحدة. من هو الخادم، ثم ما ينتظر المالك، ثم من فيه، وما يعمل عليه، ثم الخطر آخرها. */
import { manageError, settle } from '../shell/server-manage.js';
import { createRows } from './rows.js';
import { SERVERS_LOOK_KEY } from '../../lib/servers-look.js';

const POLICIES = Object.freeze([
  { id: 'owner_only', name: 'بموافقتك', note: 'كل طلب ينتظرك، ولو معه رابط دعوة.' },
  { id: 'invite_auto', name: 'الرابط يكفي', note: 'من معه رابط صالح يدخل. غيره، ومن أوقفته، ينتظرك.' },
  { id: 'closed', name: 'لا أحد', note: 'لا ينضم أحد جديد. الأعضاء الحاليون كما هم.' },
]);

export function renderServer(body, { group, row, choice }, ctx) {
  const { el, glyph, sync, toast, deps } = ctx;
  const again = () => ctx.renderSettings();
  const server = ctx.server();

  const head = el('button', 'sh-me sh-server');
  head.type = 'button';
  const face = el('span', 'sh-server-face');
  paintFace(face, server.avatar, server.name);
  const text = el('span', 'sg-text');
  const name = el('strong', null, server.name);
  name.dir = 'auto';
  text.append(name, el('small', null, 'غيّر الاسم والصورة'));
  head.append(face, text);
  head.onclick = () => openIdentity(server);
  body.append(head);

  // ما ينتظر المالك أولًا، بارتفاع ثابت: رد الخادم يغيّر الكلمة ولا يزيح ما تحتها
  const waiting = sync.pendingMembershipRequests ? row('طلبات الانضمام', { value: ' ', run: () => ctx.openRequests(count), about: 'قبول أو رفض الأعضاء الجدد' }) : null;
  const update = server.updatable ? row('تحديث الخادم', { value: ' ', run: ctx.openServerUpdate, about: 'حدّث الخادم آخر الإصلاحات تلقائيًا بلا توقف' }) : null;
  const say = (node, words, due) => { const v = node.querySelector('.value'); v.textContent = words; node.classList.toggle('is-due', due); };
  function count(n) { if (waiting) say(waiting, n ? String(n) : 'لا شيء', Boolean(n)); }
  count(0);
  if (waiting) void ctx.pendingRequests().then(count);
  if (update) void Promise.resolve(ctx.serverUpdateState?.()).then((state) => say(update, { current: 'على آخر نسخة', outdated: 'يوجد جديد', newer: 'أحدث من تطبيقك' }[state] ?? 'تحقق منه', state === 'outdated')).catch(() => {});
  group('', [waiting, update], { scope: 'server', id: 'todo' });

  group('الأعضاء', [
    row('الأعضاء', { value: String(ctx.memberCount()), run: () => void ctx.openMembers(), about: 'الأجهزة والإيقاف ومفاتيح استعادة الرمز والأرشفة والحذف لوحة المالك' }),
    row('روابط الدعوة', { run: () => ctx.openInvites(), about: 'إنشاء ونسخ وإلغاء' }),
    sync.updateServerMeta ? choice('من ينضم', { options: POLICIES, value: server.policy, pick: (id) => void pickPolicy(id), about: 'سياسة الانضمام مقفول' }) : null,
    sync.listTrust ? row('الاسترداد والثقة', { run: () => ctx.openSettingsPane('trust'), about: 'VANTARA Trust رمز استرداد' }) : null,
  ], { scope: 'server' });

  group('ما يعمل عليه', [
    ctx.keyRow(row),
    ctx.collector() ? row('آخر التحديثات', { value: ctx.collector().name, run: openCollector, about: 'المجمّعات هجين محلي مصادر الخادم 94%' }) : null,
    row('أعمال محذوفة', { value: ctx.hiddenCount() ? String(ctx.hiddenCount()) : 'لا شيء', run: ctx.openHiddenArchive, about: 'أرشيف الأعمال المحذوفة' }),
    ctx.debugBuild?.() ? lookRow() : null,
  ], { scope: 'server' });

  const refused = deps.settings?.health?.().quarantined ?? 0;
  group('منطقة الخطر', [
    deps.migrateServer ? row('انقل الخادم', { danger: true, run: ctx.confirmMigrate, about: 'ترحيل إلى خادم جديد ونسخ بياناتك' }) : null,
    deps.settings ? row('عنوان الخادم', { value: ctx.serverHost(), danger: true, run: () => ctx.confirmDanger('serverUrl') }) : null,
    deps.settings ? row('أعد بناء بيانات هذا الجهاز', { danger: true, run: () => ctx.confirmDanger('rebuild'), about: 'يمسح ما على الجهاز ويجلبه من الخادم' }) : null,
    refused ? row('كتابات رفضها الخادم', { value: String(refused), danger: true, run: () => ctx.confirmDanger('retry') }) : null,
  ], { scope: 'server' });

  /** تجربة المالك في Debug وحدها: يقارن الشكلين على جهازه ثم يُحذف الخاسر. لا يظهر في Stable ولا يعمل فيها. */
  function lookRow() {
    let now = 'now';
    try { now = localStorage.getItem(SERVERS_LOOK_KEY) === 'card' ? 'card' : 'now'; } catch { /* بلا تخزين: الحالي */ }
    return choice('شكل اختيار الخادم', { options: [{ id: 'now', name: 'الحالي' }, { id: 'card', name: 'بطاقة' }], value: now, pick: (id) => { try { localStorage.setItem(SERVERS_LOOK_KEY, id); } catch { /* يبقى الحالي */ } again(); }, about: 'تجربة' });
  }

  async function pickPolicy(next) {
    const out = await settle(sync.updateServerMeta({ joinPolicy: next }));
    if (out.ok) server.save({ joinPolicy: next });
    toast(out.ok ? 'حُفظ من ينضم ✓' : out.status === 404 ? 'هذا الخيار يحتاج تحديث الخادم' : manageError(out, 'تعذّر الحفظ. حاول مجددًا'));
    again();
  }

  function openCollector() {
    const c = ctx.collector();
    ctx.openSheet((sheet) => {
      const kit = createRows({ el, glyph });
      sheet.append(kit.chooser({ title: 'آخر التحديثات', note: 'ما يجمعه الخادم لكل الأعضاء. السجل والمزامنة لا يتأثران.', options: c.options, value: c.mode, pick: (id) => { ctx.closeSheet(); if (id !== c.mode) c.confirm(id); } }), kit.row('حالة الجمع', { run: c.evidence }));
    });
  }

  /** الاسم والصورة: معاينة فورية، ولا يُحفظ شيء قبل «احفظ». */
  function openIdentity({ name: was, avatar }) {
    ctx.openSheet((sheet) => {
      let file = null, preview = null;
      const box = el('div', 'st-sheet st-identity');
      const pick = el('button', 'sh-server-face is-big');
      pick.type = 'button';
      pick.setAttribute('aria-label', 'اختر صورة الخادم');
      const input = Object.assign(el('input'), { type: 'file', accept: 'image/*', hidden: true });
      const field = Object.assign(el('input', 'st-field'), { maxLength: 40, value: was, placeholder: 'اسم الخادم', dir: 'auto' });
      field.setAttribute('aria-label', 'اسم الخادم');
      const paint = () => { paintFace(pick, preview ?? avatar, field.value || was); const cam = el('span', 'st-cam'); cam.innerHTML = glyph('camera', { size: 20 }); pick.append(cam); };
      pick.onclick = () => input.click();
      input.onchange = () => { const f = input.files?.[0]; if (!f) return; file = f; if (preview) URL.revokeObjectURL(preview); preview = URL.createObjectURL(f); paint(); };
      const save = el('button', 'btn btn-primary btn-block', 'احفظ');
      save.type = 'button';
      save.onclick = async () => {
        const clean = field.value.trim();
        if (!clean) return toast('اكتب اسمًا للخادم');
        save.disabled = true; save.textContent = 'جارٍ الحفظ…';
        try {
          await ctx.saveServerIdentity({ name: clean, file });
          toast('حُفظ اسم الخادم وصورته ✓');
          ctx.closeSheet();
          again();
        } catch (err) {
          // رسائل المتصفح الإنجليزية («Failed to fetch») لا تُعرض
          toast(/[\u0600-\u06FF]/.test(err?.message ?? '') ? err.message : 'تعذّر حفظ الاسم والصورة. حاول مجددًا');
          save.disabled = false; save.textContent = 'احفظ';
        }
      };
      paint();
      box.append(el('h2', null, 'هوية الخادم'), pick, input, field, save);
      sheet.append(box);
      return () => { if (preview) URL.revokeObjectURL(preview); };
    });
  }

  function paintFace(node, src, label) {
    const letter = [...String(label)][0] || 'V';
    node.replaceChildren();
    if (!src) return void (node.textContent = letter);
    const img = Object.assign(new Image(), { src, alt: '' });
    img.onerror = () => { node.textContent = letter; };
    node.append(img);
  }
}
