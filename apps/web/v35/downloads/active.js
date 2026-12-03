// Extracted from downloads.js (createDownloadsUI) by tools/agent/module-split.mjs factory.
// Closure inputs: stable = destructured once; live = read through $ctx getters so reassignments stay visible.
import { ERROR_LABEL, STATES, STATE_LABEL, unitLabel } from '../../lib/downloads/model.js';
import { artUrl } from '../../lib/downloads/art.js';
import { etaSeconds, formatEta, formatProgressBytes, formatSpeed } from '../../lib/downloads/units.js';
import { glyph } from '../icons.js';

export function createDownloadsActive($ctx) {
  const { el, ltr, openInfo, openQueueManage, openSettings, selectable, updateRow, view } = $ctx;
  // live: ctx

  function summaryBar() {
    const bar = el('div', 'dl-summary');
    bar.id = 'dlSummary';
    const text = el('span', 'dl-summary-text');
    const btn = el('button', 'dl-summary-btn');
    btn.type = 'button';
    btn.onclick = () => {
      const s = $ctx.ctx.manager.summary();
      if (s.active + s.waiting > 0) $ctx.ctx.manager.pauseAll();
      else $ctx.ctx.manager.resumeAll();
    };
    const settings = el('button', 'icon-btn dl-summary-settings');
    settings.type = 'button';
    settings.setAttribute('aria-label', 'إعدادات التحميل');
    settings.innerHTML = glyph('sliders', { size: 20 });
    settings.onclick = () => openSettings();
    const more = el('button', 'icon-btn dl-summary-more');
    more.type = 'button';
    more.setAttribute('aria-label', 'إدارة التحميلات');
    more.innerHTML = glyph('more', { size: 20 });
    more.onclick = () => openQueueManage();
    bar.append(text, btn, more, settings);
    return bar;
  }

  // ‹2› stateful statements in between stay in downloads.js
  function thumb(item) {
    const t = el('span', 'dl-thumb');
    if (item.work.color) t.style.setProperty('--work-color', item.work.color);
    const img = el('img');
    img.alt = '';
    img.decoding = 'async';
    // لا loading=lazy مع إخفاء: المتصفح لا يحمّل صورة كسولة مخفية أبدًا (كان الغلاف لا يظهر في الصف)
    img.onload = () => img.classList.add('is-loaded');
    t.append(img);
    void artUrl($ctx.ctx.store, item.work.ref, 'cover').then((u) => {
      const src = u ?? (navigator.onLine !== false ? item.work.cover : null);
      if (src) img.src = src;
    });
    return t;
  }

  function row(item) {
    const r = el('div', 'dl-row');
    r.dataset.id = item.id;
    r.dataset.section = item.section;
    const main = el('div', 'dl-main');
    const title = el('b', 'dl-title', item.work.title);
    title.dir = 'auto';
    const unit = el('span', 'dl-unit');
    const bar = el('div', 'dl-bar');
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', `${item.work.title} — ${unitLabel(item)}`);
    const fill = el('i');
    bar.append(fill);
    const meta = el('div', 'dl-meta');
    main.append(title, unit, bar, meta);
    const ctl = el('button', 'dl-ctl');
    ctl.type = 'button';
    ctl.onclick = (e) => {
      e.stopPropagation();
      const cur = $ctx.ctx.manager.get(item.id);
      if (!cur) return;
      if (cur.state === STATES.paused || cur.state === STATES.failed || cur.state === STATES.noSpace) $ctx.ctx.manager.resume(cur.id);
      else $ctx.ctx.manager.pause(cur.id);
    };
    const info = el('button', 'dl-info');
    info.type = 'button';
    info.setAttribute('aria-label', 'تفاصيل التنزيل');
    info.innerHTML = glyph('info', { size: 20 });
    info.onclick = (e) => {
      e.stopPropagation();
      openInfo(item.id);
    };
    r.append(thumb(item), main, ctl, info);
    selectable(r, 'queue', item.id, () => openInfo(item.id));
    view.rows.set(item.id, { r, unit, bar, fill, meta, ctl, last: '' });
    updateRow(item.id);
    return r;
  }

  // ‹3› stateful statements in between stay in downloads.js
  /**
   * المسارات بأسمائها: «العربية · OpenSubtitles» لا «ar، ar، ar». المتكرر يُجمع بعدده («العربية · Subsource ×3»).
   */
  function trackList(list, unsaved) {
    if (!list?.length) return null;
    let names;
    try { names = new Intl.DisplayNames(['ar'], { type: 'language' }); } catch { names = null; }
    const lang = (code) => {
      const c = String(code ?? '').trim();
      const tag = { ara: 'ar', arabic: 'ar', eng: 'en', english: 'en' }[c.toLowerCase()] ?? c;
      try { return (tag && /^[a-z]{2,3}(-[a-z0-9]+)?$/i.test(tag) && names?.of(tag)) || c || 'غير محددة'; } catch { return c || 'غير محددة'; }
    };
    const counts = new Map();
    for (const t of list) {
      const x = typeof t === 'string' ? { lang: t } : t;
      const text = `${lang(x.lang)}${x.label ? ` · ${x.label}` : ''}${x.saved === false ? ` (${unsaved})` : ''}`;
      counts.set(text, (counts.get(text) ?? 0) + 1);
    }
    return [...counts].map(([text, n]) => (n > 1 ? `${text} ×${n}` : text)).join('، ');
  }

  /** السبب التقني مقروءًا: رموز HTTP بمعناها، ولا تكرار لما قاله العنوان. */
  function failureDetail(error, label) {
    const raw = String(error?.message ?? '').trim();
    if (!raw || raw === label) return null;
    // رسائل المتصفح العامة («Failed to fetch») لا تضيف لـ«انقطع الاتصال» شيئًا
    if (/^(?:TypeError:\s*)?(?:Failed to fetch|NetworkError\b|Load failed|network error|aborted)/i.test(raw)) return null;
    const http = /HTTP (\d{3})/.exec(raw)?.[1];
    const meaning = { 400: 'طلب مرفوض من الخادم', 401: 'الخادم يطلب تسجيل دخول', 403: 'الخادم منع الوصول (حماية أو رابط منتهي)', 404: 'الملف غير موجود عند المصدر', 405: 'الخادم لا يقبل هذا النوع من الطلبات', 410: 'الرابط حُذف أو انتهى', 429: 'كثرة طلبات — الخادم يطلب التمهّل', 451: 'المحتوى محجوب قانونيًا في هذه المنطقة' }[http];
    // الرمز وحدة واحدة باتجاهها (LRI…PDI) ومسافة لا تنكسر: لا «(HTTP» في سطر و«404)» في آخر
    const text = meaning && !raw.includes(meaning) ? `${meaning} · \u2066HTTP\u00a0${http}\u2069` : raw;
    return text.length > 120 ? `${text.slice(0, 117)}…` : text;
  }

  function metaLine(item, ratio) {
    const out = [];
    if (item.state === STATES.failed || item.state === STATES.noSpace) {
      const label = item.state === STATES.noSpace ? STATE_LABEL.no_space : ERROR_LABEL[item.error?.code] ?? ERROR_LABEL.UNKNOWN;
      out.push(el('span', 'dl-state is-bad', label));
      // السبب الفعلي تحت العنوان («الملف غير موجود عند المصدر (HTTP 404)»)، لا «المصدر رفض الطلب» وحده
      const why = failureDetail(item.error, label);
      if (why) {
        const d = el('span', 'dl-why', why);
        // سبب عربي فيه «HTTP 404»: اتجاه ثابت من اليمين، فلا تنقلب الأقواس والرقم
        d.dir = /^[\u0600-\u06FF]/.test(why) ? 'rtl' : 'auto';
        out.push(el('span', 'dl-break'), d);
      }
      return out;
    }
    if (item.state !== STATES.downloading) out.push(el('span', `dl-state${item.state === STATES.reconnecting ? ' is-warn' : ''}`, STATE_LABEL[item.state] ?? item.state));
    // «يجهّز المصدر» لا يبقى صامتًا: كم سيرفرًا جاهزًا وكم يُفحص، أو أنه يفحص الملف
    if (item.state === STATES.resolving && item.stage) {
      const st = el('span', 'dl-stage', item.stage);
      st.dir = 'auto';
      out.push(st);
    }
    if (item.state === STATES.reconnecting && item.error?.message) {
      const why = failureDetail(item.error, null);
      if (why) out.push(el('span', 'dl-break'), Object.assign(el('span', 'dl-why', why), { dir: /^[\u0600-\u06FF]/.test(why) ? 'rtl' : 'auto' }));
    }
    if (item.kind === 'manga') {
      if (item.pagesTotal) out.push(ltr(el, `${item.pages ?? 0}/${item.pagesTotal}`), el('span', null, 'صفحة'));
    } else if (item.bytes > 0 || item.total > 0) out.push(ltr(el, formatProgressBytes(item.bytes, item.total)));
    if (ratio != null && item.state === STATES.downloading) out.push(ltr(el, `${Math.floor(ratio * 100)}%`, 'dl-pct'));
    if (item.state === STATES.downloading) {
      // سطر ثانٍ للسرعة والوقت: لا نقطة فاصلة معلّقة في أول السطر حين يلتف
      out.push(el('span', 'dl-break'));
      const speed = formatSpeed(item.speed);
      if (speed) out.push(ltr(el, speed, 'dl-speed'));
      if (item.torrent) out.push(el('span', null, `${item.torrent.peers} ${item.torrent.peers === 1 ? 'مشارك' : 'مشاركين'}`));
      const eta = item.kind === 'manga' ? null : formatEta(etaSeconds({ done: item.bytes, total: item.total, rate: item.speed, stable: item.stable }));
      if (eta) out.push(el('span', 'dl-eta', `متبقٍ ${eta.replace(/^نحو /, 'نحو ')}`));
    }
    // فاصل هادئ بين الأجزاء
    const joined = [];
    out.forEach((n, i) => {
      const prev = out[i - 1];
      if (i && n.textContent !== 'صفحة' && !n.classList.contains('dl-break') && !prev?.classList.contains('dl-break')) joined.push(el('span', 'dl-dot', '·'));
      joined.push(n);
    });
    if (joined.at(-1)?.classList.contains('dl-break')) joined.pop();
    return joined;
  }

  return { metaLine, row, summaryBar, trackList };
}
