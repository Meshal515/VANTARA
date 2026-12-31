import { BRAND_DEFAULT, liveAccent, onAccent, unifiedLookOn } from '../../v35/appearance.js';
/**
 * شاشة الغرفة («مشاهدة معًا» قبل البدء) داخل المشغّل — للكمبيوتر والجوال.
 *
 *   خلفية: بنر العمل صافيًا بلا ضبابية، وتعتيم من الأسفل فقط.
 *   أعلى: «مشاهدة معًا» ونقطة الاتصال، وزر خروج.
 *   الشعار (أو الاسم) كبيرًا وتحته سطر واحد: النوع · الحلقة · عنوانها.
 *   شريط سفلي واحد: الوجوه متراكبة (المدعو ينبض حتى يدخل) · جملة حالة واحدة حيّة ·
 *   سطر السيرفر «KWM · 720p · جاهز · غيّر» · «⋯» (فيه ديلاي فيديوك) · زر البدء بلون القسم.
 *   عند «ابدأ»: عدّ 3-2-1 مشترك يبدأ بعده الكل في اللحظة نفسها.
 *
 * عرض فقط: كل القرارات عند together-player.js والمشغّل.
 */

import { stateLabel } from '../../v35/together.js';
import { accountWithIdentity, identityFor } from '../../lib/identity.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};
const btn = (cls, html, onClick, label) => {
  const b = el('button', cls);
  b.type = 'button';
  b.innerHTML = html;
  if (label) b.setAttribute('aria-label', label);
  b.onclick = (e) => { e.stopPropagation(); onClick(); };
  return b;
};
const ICON = {
  close: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  more: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M8 5.5 19 12 8 18.5Z"/></svg>',
  server: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="3.5" y="4" width="17" height="6.5" rx="2"/><rect x="3.5" y="13.5" width="17" height="6.5" rx="2"/><path d="M12 7.25h5M12 16.75h5"/></svg>',
  episodes: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M8 10h8M8 14h5"/></svg>',
  clock: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
};

/** «+10.0 ث» / «0 ث». */
export const offsetLabel = (ms) => (ms ? `${ms > 0 ? '+' : '−'}${(Math.abs(ms) / 1000).toFixed(1)} ث` : '0 ث');

/** Resolve only verified account IDs, preserving any image or name chosen by the person. */
const lobbyPerson = (person) => identityFor(person.userId) ? accountWithIdentity({
  ...person,
  displayName: person.displayName === 'صديق' ? null : person.displayName,
}) : person;

/** المدعوون الذين لم يدخلوا بعد (الدعوة «للكل» لا تُعدّ أسماءً). */
export function pendingInvitees(invited, roster, me, personOf) {
  if (!Array.isArray(invited)) return [];
  const inside = new Set(roster.map((r) => r.userId));
  return [...new Set(invited)].filter((id) => typeof id === 'string' && id !== me && !inside.has(id))
    .map((id) => lobbyPerson({ ...personOf(id), userId: id }));
}

/** أسماء قصيرة: «منصور» / «منصور ودحمي» / «منصور ودحمي و2 غيرهم». */
const names = (list) => `${list.slice(0, 2).join(' و')}${list.length > 2 ? ` و${list.length - 2} غيرهم` : ''}`;

/**
 * قاعدة البدء (قرار المالك): «البدء» من المضيف وحده، ولا يُقبل حتى يجهز كل الضيوف على حلقة الغرفة نفسها.
 * جاهز = تقريره على مفتاح الحلقة الحالية بحالة جاهز/متوقف/يشاهد؛ تقرير قديم من حلقة سابقة لا يُحسب.
 */
const READY = new Set(['ready', 'paused', 'playing']);
export function guestsNotReady(roster = [], { me = null, roomKey = null } = {}) {
  return roster.filter((r) => !r.host && r.userId !== me && !(READY.has(r.state) && (roomKey == null || r.mediaKey == null || r.mediaKey === roomKey)));
}

/** هوية السيرفر الثابتة بين الأجهزة في الغرفة («معرّف المصدر|رمز السيرفر»)؛ أندرويد يكوّنها بالصيغة نفسها. */
export const serverKey = (c) => (c?.sourceId && (c.code ?? c.server) ? `${c.sourceId}|${String(c.code ?? c.server).toLowerCase()}` : null);

