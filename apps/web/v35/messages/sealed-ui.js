/**
 * ما يراه صاحب الحساب من التشفير: سطر يقوله، وتذكير بالرقم السري بعد أن يصير عنده ما يستحق أن يبقى، وفتح رسائله على
 * جهاز جديد. لا مصطلح هنا (مفتاح، بصمة، هوية): «مقفلة» و«رقم سري» و«جهازك الآخر» وحدها.
 */
import { PIN_MIN, cleanPin, weakPin } from '../../lib/conversations.js';
import { reveal } from '../motion-system.js';
import { el } from '../social-kit.js';
import { button } from './bits.js';

export const SEALED_LINE = 'رسائلكما مشفّرة بين الطرفين';
const GROUP_LINE = 'رسائل المجموعة مشفّرة بين أعضائها';
const clock = (at) => new Date(at).toLocaleTimeString('ar-SA-u-nu-latn', { hour: 'numeric', minute: '2-digit' });
/** سبب الرفض بما يفعله الشخص بعده. */
export function refusal(error, kind = 'pin') {
  switch (error?.code) {
    case 'weak': return 'سهل التخمين. اختر غير المتتابع والمكرر';
    case 'bad_code': return kind === 'pair' ? 'الرمز غير صحيح. انقله من جهازك الآخر كما هو' : error.left === null ? 'الرقم غير صحيح' : error.left === 1 ? 'الرقم غير صحيح. بقيت لك محاولة واحدة' : `الرقم غير صحيح. بقي لك ${error.left} ${error.left > 10 ? 'محاولة' : 'محاولات'}`;
    case 'locked': return `محاولات كثيرة. جرّب بعد ${error.until && error.until - Date.now() < 86_000_000 ? clock(error.until) : 'يوم'}`;
    case 'not_found': return kind === 'pair' ? 'انتهى هذا الرمز. اطلب رمزًا جديدًا من جهازك الآخر' : 'لم تضع رقمًا سريًا لهذا الحساب';
    case 'lost': return 'لم يعد الخادم يستطيع فتحها بهذا الرقم. استعمل جهازك الآخر';
    case 'unavailable': return 'هذا الجهاز لا يحفظ المفاتيح. افتح فانتارا من جهاز آخر';
    default: return 'تعذّر الوصول إلى الخادم. جرّب بعد قليل';
  }
}

