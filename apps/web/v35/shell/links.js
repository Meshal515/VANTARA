/**
 * «حسابات أخرى»: سطر لكل خدمة في «المزامنة والنسخ»، وصفحة لكل واحدة. قبل الربط زر واحد، وبعده ما سيحدث قبل أن يحدث،
 * ثم ما يتزامن واتجاهه. المحرك في lib/link/index.js.
 */
import { setPref } from '../../lib/prefs.js';
import { countLabel } from '../plural.js';
import { available } from '../../lib/secret-store.js';
import { DIRECTIONS, createLinks, linkPref, linkReturn } from '../../lib/link/index.js';
import { SERVICES, canLink, offered } from '../../lib/link/services.js';

export const LINK_PAGES = Object.freeze({ linkAnilist: 'anilist', linkMal: 'mal', linkTrakt: 'trakt' });
const pageOf = (id) => Object.keys(LINK_PAGES).find((k) => LINK_PAGES[k] === id);
const WORDS = 'ربط مزامنة قائمة حساب آخر تقييم مكتبة';
/** كل عطل بكلامه وما يفعله الشخص. */
const SAYS = {
  offline: 'انقطع الاتصال قبل أن تكتمل', expired: 'انتهى الربط. اربطه من جديد', busy: 'الخدمة مزدحمة. حاول بعد دقيقة', service: 'الخدمة لا ترد الآن', paste: 'هذا ليس الرمز كاملًا. انسخه كله',
  state: 'هذا الرجوع ليس من طلبك. ابدأ الربط من هنا', refused: 'لم تكتمل الموافقة', late: 'انتهى وقت الرمز. ابدأ من جديد', storage: 'جهازك لم يحفظ الربط', 'signed-out': 'ادخل حسابك أولًا',
};
const says = (error) => SAYS[error?.code ?? error] ?? SAYS.service;
const works = (n) => countLabel(n, 'work');
/** «يصلك 118 عملًا، ويُرسل عملان». ما ليس فيه شيء لا يُذكر. */
const moved = ({ arriving, leaving }, [here, there]) => [arriving && `${here} ${works(arriving)}`, leaving && `${there} ${works(leaving)}`].filter(Boolean).join('، و') || 'لا جديد في الجهتين';