/**
 * اقتراح سيرفر المضيف في اللوبي (قرار المالك، 19 نوفمبر): إن كان سيرفر المضيف متوفرًا عندك وأنت على غيره، يُعرض
 * عليك بإشعار ثابت «نعم/لا» لا يختفي حتى ترد. «نعم» يجعله سيرفرك، و«لا» يبقيك على اختيارك. لا يُفرض على أحد.
 * الهوية `server` ثابتة بين الأجهزة («معرّف المصدر|رمز السيرفر»)، لا الاسم المعروض.
 * @param {{roster?: Array<{host?: boolean, userId: string, server?: string|null, source?: string|null}>, me?: string|null,
 *   mine?: string|null, available?: Array<{id: string, key: string|null, label?: string}>, declined?: Iterable<string>}} o
 * @returns {{key: string, id: string, label: string}|null}
 */
export function hostServerSuggestion({ roster = [], me = null, mine = null, available = [], declined = [] } = {}) {
  const host = roster.find((r) => r.host);
  if (!host || host.userId === me || !host.server || host.server === mine) return null;
  if (new Set(declined).has(host.server)) return null;
  const match = available.find((c) => c.key === host.server);
  return match ? { key: host.server, id: match.id, label: host.source || match.label || host.server.split('|').pop() } : null;
}

/** رسالة رفض الغرفة لأمر: بانتظار ضيوف لم يجهزوا، أو التحكم للمضيف. */
export function deniedText(d) {
  if (d?.reason === 'not_ready') {
    const who = Array.isArray(d.waiting) ? d.waiting.filter((x) => typeof x === 'string') : [];
    return who.length ? `لا يمكن البدء: بانتظار ${who.slice(0, 3).join(' و')} ${who.length > 1 ? 'يجهزون' : 'يجهز'}` : 'لا يمكن البدء: بانتظار أن يجهز الجميع';
  }
  return 'الغرفة رفضت الأمر: التحكم بالتشغيل للمضيف';
}

/** جملة الحالة الواحدة في الشريط — حيّة وبلا تكرار. */
export function lobbyHeadline({ selectingSource = false, host, me = null, prepared, failed, blocked, connection, roster = [], pending = [], roomKey = null }) {
  if (connection !== 'live') return connection === 'reconnecting' ? 'انقطع الاتصال · نعيد الاتصال…' : 'جاري الاتصال بالغرفة…';
  if (selectingSource) return 'اختر سيرفرك للانضمام للمشاهدة';
  if (blocked) return 'المتصفح يحتاج ضغطة منك لتشغيل الفيديو';
  if (failed) return 'تعذّر سيرفرك · اختر سيرفرًا آخر';
  if (!prepared) return 'نجهّز فيديوك…';
  const others = roster.filter((r) => r.userId !== me);
  const waiting = pending.map((p) => p.displayName);
  const broken = others.filter((r) => r.state === 'failed').map((r) => r.name);
  const preparing = guestsNotReady(others, { me, roomKey }).filter((r) => r.state !== 'failed').map((r) => r.name);
  if (waiting.length) return `${names(waiting)} ${waiting.length > 1 ? 'لم يدخلوا' : 'لم يدخل'} بعد`;
  if (broken.length) return `سيرفر ${names(broken)} تعذّر`;
  if (preparing.length) return `${names(preparing)} ${preparing.length > 1 ? 'يجهّزون' : 'يجهّز'}…`;
  if (!others.length) return host ? 'الفيديو جاهز · ابدأ متى شئت' : 'فيديوك جاهز · بانتظار المضيف';
  return host ? 'الكل جاهز' : 'الكل جاهز · بانتظار المضيف';
}

/**
 * تقدّم امتلاء الشعار 0..1: m.progress من مراحل التجهيز إن وُجد، وإلا زحف زمني هادئ لا يتجاوز 0.9؛ والجاهزية
 * (أول إطار) = 1. لا ينقص أبدًا داخل نفس الحلقة.
 */
function lobbyProgress(host, m) {
  const key = host._lobbyArt?.key;
  if (host._progressKey !== key) { host._progressKey = key; host._progressStart = Date.now(); host._progress = 0; }
  const p = m.prepared ? 1 : Number.isFinite(m.progress) ? Math.min(0.97, Math.max(0, m.progress)) : Math.min(0.9, (Date.now() - host._progressStart) / 20000 * 0.9);
  host._progress = Math.max(host._progress ?? 0, p);
  return host._progress;
}