export function createSealedUi({ ctx, store, bits }) {
  const chat = () => store.sealed;
  const text = (cls, value, tag = 'p') => el(tag, cls, value);
  const act = (cls, label, fn) => { const b = button(cls, '', '', fn); b.textContent = label; return b; };

  /** حقل الرقم أو الكلمة: يُرى ما كُتب إن أراد، والخطأ تحته لا في إشعار يختفي. */
  function secretField({ label, onEnter }) {
    const box = el('div', 'sl-field');
    const input = el('input');
    Object.assign(input, { type: 'password', autocomplete: 'off', placeholder: label, dir: 'rtl', spellcheck: false, maxLength: 64 });
    input.setAttribute('aria-label', label);
    const eye = button('sl-eye', bits.icon('eye', { size: 21 }), 'أظهر ما كتبت', () => { const open = input.type === 'password'; input.type = open ? 'text' : 'password'; eye.innerHTML = bits.icon(open ? 'eyeOff' : 'eye', { size: 21 }); eye.setAttribute('aria-label', open ? 'أخفِ ما كتبت' : 'أظهر ما كتبت'); });
    input.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); onEnter(); } };
    box.append(input, eye);
    return { box, input };
  }
  const say = (note, message, bad = true) => { note.textContent = message; note.classList.toggle('is-bad', bad); note.hidden = !message; if (bad && message) reveal([note]); };
  /** الاشتقاق يأخذ نحو ثانية على جوال: الزر يقول إنه يعمل، ولمسة ثانية لا تبدأ أخرى. */
  async function busy(b, work) { if (b.disabled) return; const was = b.textContent; b.disabled = true; b.textContent = 'لحظة…'; try { await work(); } finally { b.disabled = false; b.textContent = was; } }

  function pinSheet({ done } = {}) {
    ctx.openSheet((body) => {
      body.classList.add('ms-sheet', 'sl-sheet');
      const note = text('sl-note', ''); note.hidden = true; note.setAttribute('role', 'alert');
      const go = act('ms-primary ms-primary--wide', 'احفظ الرقم', () => void save());
      const first = secretField({ label: 'رقم أو كلمة، ستة على الأقل', onEnter: () => again.input.focus() });
      const again = secretField({ label: 'اكتبه مرة ثانية', onEnter: () => void save() });
      const save = () => busy(go, async () => {
        const pin = cleanPin(first.input.value);
        if (pin.length < PIN_MIN) { say(note, 'ستة على الأقل'); first.input.focus(); return; }
        if (weakPin(pin)) { say(note, refusal({ code: 'weak' })); first.input.focus(); return; }
        if (pin !== cleanPin(again.input.value)) { say(note, 'الاثنان غير متطابقين'); again.input.focus(); return; }
        try { await chat().setPin(pin); ctx.closeSheet(); ctx.toast('حُفظ الرقم. رسائلك تعود إليك على أي جهاز'); done?.(); } catch (error) { say(note, refusal(error)); }
      });
      body.append(text('', chat().pinned ? 'غيّر الرقم السري' : 'رقم سري لرسائلك', 'h3'),
        text('ms-send-note', 'تكتبه على جهازك الجديد فتعود رسائلك. لا يعرفه الخادم ولا نستطيع استعادته، فاختر ما لا تنساه. والكلمة الطويلة أقوى من الأرقام.'),
        first.box, again.box, note, go);
      first.input.focus({ preventScroll: true });
    });
  }

  /** رمز يُنقل إلى الجهاز الجديد. */
  function pairSheet() {
    ctx.openSheet((body) => {
      body.classList.add('ms-sheet', 'sl-sheet');
      const code = text('sl-code', '', 'output'), note = text('ms-send-note', 'نجهّز الرمز…');
      code.dir = 'ltr';
      body.append(text('', 'افتح رسائلك على جهاز آخر', 'h3'), note, code);
      void chat().pairCode().then((value) => { code.textContent = value; note.textContent = 'اكتبه هناك حين يطلب الجهاز فتح رسائلك. يعمل عشر دقائق ومرة واحدة.'; }, (error) => { note.textContent = refusal(error, 'pair'); });
    });
  }

  function confirmFresh() {
    ctx.openSheet((body) => {
      body.classList.add('ms-sheet');
      const go = act('ms-danger', 'ابدأ من جديد', () => void busy(go, async () => { try { await chat().startOver(); ctx.closeSheet(); } catch (error) { ctx.toast(refusal(error)); } }));
      const row = el('div', 'ms-send-row');
      row.append(act('ms-second', 'ارجع', () => ctx.closeSheet()), go);
      body.append(text('', 'تبدأ من جديد؟', 'h3'), text('ms-send-note', 'الرسائل السابقة لن تُفتح على هذا الجهاز أبدًا. وأصدقاؤك يُقال لهم إنك بدأت من جهاز جديد.'), row);
    });
  }

  /** مكان حقل الكتابة على جهاز لا يملك مفتاح الحساب. */
  function lockCard() {
    const box = el('section', 'sl-lock');
    const state = chat().status;
    if (state === 'unavailable') { box.append(text('', 'الخاص لا يعمل على هذا الجهاز', 'b'), text('', 'لا يستطيع حفظ مفاتيح رسائلك، فلا نرسل ما قد تفقده. افتح المحادثة من جهاز آخر.')); return box; }
    let kind = chat().pinned === false ? 'pair' : 'pin';
    const draw = () => {
      box.replaceChildren();
      const note = text('sl-note', ''); note.hidden = true; note.setAttribute('role', 'alert');
      const go = act('ms-primary', 'افتح', () => void open());
      const field = secretField({ label: kind === 'pin' ? 'رقمك السري' : 'الرمز من جهازك الآخر', onEnter: () => void open() });
      if (kind === 'pair') { field.input.type = 'text'; field.input.dir = 'ltr'; field.input.autocapitalize = 'characters'; field.box.querySelector('.sl-eye').remove(); }
      const open = () => busy(go, async () => {
        const value = field.input.value;
        if (!value.trim()) { field.input.focus(); return; }
        try { await (kind === 'pin' ? chat().unlockWithPin(value) : chat().unlockWithPair(value)); ctx.toast('عادت رسائلك'); } catch (error) { say(note, refusal(error, kind)); field.input.focus(); }
      });
      const row = el('div', 'ms-send-row'); row.append(field.box, go);
      const other = el('div', 'sl-other');
      other.append(act('sl-link', kind === 'pin' ? 'عندي جهاز آخر' : 'عندي رقم سري', () => { kind = kind === 'pin' ? 'pair' : 'pin'; draw(); }), act('sl-link', 'ابدأ من جديد', confirmFresh));
      box.append(text('', 'رسائلك السابقة مقفلة', 'b'), text('', kind === 'pin' ? 'هذا جهاز جديد. اكتب رقمك السري لتعود إليك.' : 'من جهازك الآخر: افتح معلومات أي محادثة، ثم «افتح رسائلي على جهاز آخر».'), row, note, other);
    };
    draw();
    return box;
  }

  /** التذكير بالنص الذي اعتمده المالك (1 يناير 2027). */
  function pinCard() {
    const box = el('section', 'sl-pin');
    box.innerHTML = bits.icon('lock', { size: 22 });
    const copy = el('div', 'sl-pin-copy');
    copy.append(text('', SEALED_LINE, 'b'), text('', 'لا يقرؤها أحد غيركما. أضف رقمًا سريًا لتبقى رسائلك وتعود إليك حتى لو غيّرت جهازك.'));
    const row = el('div', 'sl-pin-row');
    row.append(act('ms-primary', 'أضف رقمًا سريًا', () => pinSheet()), act('sl-link', 'لاحقًا', () => chat().pinLater()));
    copy.append(row);
    box.append(copy);
    return box;
  }

  return {
    /** سطر أعلى المحادثة. */
    line(c) { const p = el('p', 'sl-line'); p.innerHTML = bits.icon('lock', { size: 15 }); p.append(el('span', null, c.kind === 'group' ? GROUP_LINE : SEALED_LINE)); return p; },
    /** ما يقف عند حقل الكتابة: `lock` مكانه، و`pin` فوقه، أو null. */
    stand(c) {
      const engine = chat();
      if (!c?.sealed || !engine) return null;
      if (engine.status === 'locked' || engine.status === 'unavailable') { void engine.askPin(); return `lock:${engine.status}:${engine.pinned}`; }
      if (engine.sentCount >= 5) void engine.askPin();
      return engine.pinDue ? 'pin' : null;
    },
    node: (stand) => (stand === 'pin' ? pinCard() : lockCard()),
    /** سطر تحت رسالة لم تصل: لماذا، وما يُفعل. */
    waiting(m, name) {
      if (m.failed) {
        const box = el('span', 'sl-failed');
        box.append(el('span', null, m.failed === 'too_large' ? 'امتلأت مساحتك على الخادم' : 'لم تُرسل'), act('sl-link', 'أعد الإرسال', () => void chat().resend(m.id)), act('sl-link is-danger', 'احذف', () => void chat().discard(m.id)));
        return box;
      }
      return m.waiting === 'peer' ? el('span', 'sl-wait', `تصل ${name} بعد تحديث فانتارا`) : null;
    },
    unheard: (c) => Boolean(c.sealed && c.kind === 'direct' && chat() && chat().status === 'ready' && !chat().hears(c.with)),
    changedAt: (c) => (c.sealed && c.kind === 'direct' ? chat()?.changedAt(c.with) ?? null : null),
    /** أسطر «معلومات المحادثة». */
    actions(c, add) {
      const engine = chat();
      if (!c.sealed || !engine || engine.status !== 'ready') return;
      void engine.askPin();
      add('lock', engine.pinned ? 'غيّر الرقم السري لرسائلك' : 'أضف رقمًا سريًا لرسائلك', () => pinSheet());
      add('device', 'افتح رسائلي على جهاز آخر', pairSheet);
    },
  };
}
