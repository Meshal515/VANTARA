/**
 * «أبلغ عن مشكلة» (قرار المالك 30 ديسمبر 2026): خانة نص واحدة لأي قسم، بلا أنواع ولا قوائم. تُرسل عملية طابور `report.send`
 * فتعمل بلا اتصال ولا تتكرر، ويحوّلها الخادم إشعارًا لمالكه. يُقال «أُرسل» بعد إقرار الخادم فقط. والحساب المحلي بلا وجهة:
 * النص يُنسخ أو يُشارك.
 */
import { clientVersionHeaders } from '../lib/config.js';
import { notificationData } from '../lib/notifications.js';

export const FEATURE = 'report.send';
export const REPORT_MAX = 2000;
/** يطابق REPORTS_PER_DAY في الخادم: ما زاد يُوقف هنا قبل الإرسال، فلا يُرفض بعد أن كُتب. */
export const REPORTS_PER_DAY = 10;
/** بعدها لا ننتظر الإقرار: نقول إنه محفوظ. */
export const CONFIRM_WAIT_MS = 6000;

const PLATFORM = { android: 'أندرويد', windows: 'ويندوز', web: 'المتصفح' };
const place = ({ s, p, v }) => [s, PLATFORM[p], v ? `إصدار ${v}` : null].filter(Boolean).join(' · ');
const utcDay = () => Math.floor(Date.now() / 86_400_000);

/** المسودة وعدد بلاغات اليوم، لكل حساب على كل خادم. */
function memory(sync) {
  const key = `vantara.report.v1:${sync.serverId ?? 'local'}:${sync.user?.userId ?? ''}`;
  const read = () => { try { return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}; } catch { return {}; } };
  const write = (patch) => { try { localStorage.setItem(key, JSON.stringify({ ...read(), ...patch })); } catch { /* تخزين محجوب: المسودة لهذه الورقة فقط */ } };
  return {
    draft: () => String(read().draft ?? ''),
    saveDraft: (draft) => write({ draft }),
    today: () => (read().day === utcDay() ? Number(read().sent) || 0 : 0),
    count() { write({ day: utcDay(), sent: this.today() + 1 }); },
  };
}

/** حال العملية حتى يحكم فيها الخادم: `onSettled('committed' | 'rejected')` مرة واحدة. */
function follow(sync, opId, onSettled) {
  let off = null;
  const userId = sync.user?.userId;
  const check = () => {
    if (sync.user?.userId !== userId) { off?.(); return true; } // خرج من حسابه: طابوره حُفظ له، ولا يُقال «أُرسل»
    const state = sync.opState(opId);
    if (state === 'pending') return false;
    off?.();
    onSettled(state);
    return true;
  };
  if (!check()) off = sync.onChange(check);
}

async function copy(text, toast) {
  try { await navigator.clipboard.writeText(text); toast('نُسخ النص'); } catch { toast('تعذّر النسخ'); }
}

/** @param {{ sync: object, openSheet: Function, closeSheet: Function, el: Function, toast: Function, screen: string }} o */
export function openReport({ sync, openSheet, closeSheet, el, toast, screen }) {
  const saved = memory(sync);
  const headers = clientVersionHeaders();
  const about = { s: String(screen).slice(0, 160), p: headers['x-vantara-platform'], v: headers['x-vantara-version'] ?? null };
  openSheet((body) => {
    const note = el('textarea', 'search-input share-note');
    note.rows = 6;
    note.maxLength = REPORT_MAX;
    note.placeholder = 'اكتب المشكلة…';
    note.setAttribute('aria-label', 'المشكلة');
    note.value = saved.draft();
    const line = el('p', 'an-note');
    line.style.margin = '10px 0 14px';
    const button = (label, run, cls = 'btn btn-primary btn-block') => {
      const b = el('button', cls, label);
      b.type = 'button';
      b.onclick = run;
      return b;
    };
    const written = () => note.value.trim();
    let paint;
    note.oninput = () => { saved.saveDraft(note.value); paint(); };
    body.append(el('h3', null, 'أبلغ عن مشكلة'), note, line);

    if (sync.localMode) {
      line.textContent = 'حسابك محلي بلا خادم، فلا أحد يستقبل البلاغ هنا. انسخه أو شاركه مع من تريد.';
      const text = () => `${written()}\n\n${place(about)}`;
      const actions = [button('نسخ', () => void copy(text(), toast))];
      if (navigator.share) {
        actions.push(button('مشاركة', () => void navigator.share({ text: text() }).catch((e) => { if (e?.name !== 'AbortError') toast('تعذّرت المشاركة'); }), 'btn btn-secondary btn-block'));
      }
      body.append(...actions);
      paint = () => { for (const b of actions) b.disabled = !written(); };
      paint();
      return;
    }

    const attached = `يصل مالك الخادم باسمك، ومعه: ${place(about)}`;
    let blocked = null;
    const send = button('إرسال', () => {
      const text = written();
      if (!text || blocked) return;
      let opId;
      try {
        opId = sync.enqueue(FEATURE, { text, screen: about.s, platform: about.p, version: about.v }, { requireDurable: true });
      } catch {
        toast('تعذّر حفظ البلاغ على الجهاز. نصك باقٍ هنا');
        return;
      }
      saved.saveDraft('');
      saved.count();
      closeSheet();
      const waiting = setTimeout(() => toast('محفوظ وسيُرسل عند الاتصال'), navigator.onLine === false ? 0 : CONFIRM_WAIT_MS);
      follow(sync, opId, (state) => {
        clearTimeout(waiting);
        if (state === 'committed') toast('أُرسل لمالك الخادم');
        else {
          if (!saved.draft()) saved.saveDraft(text); // النص لا يضيع مع الرفض
          toast('لم يقبله الخادم. نصك باقٍ في «أبلغ عن مشكلة»');
        }
      });
    });
    paint = () => { line.textContent = blocked ?? attached; send.disabled = Boolean(blocked) || !written(); };
    const judge = () => {
      if (saved.today() >= REPORTS_PER_DAY) return `أرسلت ${REPORTS_PER_DAY} بلاغات اليوم، وهذا الحد. نصك محفوظ، أرسله غدًا.`;
      return sync.supports(FEATURE) ? null : 'خادمك يحتاج تحديثًا قبل أن يستقبل البلاغات. نصك محفوظ.';
    };
    blocked = judge();
    body.append(send);
    paint();
    // خادم حُدّث للتو: ما أعلنه من قبل قديم. يُسأل مرة قبل أن يُحكم عليه
    if (!sync.supports(FEATURE)) {
      blocked = 'نسأل خادمك…';
      paint();
      void Promise.resolve(sync.pull()).catch(() => {}).then(() => {
        blocked = judge();
        if (!sync.supports(FEATURE) && sync.health().lastError) blocked = 'تعذّر الوصول إلى خادمك الآن. نصك محفوظ، حاول بعد قليل.';
        paint();
      });
    }
  });
}

/** بلاغ وصل المالك: النص كاملًا، ومن أي شاشة وإصدار. نص من عضو: textContent فقط. */
export function openReceivedReport({ row, from, openSheet, el, toast }) {
  openSheet((body) => {
    const text = String(row.body ?? '');
    const p = el('p', null, text);
    p.dir = 'auto';
    p.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere';
    const b = el('button', 'btn btn-secondary btn-block', 'نسخ');
    b.type = 'button';
    b.onclick = () => void copy(text, toast);
    body.append(el('h3', null, `بلاغ من ${from}`), p, el('p', 'an-note', place(notificationData(row) ?? {})), b);
  });
}