/** مراحل التجهيز الحقيقية بأسمائها (لا نسبة مزعومة): العتبات من STAGE_PROGRESS في desktop/player.js. */
export const LOBBY_STEPS = [['اتصال', 0.06], ['بيانات الحلقة', 0.16], ['أول قطعة', 0.4], ['تخزين', 0.7], ['أول إطار', 1]];
export function lobbyStep(m, progress) {
  if (m.selectingSource) return { done: 0, text: 'بانتظار سيرفرك' };
  if (m.failed) return { done: 0, text: 'تعذّر سيرفرك' };
  if (m.prepared) return { done: LOBBY_STEPS.length, text: 'جاهز للبدء' };
  const done = LOBBY_STEPS.filter(([, at]) => at < 1 && progress >= at).length;
  return { done, text: `${LOBBY_STEPS[Math.min(done, LOBBY_STEPS.length - 1)][0]}…` };
}

const arabic = (text) => /[؀-ۿ]/.test(String(text ?? ''));

/**
 * قوة التعتيم اليساري (0..1) من إضاءة الثلث الأيسر من البنر. بنر مثل أركين من Cinemeta أبيض ناصع في نصفه الأيسر فيضيع عليه
 * زر الخروج والبطاقة والشريط؛ أما البنر الغامق فلا يُلمس (لا تعتيم ثابت على كل الأعمال: بلاغ المالك).
 * القياس يحتاج صورة بترويسة CORS (metahub تعطيها)؛ بدونها يتعذر القراءة فيبقى البنر كما هو.
 */
