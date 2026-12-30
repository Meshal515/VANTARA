/**
 * «اختر فانتاراك»: ثلاثة أسئلة في أول تشغيل، كل واحد بين اثنين على التطبيق نفسه ملء الشاشة (v35/live-preview). الشكلان
 * يتناوبان وحدهما، والضغطة تختار وتنقل إلى التالي، والأخير يذوب عن الرئيسية الحقيقية بالشكل الذي اختاره.
 *
 * مرة واحدة في عمر الجهاز، ولمن بدأ من شاشة الترحيب بلا حساب: لا يظهر لمستخدم قائم بعد تحديث. «تخطَّ» من أول ثانية.
 * الحفظ بواجهة المظهر نفسها (patchAppearance)، فتبقى كلها في الإعدادات.
 */
import { DUR, EASE, reduced, run } from '../v35/motion-system.js';
import { patchAppearance, readPreference } from '../v35/appearance.js';
import { OWN_WORKS } from '../lib/entry-art.js';
import { button, el } from './entry-ui.js';

const KEY = 'vantara.choose.v1';
const read = () => { try { return localStorage.getItem(KEY); } catch { return 'done'; } };
const write = (v) => { try { localStorage.setItem(KEY, v); } catch { /* بلا تخزين: لا يُعرض */ } };
/** جهاز جديد وقف على الترحيب بلا أي حساب، ولم يختر مظهرًا من قبل: له السؤال مرة. */
export const offerChoice = () => { if (!read()) write(readPreference('vantara.appearance.v1') ? 'done' : 'pending'); };
export const settleChoice = () => { if (read() === 'pending') write('done'); };
export const choiceDue = () => read() === 'pending';

const BARE = '.v35 :is(.header, .aw-bar, .cn-detail-bar, .bottom-nav, .dock) { visibility: hidden !important }';

/** كم يبقى كل شكل أمام العين قبل أن يتبدل. */
const TURN_MS = 3000;
/** أقصى انتظار للمعاينة تحت وجهه. بعدها الرئيسية مباشرة. */
const READY_MS = 6000;
/** ما يراه بعد اختياره قبل أن ينتقل. */
const SETTLE_MS = 900;

const STEPS = [
  {
    question: 'كيف تستقبلك الرئيسية؟',
    view: 'home',
    section: 'anime', // الفرق بين الشكلين يُرى فيه أوضح ما يكون
    options: [
      { name: 'السينمائي', note: 'الصورة تملأ الشاشة', look: { home: 'cinematic' } },
      { name: 'المتوسّع', note: 'بنر ينفتح وأعمال بجانبه', look: { home: 'calm' } },
    ],
  },
  {
    question: 'وكيف تُفتح لك الأعمال؟',
    view: 'work',
    section: 'cinema',
    options: [
      { name: 'الهادئ', note: 'الغلاف والقصة والحلقات', look: { style: { manga: 'page', anime: 'core', cinema: 'current' } } },
      { name: 'العريض', note: 'المشهد شاشة كاملة أولًا', look: { style: { manga: 'profile', anime: 'screen', cinema: 'premiere' } } },
    ],
  },
  {
    question: 'وأي لون يلبسه تطبيقك؟',
    view: 'home',
    // على العريض زر المانجا تحت اللوحة: يُرى اللون في الأنمي
    section: () => (globalThis.matchMedia?.('(min-width: 700px)')?.matches ? 'anime' : null),
    options: [
      { name: 'أبيض وأسود', note: 'الأعمال وحدها تلوّن', look: { accent: {} } },
      { name: 'لون لكل قسم', note: 'أخضر وأزرق وأحمر', look: { accent: { manga: 'emerald', anime: 'anime', cinema: 'cinema' } } },
    ],
  },
];

/** يُحفظ ما اختاره فوق المحفوظ: الأنماط والألوان تُدمج حقلًا حقلًا. */
const save = (look) => patchAppearance((now) => ({
  ...(look.home ? { home: look.home } : {}),
  ...(look.style ? { style: { ...now.style, ...look.style } } : {}),
  ...(look.accent ? { accent: { ...now.accent, ...look.accent } } : {}),
}));

/**
 * @param {{ section: string, mount?: HTMLElement, open?: Function }} o `section`: قسم الرئيسية التي ستُفتح، فالأخير هو هي.
 * @returns {Promise<{ leave: () => void }>} يُحل بعد آخر اختيار أو التخطي؛ `leave` يذوّبه عن الرئيسية حين تجهز.
 */