export function createLinkSection(ctx) {
  const { el, glyph, sync, toast } = ctx;
  const links = createLinks({ sync });
  /** ما سيحدث في أول مزامنة، لكل خدمة. يُحسب مرة لكل ربط وكل تغيير في الاختيار. */
  const plans = new Map();
  let vault = false, waitingReturn = null, stop = null, off = [];

  const usable = () => vault && canLink() ? offered() : [];
  void available().then((ok) => { vault = ok; if (ok && usable().length) { stop = links.start(); listen(); ctx.refresh(); } });
  /** الصفحة المفتوحة: تقدم المزامنة يغيّر رأسها وحده، فلا تومض الأسطر تحته. */
  let live = null;
  links.onChange(() => {
    if (!live?.node.isConnected || Boolean(links.state(live.id)) !== live.linked) return void ctx.refresh();
    repaint();
  });
  function repaint() { const next = headOf(live.id); live.node.replaceWith(next); live.node = next; }

  // ───────────── الرجوع من المتصفح ─────────────
  function listen() {
    const app = globalThis.Capacitor?.Plugins?.App;
    const got = (url) => { const back = linkReturn(url); if (back) { waitingReturn = back; void flush(); } };
    void Promise.resolve(app?.addListener?.('appUrlOpen', (event) => got(event?.url))).then((l) => { if (l?.remove) off.push(() => void l.remove()); }).catch(() => {});
    // أغلق النظام التطبيق وأنت في المتصفح: الرابط يُقرأ عند الفتح
    void app?.getLaunchUrl?.()?.then?.((launch) => got(launch?.url))?.catch?.(() => {});
    const quit = globalThis.VantaraDesktop?.onEvent?.((event) => { if (event?.type === 'link/return') got(event.url); });
    if (typeof quit === 'function') off.push(quit);
  }
  async function flush() {
    if (!waitingReturn || !sync.user?.userId) return;
    const back = waitingReturn;
    waitingReturn = null;
    // رابط فتح قديم يعيده النظام مع كل تشغيل: لا شيء ينتظره، فلا رسالة
    await finish(back.id, back.url, { quiet: !ctx.isOpen(pageOf(back.id)) }).catch(() => {});
  }
  async function finish(id, given, { quiet = false, ...extra } = {}) {
    try {
      const who = await links.finish(id, given, Object.keys(extra).length ? extra : undefined);
      plans.delete(id);
      toast(`ارتبط ${SERVICES[id].name}: ${who.name}`);
      if (!ctx.isOpen(pageOf(id))) ctx.openPage(pageOf(id)); else ctx.refresh();
      return true;
    } catch (error) {
      // أغلقتَ ورقة الرمز بنفسك: لا رسالة خطأ
      const left = typeof given === 'function' && !given();
      if (!left && !(quiet && error?.code === 'state')) toast(says(error));
      return false;
    }
  }

  // ───────────── الربط ─────────────
  const open = (url) => { if (globalThis.VantaraDesktop?.openExternal) void globalThis.VantaraDesktop.openExternal({ url }); else globalThis.open?.(url, '_blank', 'noopener,noreferrer'); };
  async function connect(id) {
    const service = SERVICES[id];
    let step;
    try { step = await links.begin(id); } catch (error) { return void toast(says(error)); }
    if (service.way === 'return') { open(step.url); return void toast('وافق في الصفحة التي فُتحت، وترجع هنا وحدك'); }
    ctx.openSheet((sheet) => {
      let alive = true;
      const box = el('form', 'st-sheet'), done = el('button', 'btn btn-primary btn-block');
      box.append(el('h2', null, `اربط ${service.name}`));
      if (service.way === 'code') {
        const code = el('output', 'ln-code', step.code);
        code.dir = 'ltr'; code.setAttribute('aria-label', `الرمز ${[...step.code].join(' ')}`);
        done.type = 'button'; done.textContent = `افتح ${service.name}`; done.onclick = () => open(step.url);
        box.append(el('p', 'st-note', 'اكتب هذا الرمز في الصفحة التي تُفتح، ووافق. ثم ارجع إلى هنا.'), code, done);
        void finish(id, () => alive).then((ok) => { if (ok && alive) ctx.closeSheet(); });
      } else {
        const field = Object.assign(el('input', 'st-field'), { type: 'password', autocomplete: 'off', placeholder: 'الصق الرمز هنا', dir: 'auto' });
        field.setAttribute('aria-label', `رمز ${service.name}`);
        const go = el('button', 'btn btn-primary btn-block', `افتح ${service.name}`);
        go.type = 'button'; go.onclick = () => open(step.url);
        done.type = 'submit'; done.textContent = 'اربط';
        // زر واحد في كل خطوة: افتح الصفحة، ثم اربط حين يصل الرمز
        const turn = () => { const ready = Boolean(field.value.trim()); go.hidden = ready; done.hidden = !ready; };
        field.oninput = turn; turn();
        box.onsubmit = async (event) => { event.preventDefault(); done.disabled = true; if (await finish(id, field.value)) ctx.closeSheet(); else done.disabled = false; };
        box.append(el('p', 'st-note', `وافق في صفحة ${service.name}، وانسخ الرمز الذي تعرضه لك، ثم الصقه هنا.`), field, go, done);
      }
      sheet.append(box);
      return () => { alive = false; };
    });
  }

  // ───────────── الصفحة ─────────────
  function head({ message, line, action, run, bad = false, icon = 'refresh' }) {
    const card = el('section', `sh-sync ln-head${bad ? ' is-bad' : ''}`), text = el('div');
    text.append(el('strong', null, message), el('small', null, line));
    text.firstChild.dir = 'auto';
    card.append(text);
    if (action) {
      const b = el('button', 'sh-btn');
      b.type = 'button';
      if (icon) b.innerHTML = glyph(icon, { size: 20 });
      b.append(el('span', null, action));
      b.disabled = !run;
      b.onclick = () => { b.disabled = true; void Promise.resolve(run()).finally(() => { b.disabled = false; }); };
      card.append(b);
    }
    return card;
  }
  function leave(id) {
    ctx.openSheet((sheet) => {
      const box = el('div', 'st-sheet'), yes = el('button', 'btn btn-danger btn-block', 'ألغِ الربط');
      yes.type = 'button';
      yes.onclick = async () => { yes.disabled = true; plans.delete(id); await links.unlink(id); ctx.closeSheet(); };
      box.append(el('h2', null, `إلغاء ربط ${SERVICES[id].name}؟`), el('p', 'st-note', 'تتوقف المزامنة ويُمحى الرمز من هذا الجهاز. مكتبتك هنا وقائمتك هناك تبقيان كما هما.'), yes);
      sheet.append(box);
    });
  }
  const syncNow = async (id) => {
    try { const done = await links.syncNow(id); plans.delete(id); toast(moved(done, ['وصل', 'أُرسل'])); }
    catch (error) { if (error?.code !== 'switched') toast(says(error)); }
  };
  function look(id) {
    const now = choices(id);
    if (plans.get(id)?.now === now) return;
    plans.set(id, { now, plan: null });
    // تغيّر الاختيار أثناء الحساب: يُحسب من جديد بما اخترته الآن
    links.preview(id).then((plan) => { if (choices(id) !== now) return ctx.refresh(); plans.set(id, { now, plan }); return live?.node.isConnected && live.id === id ? repaint() : ctx.refresh(); }, () => {});
  }
  const choices = (id) => ['dir', 'library', 'progress', 'rating', ...(SERVICES[id].sections.length > 1 ? SERVICES[id].sections : [])].map((key) => linkPref(id, key)).join();
  function headOf(id) {
    const service = SERVICES[id], state = links.state(id), job = links.running(id);
    if (!state) return head({ message: `${service.sections.includes('cinema') ? 'أفلامك ومسلسلاتك' : 'الأنمي والمانجا'} في ${service.name} وهنا معًا`, line: 'المكتبة والتقدم والتقييم. لا يُحذف شيء من الجهتين.', action: 'اربط حسابي', icon: null, run: () => connect(id) });
    if (state.error === 'expired') return head({ message: state.who.name, line: SAYS.expired, bad: true, action: 'اربطه من جديد', icon: null, run: () => connect(id) });
    const plan = plans.get(id)?.now === choices(id) ? plans.get(id).plan : null;
    const line = job ? (job.part ? `${Math.round(job.part * 100)}%` : 'يقارن المكتبتين…')
      : state.error ? says(state.error)
        : state.at ? `آخر مزامنة ${ctx.ago(state.at)}`
          : plan ? moved(plan, ['يصلك', 'يُرسل']) : 'يقارن المكتبتين…';
    return head({ message: state.who.name, line, bad: Boolean(state.error) && !job, action: job ? 'جارٍ…' : state.at ? 'زامن الآن' : 'ابدأ المزامنة', run: job ? null : () => syncNow(id) });
  }
  function render(page, body, { row, toggle, group, choice }) {
    const id = LINK_PAGES[page], service = SERVICES[id], state = links.state(id);
    // ما سيحدث يُحسب قبل أول مزامنة، ولا يُكتب منه شيء حتى تضغط
    if (state && !state.at && !state.error && !links.running(id)) look(id);
    const node = headOf(id);
    live = { id, node, linked: Boolean(state) };
    body.append(node);
    if (!state) return;
    const flip = (key, title, about = '') => toggle(title, linkPref(id, key), (v) => { setPref(`link.${id}.${key}`, v); ctx.refresh(); }, { about });
    group(null, [
      flip('on', 'المزامنة التلقائية', 'إيقاف مؤقت'),
      choice('الاتجاه', { options: DIRECTIONS, value: linkPref(id, 'dir'), pick: (v) => { setPref(`link.${id}.dir`, v); ctx.refresh(); } }),
    ]);
    group('ما يتزامن', [flip('library', 'المكتبة'), flip('progress', 'التقدم'), flip('rating', 'التقييم')]);
    if (service.sections.length > 1) group('الأقسام', [flip('anime', 'الأنمي'), flip('manga', 'المانجا')]);
    const unknown = state.last?.unknown;
    if (unknown) body.append(el('p', 'settings-note', `${works(unknown)} لم نعرف مقابلها في ${service.name} يقينًا، فلم تُرسل.`));
    group(null, [row('ألغِ الربط', { danger: true, run: () => leave(id) })]);
  }
  return {
    /** أسطر «المزامنة والنسخ». فارغة حيث لا يُحفظ رمز مشفّر، أو لا خدمة سجّلها المالك. */
    rows: (row) => usable().map((s) => {
      const state = links.state(s.id);
      return row(s.name, { value: !state ? 'غير مرتبط' : state.error ? 'يحتاجك' : !linkPref(s.id, 'on') ? 'متوقف' : state.who.name, tone: state?.error ? 'warn' : null, about: WORDS, run: () => ctx.openPage(pageOf(s.id)) });
    }),
    has: (page) => usable().some((s) => s.id === LINK_PAGES[page]),
    render, flush,
    destroy() { stop?.(); for (const f of off) f(); off = []; },
  };
}