export function dimStrength(luma) {
  if (!Number.isFinite(luma)) return 0;
  return Math.min(1, Math.max(0, (luma - 0.45) / 0.25));
}
function measureLeftLuma(src) {
  return new Promise((resolve) => {
    const probe = new Image();
    probe.crossOrigin = 'anonymous';
    probe.decoding = 'async';
    probe.onload = () => {
      try {
        const w = 32, h = 18;
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(probe, 0, 0, w, h);
        const left = Math.round(w * 0.45);
        const px = g.getImageData(0, 0, left, h).data;
        let sum = 0;
        for (let i = 0; i < px.length; i += 4) sum += (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255;
        resolve(sum / (px.length / 4));
      } catch { resolve(NaN); }
    };
    probe.onerror = () => resolve(NaN);
    probe.src = src;
  });
}

/** «★ 8.7 IMDb · 41 دقيقة»: التقييم بمصدره (IMDb للأفلام والمسلسلات) والمدة، وكلاهما اختياري ولا يُخترع. */
export function startFacts(art) {
  const out = [];
  const rating = Number(art?.rating);
  if (rating > 0) out.push({ text: `★ ${rating.toFixed(1)}${art.ratingSource ? ` ${art.ratingSource}` : ''}`, dir: 'ltr' });
  if (art?.duration) out.push({ text: String(art.duration), dir: 'rtl' });
  return out;
}

/**
 * الخلفية والشعار ومعلومات الحلقة. قرار فن واحد (CLAUDE.md): الشعار يُحسم مرة — صورة الشعار إن حُمّلت خلال
 * 1.2 ث، وإلا اسم العمل — ومكانه محجوز ومخفي حتى الحسم، فلا يظهر الاسم ثم يُستبدل بالشعار أمام المستخدم.
 * الامتلاء بطبقتين (رمادية تحت وملوّنة فوق) في اتجاه الكتابة نفسها: الشعار اللاتيني من اليسار، والاسم العربي من اليمين.
 */
function buildArt(m, key) {
  const bg = el('div', 'pl-bg');
  if (m.art.banner) {
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.src = m.art.banner;
    img.onerror = () => img.remove();
    bg.append(img);
    void measureLeftLuma(m.art.banner).then((l) => bg.style.setProperty('--pl-dim', String(dimStrength(l))));
  }
  bg.append(el('i', 'pl-shade'));
  const hero = el('div', 'pl-hero');
  const mark = el('div', 'pl-mark');
  mark.setAttribute('role', 'img');
  mark.setAttribute('aria-label', m.art.title);
  let fill = null, rtl = false, progress = 0;
  const paint = () => {
    if (!fill) return;
    const cut = `${Math.round((1 - progress) * 1000) / 10}%`;
    fill.style.clipPath = rtl ? `inset(0 0 0 ${cut})` : `inset(0 ${cut} 0 0)`;
  };
  const layers = (make, isRtl) => {
    const ghost = make(); ghost.classList.add('pl-ghost');
    fill = make(); fill.classList.add('pl-fill'); fill.setAttribute('aria-hidden', 'true');
    rtl = isRtl;
    mark.replaceChildren(ghost, fill);
    mark.dataset.ready = 'true';
    paint();
  };
  const showName = () => layers(() => { const n = el('h1', 'pl-title', m.art.title); n.dir = 'auto'; return n; }, arabic(m.art.title));
  if (m.art.logo) {
    let settled = false;
    const probe = new Image();
    const decide = (ok) => {
      if (settled) return; settled = true; clearTimeout(timer);
      if (ok) layers(() => { const i = new Image(); i.className = 'pl-logo'; i.alt = ''; i.src = m.art.logo; return i; }, false);
      else showName();
    };
    const timer = setTimeout(() => decide(false), 3000); // أول تحميل للشعار قد يتجاوز ثانية (ظهر الاسم بدله على محاكي الجوال)
    probe.onload = () => decide(probe.naturalWidth > 1);
    probe.onerror = () => decide(false);
    probe.src = m.art.logo;
  } else showName();
  hero.append(mark);
  // النوع صغيرًا، ثم رقم الحلقة بخط كبير واضح، ثم عنوان الحلقة (معزول الاتجاه: «A Shinigami is Born!» لا «!A …»)
  if (m.kindText) hero.append(el('p', 'pl-kind', m.kindText));
  if (m.episodeText && m.episodeText !== m.kindText) hero.append(el('p', 'pl-episode', m.episodeText));
  if (m.art.episodeTitle) { const t = el('bdi', 'pl-episode-title', m.art.episodeTitle); hero.append(t); }
  const steps = el('div', 'pl-steps');
  const bars = el('span', 'pl-step-bars');
  for (let i = 0; i < LOBBY_STEPS.length; i++) bars.append(el('i'));
  const stepText = el('span', 'pl-step-text');
  steps.append(bars, stepText);
  hero.append(steps);
  return { key, bg, hero, setProgress(p, m2) {
    progress = p; paint();
    const { done, text } = lobbyStep(m2, p);
    [...bars.children].forEach((b, i) => { b.className = i < done ? 'is-done' : i === done && !m2.selectingSource && !m2.failed ? 'is-now' : ''; });
    stepText.textContent = text;
  } };
}

/**
 * @param {HTMLElement} host
 * @param {object} m النموذج: art, kindText, episodeText, roster, pending, me, host, prepared, failed, blocked,
 *   connection, server{code,quality}, offset, accent, countdownTo, now()
 * @param {object} a الأفعال: avatar, start, resume, changeServer, leave, setOffset
 */
export function renderLobby(host, m, a) {
  clearInterval(host._countdown);
  const moreOpen = host.querySelector('.pl-more')?.hidden === false;
  host.classList.toggle('is-host', m.host);
  // لون القسم الذي اختاره المستخدم، ونص أزراره بالتباين (أسود على الفاتح، أبيض على الغامق)
  if (m.accent) { host.style.setProperty('--pl-accent', m.accent); host.style.setProperty('--pl-on-accent', /^#[\da-f]{6}$/i.test(m.accent) ? onAccent(m.accent) : '#fff'); }

  // البنر والشعار يُبنيان مرة لكل عمل وحلقة ويبقيان كما هما بين الرسمات (لا إعادة تحميل ولا تبديل الاسم بالشعار من
  // جديد — بلاغ المالك: الشعار «يتحرك ويتكرر»). ما يتغير بعد ذلك تقدّم الامتلاء وحده.
  const artKey = JSON.stringify([m.art.banner, m.art.logo, m.art.title, m.kindText, m.episodeText, m.art.episodeTitle]);
  let art = host._lobbyArt;
  if (!art || art.key !== artKey) art = host._lobbyArt = buildArt(m, artKey);
  // الشعار رمادي ويمتلئ بلونه بقدر تجهيز فيديوك، ويكتمل لحظة جاهزية أول إطار (كشاشة تحميل المشغّل)
  art.setProgress(lobbyProgress(host, m), m);
  host.replaceChildren();

  // الأعلى: «مشاهدة معًا» ونقطة الاتصال · خروج
  const top = el('div', 'pl-top');
  const live = el('span', `pl-live is-${m.connection === 'live' ? 'ok' : 'warn'}`);
  live.append(el('i'), el('span', null, m.connection === 'live' ? 'مشاهدة معًا' : (m.connectionText ?? 'جاري الاتصال…')));
  top.append(live, btn('pl-close', ICON.close, a.leave, 'اطلع من الغرفة'));
  const { bg, hero } = art;

  // الشريط: الوجوه · الحالة والسيرفر · ⋯ والبدء
  const bar = el('div', 'pl-bar');
  const faces = el('div', 'pl-faces');
  const people = [...m.roster].sort((x, y) => Number(y.host) - Number(x.host));
  const shown = [
    ...people.map((r) => ({ person: { userId: r.userId, displayName: r.name, avatarKey: r.avatarKey ?? null }, state: r.state, host: r.host, label: `${r.userId === m.me ? 'أنت' : r.name} · ${r.state === 'failed' ? 'تعذّر السيرفر' : r.state === 'preparing' ? 'يجهّز' : stateLabel(r.state)}` })),
    ...m.pending.map((p) => ({ person: p, state: 'pending', host: false, label: `${p.displayName} · لم يدخل بعد` })),
  ];
  for (const f of shown.slice(0, 5)) {
    const face = el('span', `pl-face is-${f.state}${f.host ? ' is-host' : ''}`);
    face.title = f.label;
    face.setAttribute('aria-label', f.label);
    face.append(a.avatar(lobbyPerson(f.person), 44));
    faces.append(face);
  }
  if (shown.length > 5) faces.append(el('span', 'pl-face pl-more-count', `+${shown.length - 5}`));

  const info = el('div', 'pl-info');
  const status = el('p', `pl-status${m.failed ? ' is-bad' : ''}`, lobbyHeadline(m));
  status.setAttribute('role', 'status');
  const server = el('p', 'pl-server');
  const code = el('bdi', null, m.server?.code ? `${m.server.code}${m.server.quality ? ` · ${m.server.quality}` : ''}` : 'سيرفرك');
  const state = el('span', `pl-server-state is-${m.failed ? 'bad' : m.prepared ? 'ok' : 'warn'}`, m.failed ? 'تعذّر' : m.prepared ? 'جاهز' : 'يتجهّز…');
  server.append(code, el('span', 'pl-dot', '·'), state);
  info.append(status, server);

  const cta = el('div', 'pl-cta');
  const moreBtn = btn('pl-icon', ICON.more, () => { more.hidden = !more.hidden; moreBtn.setAttribute('aria-expanded', String(!more.hidden)); }, 'المزيد');
  moreBtn.setAttribute('aria-expanded', String(moreOpen));
  cta.append(moreBtn);
  if (m.host && a.episodes) cta.append(btn('pl-go pl-episodes', `${ICON.episodes}<span>الحلقات</span>`, a.episodes, 'الحلقات'));
  // زر أزرق واحد في الشاشة = الخطوة التي أنت فيها: السيرفر قبل الاختيار، والبدء بعد الجاهزية
  const picking = Boolean(m.selectingSource) || m.failed;
  const serverText = !picking && m.server?.code ? `${m.server.code}${m.server.quality ? ` · ${m.server.quality}` : ''}` : null;
  const serverBtn = btn(`pl-go pl-choose-server${picking ? ' is-primary' : ''}`, `${ICON.server}${serverText ? `<bdi class="pl-server-val">${serverText.replace(/[<>&]/g, '')}</bdi>` : '<span>اختر سيرفر</span>'}`, a.changeServer, 'اختر السيرفر');
  cta.append(serverBtn);
  if (m.blocked) cta.append(btn('pl-go is-primary', `${ICON.play}<span>تابع معهم</span>`, a.resume));
  else if (m.host) {
    // الضيوف كلهم جاهزون على هذه الحلقة، وإلا فالبدء معطّل (والخادم يرفضه أيضًا)
    const ready = m.prepared && m.connection === 'live' && !picking && guestsNotReady(m.roster, { me: m.me, roomKey: m.roomKey }).length === 0;
    const go = btn(`pl-start${ready ? ' is-primary' : ''}`, '', a.start, 'ابدأ للجميع');
    if (m.art.episodeImage) { const thumb = new Image(); thumb.className = 'pl-start-thumb'; thumb.alt = ''; thumb.decoding = 'async'; thumb.src = m.art.episodeImage; thumb.onerror = () => thumb.remove(); go.append(thumb); }
    const playDot = el('span', 'pl-start-play'); playDot.innerHTML = ICON.play;
    go.append(playDot, el('span', 'pl-start-label', 'البدء'));
    // التقييم والمدة بسطر صغير في أسفل البطاقة نفسها (لا تحت عنوان الحلقة)
    const facts = startFacts(m.art);
    if (facts.length) {
      const meta = el('span', 'pl-start-meta');
      facts.forEach((f, i) => { if (i) meta.append(el('i', null, '·')); const b = el('bdi', null, f.text); b.dir = f.dir; meta.append(b); });
      go.append(meta);
    }
    go.disabled = !ready;
    cta.append(go);
  } else cta.append(el('span', 'pl-wait', 'بانتظار المضيف'));
  bar.append(faces, info, cta);

  // «⋯»: ديلاي فيديوك (نادر الاستعمال، فمكانه هنا لا في الواجهة)
  const more = el('div', 'pl-more');
  more.hidden = !moreOpen;
  const row = el('div', 'pl-more-row');
  const label = el('span', 'pl-more-label');
  label.append(el('b', null, 'ديلاي فيديوك'), el('small', null, 'لك وحدك · إذا مصدرك متقدّم أو متأخر عنهم'));
  const step = el('div', 'pl-step');
  step.dir = 'ltr';
  const out = el('output', null, offsetLabel(m.offset));
  out.setAttribute('aria-live', 'polite');
  step.append(btn('pl-step-btn', '−', () => a.setOffset(m.offset - 500), 'أخّر فيديوك نصف ثانية'), out, btn('pl-step-btn', '+', () => a.setOffset(m.offset + 500), 'قدّم فيديوك نصف ثانية'));
  row.append(label, step);
  if (m.offset) row.append(btn('pl-link', 'صفّر', () => a.setOffset(0), 'إلغاء الديلاي'));
  more.append(row);

  // اقتراح سيرفر المضيف: إشعار ثابت فوق الشريط حتى ترد بنعم أو لا (لا يختفي وحده)
  const extra = [];
  if (m.suggestion && a.acceptSuggestion && a.declineSuggestion) {
    const note = el('div', 'pl-suggest');
    note.setAttribute('role', 'alertdialog');
    note.setAttribute('aria-label', 'سيرفر المضيف');
    const text = el('p', 'pl-suggest-text');
    const name = el('bdi', null, m.suggestion.label);
    text.append('المضيف يشاهد على ', name, '، وهو متوفر عندك. أتريد السيرفر نفسه؟');
    const yes = btn('pl-go is-primary', '<span>نعم</span>', a.acceptSuggestion, 'نعم، استخدم سيرفر المضيف');
    const no = btn('pl-go', '<span>لا</span>', a.declineSuggestion, 'لا، أبقَ على سيرفري');
    const acts = el('div', 'pl-suggest-acts');
    acts.append(yes, no);
    note.append(text, acts);
    extra.push(note);
  }
  host.append(bg, top, hero, more, ...extra, bar);

  // العدّ التنازلي المشترك: رقم كبير فوق كل شيء حتى لحظة البدء
  if (m.countdownTo && m.now) {
    const count = el('div', 'pl-count');
    count.setAttribute('role', 'timer');
    const num = el('b');
    count.append(num, el('span', null, 'نبدأ مع بعض'));
    host.append(count);
    host.classList.add('is-counting');
    const tick = () => {
      const left = Math.ceil((m.countdownTo - m.now()) / 1000);
      if (left <= 0) { clearInterval(host._countdown); count.remove(); host.classList.remove('is-counting'); return; }
      if (num.textContent !== String(left)) { num.textContent = String(left); num.classList.remove('is-tick'); void num.offsetWidth; num.classList.add('is-tick'); }
    };
    tick();
    host._countdown = setInterval(tick, 100);
  } else host.classList.remove('is-counting');
}

/** لون الغرفة: لون القسم كما اختاره المستخدم في المظهر (لا ألوان ثابتة). */
export function sectionAccent(kind) {
  const section = kind === 'cinema' ? 'cinema' : kind === 'manga' ? 'manga' : 'anime';
  try { return liveAccent(section, { unified: unifiedLookOn() }); } catch { return BRAND_DEFAULT; }
}