export async function chooseLook({ section, mount = document.body, open = null }) {
  settleChoice();
  const [preview, { ART_CREDIT }] = await Promise.all([open ? { openPreview: open } : import('../v35/live-preview/index.js'), import('../v35/live-preview/demo-works.js')]);
  const { openPreview } = preview;
  return new Promise((resolve) => {
    const root = el('section', 'vchoose');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'اختر فانتاراك');
    const stage = el('div', 'vchoose__stage');
    const screen = el('div', 'vchoose__screen');
    // العمل نفسه ساكنًا تحت المعاينة: بين شكل وشكل ترى لونه لا سوادًا
    const still = el('img', 'vchoose__still');
    still.alt = '';
    stage.append(still, screen);
    stage.inert = true; // تُرى ولا تُلمس: لا يدخلها Tab ولا يقرؤها القارئ الصوتي
    const top = el('div', 'vchoose__top');
    const steps = el('div', 'vchoose__steps');
    steps.append(...STEPS.map(() => el('span')));
    const skip = button('vchoose__skip', 'تخطَّ', () => finish());
    top.append(steps, skip);
    const panel = el('div', 'vchoose__panel');
    const head = el('div', 'vchoose__head');
    const question = el('h1', 'vchoose__q');
    head.append(question, el('p', 'vchoose__note', 'اضغط الذي يعجبك. تغيّره متى شئت من الإعدادات.'));
    const pair = el('div', 'vchoose__pair');
    pair.setAttribute('role', 'radiogroup');
    // بين أعمال المالك رسوم مفتوحة الرخصة: شرطها أن يُذكر رسامها حيث تُعرض
    const credit = el('p', 'vchoose__credit', ART_CREDIT.text);
    for (const [name, href] of ART_CREDIT.links) { const a = el('a', null, name); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.dir = 'ltr'; credit.append(' ', a); }
    panel.append(head, pair, credit);
    root.append(stage, top, panel);
    mount.append(root);
    document.documentElement?.setAttribute('data-entry-choose', ''); // شاشة الدخول لا تُرى من تحته وهو يظهر

    let at = 0;
    let shown = 0;
    let timer = 0;
    let picked = false;
    let over = false;
    let bar = null;
    let live;
    try {
      live = openPreview(screen, { section: STEPS[0].section, view: 'home', look: { home: 'cinematic' }, label: 'معاينة حية لتطبيقك' });
    } catch (error) { // لا معاينة: لا سؤال، والرئيسية كما هي
      root.remove();
      document.documentElement?.removeAttribute('data-entry-choose');
      throw error;
    }

    const buttons = [0, 1].map((i) => {
      const b = button('vchoose__opt', undefined, () => pick(i));
      b.setAttribute('role', 'radio');
      b.append(el('b', null, i ? 'ب' : 'أ'), el('strong'), el('small'), el('i'));
      pair.append(b);
      return b;
    });

    /** الشاشة الحالية بشكلها المعروض. تبديل الشكل يذوب في لون العمل نفسه ثم يظهر الآخر؛ واللون وحده يتبدل في مكانه. */
    let going = null;
    const where = () => { const s = STEPS[at].section; return (typeof s === 'function' ? s() : s) ?? section; };
    const rest = () => {
      const work = OWN_WORKS.find((w) => w.section === where());
      const src = innerWidth > innerHeight ? work.wide : work.cover;
      if (still.getAttribute('src') !== src) still.src = src;
    };
    const place = () => {
      if (over) return;
      live.show({ view: STEPS[at].view, section: where() });
      live.choose(STEPS[at].options[shown].look);
    };
    function change({ soft = false } = {}) {
      if (going) return; // الذوبان الجاري يقرأ آخر حالة حين ينتهي
      if (soft || reduced()) return place();
      going = run(screen, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(1.03)' }], { duration: DUR.small, easing: EASE.move, fill: 'forwards', onDone: () => {
        const done = going;
        going = null;
        rest();
        place();
        done?.cancel();
      } });
      if (!going) place();
    }
    function look(i, soft = false) {
      shown = i;
      buttons.forEach((b, k) => b.classList.toggle('is-shown', k === i));
      change({ soft });
    }
    /** الشكلان يتناوبان، وخط تحت المعروض يقول كم بقي له. */
    function turn(i, { first = false, entering = false } = {}) {
      clearTimeout(timer);
      if (over || picked) return;
      if (!first) look(i, Boolean(STEPS[at].options[i].look.accent) && !entering);
      bar?.cancel();
      const line = buttons[i].lastElementChild;
      bar = reduced() ? null : line.animate?.([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: TURN_MS, easing: EASE.linear }) ?? null;
      timer = setTimeout(() => turn(1 - i), TURN_MS);
    }
    function paint() {
      const step = STEPS[at];
      picked = false;
      question.textContent = step.question;
      pair.setAttribute('aria-label', step.question);
      [...steps.children].forEach((n, i) => n.classList.toggle('on', i <= at));
      buttons.forEach((b, i) => {
        b.classList.remove('is-picked');
        b.setAttribute('aria-checked', 'false');
        b.children[1].textContent = step.options[i].name;
        b.children[2].textContent = step.options[i].note;
      });
      for (const [i, n] of [question, ...buttons].entries()) run(n, [{ opacity: 0, transform: 'translate3d(0, 18px, 0)' }, { opacity: 1, transform: 'none' }], { duration: DUR.enter, easing: EASE.enter, delay: i * 40, fill: 'backwards' });
      // أول سؤال: المعاينة واقفة عليه من قبل أن تُكشف
      if (at === 0) buttons[0].classList.add('is-shown');
      turn(0, { first: at === 0, entering: true });
    }
    function pick(i) {
      if (picked || over) return;
      picked = true;
      clearTimeout(timer);
      bar?.cancel();
      if (shown !== i) look(i, Boolean(STEPS[at].options[i].look.accent));
      const { look: value } = STEPS[at].options[i];
      save(value);
      buttons.forEach((b, k) => { b.classList.toggle('is-picked', k === i); b.setAttribute('aria-checked', String(k === i)); });
      run(buttons[i], [{ transform: 'scale(0.95)' }, { transform: 'none' }], { duration: DUR.enter, easing: EASE.spring });
      timer = setTimeout(() => {
        if (at === STEPS.length - 1) return finish();
        at += 1;
        paint();
      }, reduced() ? 0 : SETTLE_MS);
    }
    function finish() {
      if (over) return;
      over = true;
      clearTimeout(timer);
      bar?.cancel();
      // الشاشة نفسها تصير الرئيسية: تنزل الأزرار، ويبقى ما اختاره أمامه حتى تجهز الحقيقية تحته فيذوب عنها
      for (const n of [panel, top]) run(n, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translate3d(0, ${n === panel ? 60 : -30}px, 0)` }], { duration: DUR.page, easing: EASE.move, fill: 'forwards', onDone: () => n.remove() });
      resolve({
        leave() {
          document.documentElement?.removeAttribute('data-entry-choose');
          const began = Date.now();
          const gone = () => { live.destroy(); root.remove(); };
          const wait = () => {
            const hero = document.querySelector('#home.active :is(.mg-hero, .ah-hero, .cn-bill, .uv-hero) img');
            if (!(hero?.complete && hero.naturalWidth) && Date.now() - began < 2600) return void setTimeout(wait, 80);
            if (!run(root, [{ opacity: 1 }, { opacity: 0 }], { duration: DUR.expand, easing: EASE.move, fill: 'forwards', onDone: gone })) gone();
          };
          wait();
        },
      });
    }

    root.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(); } });
    const began = Date.now();
    const start = () => {
      if (over) return;
      if (Date.now() - began > READY_MS) return finish(); // جهاز لم يجهّزها: إلى الرئيسية، والاختيار في الإعدادات
      if (live.ready) {
        // ترويسة المعاينة وشريطها تحت أزرارنا: زران فوق بعض لا يُقرآن
        const doc = screen.querySelector('iframe')?.contentDocument;
        if (doc?.head) { const bare = doc.createElement('style'); bare.textContent = BARE; doc.head.append(bare); }
        root.classList.add('is-live');
        paint();
        return;
      }
      timer = setTimeout(start, 60);
    };
    question.textContent = STEPS[0].question;
    rest();
    start();
    root.tabIndex = -1; // القارئ الصوتي يبدأ من هنا، وTab الأول على «تخطَّ»
    root.focus?.({ preventScroll: true });
  });
}
