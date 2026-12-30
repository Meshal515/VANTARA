/**
 * «مفتاح الترجمة» (العقد 4): الشخص يلصق مفتاحه ويختار مكانه: هذا الجهاز فقط، أو خادمه إن كان مالكه، ثم من يستخدمه وسقفه.
 *
 * المفتاح يعيش في خانته وحدها: يُقرأ عند «احفظ»، وتُمسح الخانة وتُزال من الصفحة قبل أن يخرج الطلب. لا يُكتب في حالة ولا
 * مسودة ولا رسالة ولا سجل، وإغلاق الورقة أو مغادرة التطبيق يمسحانه كذلك.
 */
import { glyph } from '../icons.js';
import { canManageDangerZone } from '../../lib/identity.js';
import { KEY_ERRORS, changeServerKey, deviceKey, deviceKeySupported, deviceSpend, looksLikeKey, removeDeviceKey, removeServerKey, saveDeviceKey, saveServerKey, serverKey } from '../../lib/translate-key.js';
import { manageError, settle } from './server-manage.js';

const WHO = [['me', 'أنا فقط'], ['members', 'أعضاء أختارهم'], ['all', 'كل الأعضاء']];
const usd = (n) => `${(Number(n) || 0).toFixed(Number(n) > 0 && Number(n) < 0.1 ? 3 : 2)}$`;
const day = (at) => new Date(at).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });

export function createTranslationKey(ctx) {
  const { el, sync, toast } = ctx;
  // live: openSheet, onChange

  const canServer = () => !sync.localMode && canManageDangerZone(sync);
  /** لهذا الشخص مكان يضع فيه مفتاحًا؟ عضو على خادم غيره، وجهازه بلا تخزين آمن: لا صف ولا شاشة. */
  const available = () => deviceKeySupported() || canServer();
  const button = (cls, text, run) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = run; return b; };

  function open() {
    ctx.openSheet((body) => {
      let closed = false;
      let input = null;
      const wipe = () => { if (input) { input.value = ''; input.remove(); input = null; } };
      const onHide = () => { if (document.visibilityState === 'hidden' && input) input.value = ''; };
      document.addEventListener('visibilitychange', onHide);
      const wrap = el('div', 'vs-sheet');
      body.append(wrap);
      const state = { device: null, server: null, serverError: null, adding: null, problem: null };

      const load = async () => {
        const [mine, out] = await Promise.all([deviceKey({ fresh: true }), canServer() ? settle(serverKey(sync)) : null]);
        if (closed) return;
        state.device = mine?.set ? { ...mine, spent: await deviceSpend().catch(() => null) } : mine;
        if (closed) return;
        state.server = out?.ok ? out.data : null;
        state.serverError = out && !out.ok ? manageError(out, 'تعذّر قراءة مفتاح الخادم.') : null;
        paint();
      };
      const changed = () => { ctx.onChange?.(); paint(); };

      function paint() {
        wipe();
        const head = el('div', 'vs-head');
        head.append(el('h3', null, 'مفتاح الترجمة'), el('p', null, 'الترجمة تعمل بمفتاح OpenAI من حسابك، والصرف عليه. بعد حفظه لا يظهر لأحد، ولا لك.'));
        wrap.replaceChildren(head);
        if (state.device?.set) wrap.append(...savedKey('device', 'على هذا الجهاز فقط', state.device));
        if (state.server?.set) wrap.append(...savedKey('server', 'على خادمك', state.server));
        if (state.serverError) wrap.append(el('p', 'vs-empty', state.serverError), button('btn btn-secondary btn-block', 'حاول مجددًا', () => void load()));
        const free = [deviceKeySupported() && !state.device?.set && 'device', state.server && !state.server.set && 'server'].filter(Boolean);
        const none = !state.device?.set && !state.server?.set;
        if (state.adding) wrap.append(...form([state.adding]));
        else if (none && free.length) wrap.append(...form(free));
        else for (const place of free) wrap.append(button('btn btn-secondary btn-block', place === 'server' ? 'أضف مفتاحًا لخادمك' : 'أضف مفتاحًا لهذا الجهاز وحده', () => { state.adding = place; state.problem = null; paint(); }));
        if (state.device?.set && state.server?.set) wrap.append(el('p', 'vs-empty', 'هذا الجهاز يترجم بمفتاحه. مفتاح الخادم لبقية أجهزتك ولمن تختارهم.'));
      }

      /** مفتاح محفوظ: مكانه وآخر 4 خانات منه، واستبداله وحذفه، ولمفتاح الخادم من يستخدمه وصرفه. */
      function savedKey(place, title, key) {
        const list = el('div', 'vs-list');
        const line = el('div', 'vs-row');
        line.innerHTML = glyph(place === 'device' ? 'lock' : 'server');
        const copy = el('div', 'vs-row-copy');
        const tail = el('small');
        tail.append('ينتهي بـ ', el('bdi', null, key.last4 ?? '····'), key.savedAt ? ` · حُفظ ${day(key.savedAt)}` : '');
        copy.append(el('strong', null, title), tail);
        line.append(copy);
        list.append(line);
        const bad = key.rejected ? el('p', 'tl-key-problem', KEY_ERRORS[key.rejected] ?? KEY_ERRORS.key_rejected) : null;
        bad?.setAttribute('role', 'alert');
        const actions = el('div', 'tl-job__actions');
        actions.append(button('btn btn-secondary', 'استبدله', () => { state.adding = place; state.problem = null; paint(); }), removal(place));
        return [list, ...(bad ? [bad] : []), ...(place === 'server' ? sharing(key) : key.spent ? [spentLine(key.spent)] : []), actions];
      }

      const spentLine = ({ usd: n, pages }) => { const box = el('div', 'tl-ahead__summary'); box.append(el('strong', null, `صرف هذا الشهر: ${usd(n)}`), el('small', null, `${pages} صفحة من هذا الجهاز`)); return box; };

      /** الحذف فوري من مكانه، وضغطة واحدة بالغلط لا تكفي. */
      function removal(place) {
        let sure = false;
        const b = button('btn btn-secondary', 'احذفه', async () => {
          if (!sure) { sure = true; b.className = 'btn btn-danger'; b.textContent = 'اضغط مرة ثانية للحذف'; return; }
          b.disabled = true;
          const out = place === 'device' ? await removeDeviceKey() : await settle(removeServerKey(sync));
          if (closed) return;
          if (!out.ok) { b.disabled = false; return toast(place === 'device' ? 'تعذّر حذف المفتاح. حاول مجددًا' : manageError(out, 'تعذّر حذف المفتاح. حاول مجددًا')); }
          state[place] = { set: false };
          state.adding = null;
          toast('حُذف المفتاح');
          changed();
        });
        return b;
      }

      function form(places) {
        let place = places.includes(state.place) ? state.place : places[0];
        const out = [];
        const note = el('p', 'tl-ahead__note');
        const say = () => { state.place = place; note.textContent = place === 'device'
          ? 'يُحفظ مشفّرًا في هذا الجوال، والترجمة تذهب منه إلى OpenAI مباشرة. لا يمر على أي خادم.'
          : 'يُحفظ مشفّرًا في خادمك وتعمل به كل أجهزتك، وأنت تختار من يستخدمه من الأعضاء.'; };
        if (places.length > 1) {
          const seg = el('div', 'segmented');
          for (const [id, label] of [['device', 'هذا الجهاز فقط'], ['server', 'خادمي']]) {
            const b = button(null, label, () => { place = id; for (const x of seg.children) x.setAttribute('aria-pressed', String(x === b)); say(); });
            b.setAttribute('aria-pressed', String(id === place));
            seg.append(b);
          }
          out.push(seg);
        }
        const field = el('label', 'field');
        field.append(el('span', 'field-label', 'المفتاح'));
        input = el('input', 'field-input');
        Object.assign(input, { type: 'password', spellcheck: false, dir: 'ltr', placeholder: 'sk-…', maxLength: 500 });
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('autocapitalize', 'off');
        field.append(input);
        const problem = el('p', 'tl-key-problem', state.problem ?? '');
        problem.setAttribute('role', 'alert');
        problem.hidden = !state.problem;
        const fail = (text) => { problem.textContent = text; problem.hidden = false; };
        const save = button('btn btn-primary btn-block', 'احفظ المفتاح', async () => {
          const key = input?.value.trim() ?? '';
          if (!key) return fail('الصق المفتاح أولًا.');
          if (!looksLikeKey(key)) { input.value = ''; return fail(KEY_ERRORS.key_format); }
          // من هنا لا يبقى المفتاح في الصفحة: الخانة تُزال قبل الإرسال، والفشل يفتح خانة فارغة
          wipe();
          problem.hidden = true;
          save.disabled = true;
          save.textContent = 'نتأكد من المفتاح…';
          const res = place === 'device' ? await saveDeviceKey(key) : await settle(saveServerKey(sync, key));
          if (closed) return;
          if (res.ok) {
            state[place] = place === 'device' ? res.state : res.data;
            Object.assign(state, { adding: null, problem: null });
            toast('حُفظ المفتاح، والترجمة جاهزة');
            return changed();
          }
          state.problem = KEY_ERRORS[place === 'device' ? res.error : res.data?.error] ?? manageError(res, KEY_ERRORS.key_check_failed);
          paint();
          input?.focus?.();
        });
        say();
        out.push(note, field, problem, save);
        if (state.adding) out.push(button('btn btn-secondary btn-block', 'إلغاء', () => { Object.assign(state, { adding: null, problem: null }); paint(); }));
        return out;
      }

      /** من يستخدم مفتاح الخادم وسقفه وصرف كل واحد. كل تغيير يُحفظ وحده، والخادم يفحصه مع كل ترجمة. */
      function sharing(key) {
        const apply = async (change, control) => {
          control.disabled = true;
          const res = await settle(changeServerKey(sync, change));
          if (closed) return false;
          if (!res.ok) toast(manageError(res));
          else state.server = res.data;
          paint();
          return res.ok;
        };
        const seg = el('div', 'segmented');
        for (const [id, label] of WHO) {
          const b = button(null, label, () => { if (key.who !== id) void apply({ who: id }, b); });
          b.setAttribute('aria-pressed', String(key.who === id));
          seg.append(b);
        }
        const out = [el('span', 'field-label', 'من يترجم بهذا المفتاح'), seg];
        if (key.who === 'members') out.push(memberList(key, apply));
        const limits = el('div', 'tl-ahead__range');
        const amount = (label, value, hint) => {
          const f = el('label', 'field');
          const i = el('input', 'field-input');
          Object.assign(i, { type: 'text', inputMode: 'decimal', dir: 'ltr', value: value == null ? '' : String(value), placeholder: hint });
          f.append(el('span', 'field-label', label), i);
          limits.append(f);
          return i;
        };
        const month = amount('سقف الشهر بالدولار', key.monthlyUsd, '10');
        const each = key.who === 'me' ? null : amount('سقف كل عضو', key.memberUsd, 'بلا سقف');
        const number = (i) => { const v = i.value.trim().replace(',', '.'); return v ? Number(v) : null; };
        const save = button('btn btn-secondary btn-block', 'احفظ السقف', () => {
          const monthlyUsd = number(month);
          const memberUsd = each ? number(each) : null;
          if (!(monthlyUsd >= 0) || monthlyUsd === null || (memberUsd !== null && !(memberUsd >= 0))) return toast('اكتب السقف رقمًا بالدولار، مثل 10');
          void apply({ monthlyUsd, ...(each ? { memberUsd } : {}) }, save).then((ok) => { if (ok) toast('حُفظ السقف'); });
        });
        const spent = el('div', 'tl-ahead__summary');
        spent.append(el('strong', null, `صرف هذا الشهر: ${usd(key.spentUsd)}${key.monthlyUsd != null ? ` من ${usd(key.monthlyUsd)}` : ''}`));
        for (const s of key.spend ?? []) { const r = el('small'); r.append(el('bdi', null, s.name ?? 'عضو سابق'), `: ${usd(s.usd)}${s.pages ? ` · ${s.pages} صفحة` : ''}`); spent.append(r); }
        if (key.monthlyUsd != null && key.spentUsd >= key.monthlyUsd) spent.append(el('small', 'tl-ahead__warn', 'وصل السقف: الترجمة متوقفة حتى أول الشهر، أو حتى ترفعه.'));
        out.push(limits, save, spent);
        return out;
      }

      function memberList(key, apply) {
        const list = el('div', 'vs-list');
        const chosen = key.members ?? [];
        list.append(el('p', 'vs-empty', 'نحمّل الأعضاء…'));
        void settle(sync.adminCall('accounts')).then((res) => {
          if (closed) return;
          const members = (res.data?.accounts ?? []).filter((a) => !a.owner && (!a.lifecycle || a.lifecycle === 'ACTIVE'));
          if (!res.ok || !members.length) return list.replaceChildren(el('p', 'vs-empty', res.ok ? 'لا يوجد أعضاء آخرون في خادمك بعد.' : manageError(res, 'تعذّر تحميل الأعضاء.')));
          list.replaceChildren(...members.map((a) => {
            const line = el('label', 'vs-row');
            const copy = el('div', 'vs-row-copy');
            const name = el('strong', null, a.displayName);
            name.dir = 'auto';
            copy.append(name, el('small', null, `صرف ${usd(key.spend?.find((s) => s.userId === a.userId)?.usd)} هذا الشهر`));
            const on = el('input', 'switch-input');
            Object.assign(on, { type: 'checkbox', checked: chosen.includes(a.userId) });
            on.setAttribute('role', 'switch');
            on.onchange = () => void apply({ members: on.checked ? [...chosen, a.userId] : chosen.filter((id) => id !== a.userId) }, on);
            line.append(copy, on);
            return line;
          }));
        });
        return list;
      }

      const head = el('div', 'vs-head');
      head.append(el('h3', null, 'مفتاح الترجمة'), el('p', null, 'نقرأ الحالة…'));
      wrap.append(head);
      void load();
      return () => { closed = true; wipe(); document.removeEventListener('visibilitychange', onHide); };
    });
  }

  return { available, open };
}
