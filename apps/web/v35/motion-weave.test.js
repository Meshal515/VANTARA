// الوصل (motion-system.js: hold/weave): القديم والجديد معًا، والمشترك يمشي من مكانه، ولا صورة مفكوكة تُطلب ثانية.
// القياس بعين المستخدم على المتصفح: tools/ui-qa/transition-judge.mjs
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { DUR, EASE, hold, installTabMotion, redraw, repaint, reveal, settled, swapImage, weave } from './motion-system.js';
import { settleIn } from './page-motion.js';

let calls, frames;
/** صف رأسي: كل ابن تحت الذي قبله بارتفاعه (data-h)، وداخله كذلك. */
const layout = (root) => {
  const place = (n, top) => {
    const own = Number(n.getAttribute('data-h') ?? 0);
    let y = top;
    for (const c of n.children) y = place(c, y);
    const h = Math.max(own, y - top);
    n._r = { left: 0, right: 300, width: 300, top, bottom: top + h, height: h };
    return top + h;
  };
  place(root, 0);
};
beforeEach(() => {
  calls = []; frames = [];
  const { document, window } = parseHTML('<html><body><main id="host"></main></body></html>');
  vi.stubGlobal('document', document);
  vi.stubGlobal('innerHeight', 800);
  vi.stubGlobal('requestAnimationFrame', (fn) => frames.push(fn));
  vi.stubGlobal('getComputedStyle', (n) => ({ display: 'block', opacity: String(n._opacity ?? 1) }));
  window.HTMLElement.prototype.getBoundingClientRect = function rect() { layout(document.getElementById('host')); return this._r ?? { left: 0, right: 0, width: 0, height: 0, top: 0, bottom: 0 }; };
  window.HTMLElement.prototype.animate = function animate(keys, opts) {
    const a = { el: this, keys, opts, onfinish: null, oncancel: null, cancel() { this.dead = true; this.oncancel?.(); } };
    calls.push(a);
    return a;
  };
});
afterEach(() => vi.unstubAllGlobals());
const host = () => document.getElementById('host');
const html = (text) => { const t = document.createElement('div'); t.innerHTML = text; return [...t.children]; };
const card = (id, h = 100) => `<article class="card" data-h="${h}"><img src="/${id}.webp"><b>${id}</b></article>`;
const of = (n) => calls.filter((c) => c.el === n && !c.dead);

describe('محتوى يتبدّل في مكانه', () => {
  it('القديم يبقى في موضعه ويخفت، والجديد يظهر معه بالمدة والمنحنى نفسيهما، فمجموعهما ثابت', () => {
    host().append(...html(card('a')));
    const old = host().firstElementChild;
    weave(host(), () => host().replaceChildren(...html(card('b'))));
    const now = host().firstElementChild;
    expect(old.isConnected).toBe(true);
    expect(old.closest('.motion-ghosts')).not.toBeNull();
    expect(old.style.position).toBe('absolute');
    const [out] = of(old), [into] = of(now);
    expect(out.keys.map((k) => k.opacity)).toEqual([1, 0]);
    expect(into.keys.map((k) => k.opacity)).toEqual([0, 1]);
    expect([out.opts.duration, out.opts.easing]).toEqual([DUR.enter, EASE.enter]);
    expect([into.opts.duration, into.opts.easing]).toEqual([DUR.enter, EASE.enter]);
  });
  // بند «الترجمة التلقائية: شغّالة» من قائمة «⋮» المغلقة كان يطفو فوق عدد الفصول حتى 3 ثوانٍ (مقطع المالك، 31 ديسمبر 2026)
  it('ما هو مخفي بأسلوبه لا تُظهره حركة الوصل', () => {
    host().append(...html(card('a')));
    const item = html('<button class="aw-menu-item" data-h="40"><span>الترجمة التلقائية</span></button>')[0], shown = html(card('b'))[0];
    item._opacity = 0;
    weave(host(), () => host().append(item, shown));
    expect(of(item)).toHaveLength(0);
    expect(of(shown)[0].keys.map((k) => k.opacity)).toEqual([0, 1]);
  });
  // «مستمر» في صفحة العمل: سطر فارغ بلا مقاس حتى تصل المصادر، فكان يظهر كاملًا في إطار وما حوله يخفت (31 ديسمبر 2026)
  it('عنصر باقٍ كان بلا مكان وصار يُرى يظهر مثل الجديد، لا دفعة واحدة', () => {
    host().append(...html('<p class="kick"></p><p class="name" data-h="30">الاسم</p>'));
    const [kick, name] = host().children;
    kick.getBoundingClientRect = function rect() { return this.textContent ? { left: 0, right: 300, width: 300, top: 0, bottom: 20, height: 20 } : { left: 0, right: 0, width: 0, height: 0, top: 0, bottom: 0 }; };
    weave(host(), () => { kick.textContent = 'مستمر'; });
    expect(of(kick)[0].keys.map((k) => k.opacity)).toEqual([0, 1]);
    expect(of(name)).toEqual([]);
  });
  // لوحة الفصول تظهر مكان هيكلها: كان الوصل يُظهر صفوفها و`settleIn` يُظهرها كلها معه (31 ديسمبر 2026)
  it('ما يُكتب داخل وصل لا يُظهره صاحبه ثانية', () => {
    const list = html('<section data-h="100"></section>')[0]; host().append(list);
    weave(host(), () => { list.append(...html(card('a'))); settleIn(list); });
    expect(of(list)).toEqual([]);
    settleIn(list);
    expect(of(list)).toHaveLength(1);
  });
  it('بعد الحركة لا أثر: القديم يخرج ويرجع أسلوبه كما كان', () => {
    host().append(...html(card('a')));
    const old = host().firstElementChild;
    old.setAttribute('style', 'color: red');
    weave(host(), () => host().replaceChildren(...html(card('b'))));
    of(old)[0].onfinish();
    expect(old.isConnected).toBe(false);
    expect(old.getAttribute('style')).toBe('color: red');
    expect(document.querySelector('.motion-ghosts')).toBeNull();
  });
  it('البطاقة نفسها في القديم والجديد لا تخفت: تمشي من مكانها، وصورتها المفكوكة هي التي تبقى', () => {
    host().append(...html(card('a') + card('b') + card('c')));
    const img = host().children[2].querySelector('img');
    img.naturalWidth = 300; img.complete = true;
    weave(host(), () => host().replaceChildren(...html(card('c') + card('d'))));
    const c = host().children[0];
    expect(of(c)).toHaveLength(1);
    expect(of(c)[0].keys[0]).toEqual({ translate: '0px 200px' });
    expect(c.querySelector('img')).toBe(img);
    expect(of(host().children[1])[0].keys[0].opacity).toBe(0);
  });
  it('صورة المشترك الجديدة جاهزة: تأخذ حال القديمة الظاهرة فورًا، ولا تعيد ظهورها الأول (كانت تخفت ثم ترجع في كل تبويب)', () => {
    host().append(...html(card('a')));
    Object.assign(host().querySelector('img'), { naturalWidth: 300, complete: true, className: 'an-img loaded' });
    let ended = 0;
    weave(host(), () => {
      host().replaceChildren(...html(card('a')));
      Object.assign(host().querySelector('img'), { naturalWidth: 300, complete: true, className: 'an-img', getAnimations: () => [{ finish: () => { ended += 1; } }] });
    });
    expect(host().querySelector('.card img').className).toBe('an-img loaded');
    expect(ended).toBe(1);
  });
  it('صورة في ذاكرة المتصفح ظاهرة لحظة بنائها، وما لم يُحمَّل ينتظر تحميله', () => {
    const image = (state) => settled(Object.assign(document.createElement('img'), state)).classList.contains('loaded');
    expect(image({ complete: true, naturalWidth: 300 })).toBe(true);
    expect(image({ complete: true, naturalWidth: 0 })).toBe(false); // فشلت
    expect(image({ complete: false, naturalWidth: 0 })).toBe(false);
  });
  it('الرجوع إلى شاشة لم يتغيّر ما تقوله: العقد نفسها بصورها، بلا رسم ولا حركة؛ وما تغيّر يُرسم موصولًا', () => {
    const draw = (id) => () => host().replaceChildren(...html(card(id)));
    expect(repaint(host(), ['a'], draw('a'))).toBe(true);
    const was = host().firstElementChild;
    calls.length = 0;
    expect(repaint(host(), ['a'], draw('a'))).toBe(false);
    expect(host().firstElementChild).toBe(was);
    expect(calls).toEqual([]);
    expect(repaint(host(), ['b'], draw('b'))).toBe(true);
    expect(was.closest('.motion-ghosts')).not.toBeNull();
    // أفرغها غيره: تُرسم ولو لم يتغيّر ما تقوله
    host().replaceChildren();
    expect(repaint(host(), ['b'], draw('b'))).toBe(true);
    expect(host().querySelector('.card b').textContent).toBe('b');
  });
  it('صورة تحل محل صورة في مكانها: الجديدة كاملة من أول إطار والقديمة تذوب فوقها، فلا تنكشف الخلفية', () => {
    host().append(...html('<span class="art" data-h="100"><img data-h="100" src="/wide.webp"></span>'));
    const old = host().querySelector('img'), next = html('<img data-h="100" src="/still.webp">')[0];
    swapImage(old, next);
    expect(host().querySelector('.art > img')).toBe(next);
    expect(of(next)).toEqual([]);
    expect(of(old)[0].keys.map((k) => k.opacity)).toEqual([1, 0]);
  });
  it('المشترك داخل حاوية أُعيد بناؤها: الحاوية لا تخفت كلها، والباقي وحده يتبدّل', () => {
    host().append(...html(`<div class="grid">${card('a')}${card('b')}</div>`));
    weave(host(), () => host().replaceChildren(...html(`<div class="grid">${card('b')}${card('x')}</div>`)));
    const grid = host().firstElementChild;
    expect(of(grid)).toHaveLength(0);
    expect(of(grid.children[0])[0].keys[0]).toEqual({ translate: '0px 100px' });
    expect(of(grid.children[1])[0].keys[0].opacity).toBe(0);
  });
  it('ما أزاحه القادم ينزلق إلى مكانه، كلٌّ مرة: الابن لا يُزاح مع أبيه مرتين', () => {
    host().append(...html(`<p data-h="20">عنوان</p><section>${card('a')}</section>`));
    const section = host().children[1];
    weave(host(), () => host().children[0].after(...html('<p data-h="30">سطر وصل</p>')));
    expect(of(section)[0].keys[0]).toEqual({ translate: '0px -30px' });
    expect(of(section.firstElementChild).map((c) => c.keys)).toEqual([]);
    expect(of(host().children[1])[0].keys[0].opacity).toBe(0);
  });
  it('كلام تبدّل في عنصر باقٍ: القديم يخفت من موضعه والجديد يظهر معه، ولو انزلق العنصر أيضًا', () => {
    host().append(...html('<p id="who" data-h="20">جارٍ</p><p id="story" data-h="60"></p><button id="go" data-h="40">ابدأ <b>3</b></button>'));
    const [who, story, go] = host().children;
    weave(host(), () => { who.textContent = 'استوديو'; who.setAttribute('data-h', '50'); story.textContent = 'قصة'; go.firstChild.data = 'تابع '; });
    const [ghost, ...more] = [...document.querySelectorAll('.motion-ghosts > *')];
    expect(more).toEqual([]);
    expect(ghost.textContent).toBe('جارٍ');
    expect(of(ghost)[0].keys.map((k) => k.opacity)).toEqual([1, 0]);
    expect(of(who)[0].keys[0].opacity).toBe(0);
    expect(of(story)[0].keys[0]).toEqual({ translate: '0px -30px', opacity: 0 });
    // زر فيه عدده: لا يخفت كله لأن كلمته تبدّلت، ينزلق إلى مكانه وحسب
    expect(of(go)[0].keys[0]).toEqual({ translate: '0px -30px' });
    of(ghost)[0].onfinish();
    expect(document.querySelector('.motion-ghosts')).toBeNull();
  });
  it('غلاف بلا صندوق (display: contents): ما بداخله يُوصل كغيره، والمخفي لا يُمس', () => {
    host().append(...html('<div id="wrap"><p id="who" data-h="20">جارٍ</p></div><div id="off"><p id="no" data-h="20">أ</p></div>'));
    const zero = () => ({ left: 0, right: 0, width: 0, height: 0, top: 0, bottom: 0 }), at = (id) => document.getElementById(id);
    at('wrap').getBoundingClientRect = zero; at('off').getBoundingClientRect = zero;
    vi.stubGlobal('getComputedStyle', (n) => ({ display: { wrap: 'contents', off: 'none' }[n.id] ?? 'block', opacity: '1' }));
    weave(host(), () => { at('who').textContent = 'استوديو'; at('no').textContent = 'ب'; });
    expect(of(at('who'))[0].keys[0].opacity).toBe(0);
    expect(of(at('no'))).toEqual([]);
  });
  it('زر أُعيد بناؤه بأيقونته نفسها لا يخفت؛ وأيقونة تبدّلت تذوب في بديلتها', () => {
    const button = (d) => `<button class="tool" data-h="40"><svg><path d="${d}"></path></svg></button>`;
    host().append(...html(button('M1 1') + button('M2 2')));
    const [, second] = host().children;
    weave(host(), () => host().replaceChildren(...html(button('M1 1') + button('M9 9'))));
    const [same, changed] = host().children;
    expect(of(same)).toEqual([]);
    expect(of(changed)[0].keys[0].opacity).toBe(0);
    expect(of(second)[0].keys.map((k) => k.opacity)).toEqual([1, 0]);
  });
  it('زر كان معطّلًا خافتًا فصار جاهزًا: يكتمل من خفوته، وغيره لا يُمس', () => {
    host().append(...html('<button id="read" data-h="40" disabled><b>جارٍ</b></button><button id="save" data-h="40"><b>احفظ</b></button>'));
    const read = document.getElementById('read'), save = document.getElementById('save');
    read._opacity = 0.45;
    weave(host(), () => { read.disabled = false; read._opacity = 1; });
    expect(of(read)[0].keys).toEqual([{ opacity: 0.45 }, {}]);
    expect(of(save)).toEqual([]);
  });
  it('حاوية فيها شريط ثابت لا تُزاح (تصير مرجعه بدل الشاشة)، وما بداخلها غيره ينزلق', () => {
    host().append(...html(`<p data-h="20">أ</p><section><nav data-motion-fixed></nav>${card('a')}</section>`));
    const section = host().children[1];
    weave(host(), () => host().children[0].after(...html('<p data-h="30">ب</p>')));
    expect(of(section)).toHaveLength(0);
    expect(of(section.children[1])[0].keys[0]).toEqual({ translate: '0px -30px' });
  });
  it('رسم ثانٍ والأول ما زال يظهر: يكمل من شفافيته الظاهرة، لا يقفز إلى كامله ولا يبدأ من صفر', () => {
    host().append(...html(card('a')));
    weave(host(), () => host().replaceChildren(...html(card('b'))));
    const b = host().firstElementChild;
    b._opacity = 0.4;
    document.getAnimations = () => [{ effect: { target: b } }];
    weave(host(), () => { const [n] = html(card('b')); b.replaceWith(n); });
    const again = host().firstElementChild;
    expect(of(again)[0].keys[0]).toEqual({ opacity: 0.4 });
  });
  it('محتوى له ظهوره الخاص (reveal) لا يدخل مرتين', () => {
    host().append(...html(card('a')));
    weave(host(), () => { host().replaceChildren(...html(card('b'))); reveal([...host().children]); });
    expect(of(host().firstElementChild)).toHaveLength(1);
  });
  it('لا شيء تغيّر: لا حركة ولا أشباح', () => {
    host().append(...html(card('a')));
    hold(host())();
    expect(calls).toEqual([]);
  });
});

describe('إعادة رسم قائمة', () => {
  const rows = (...names) => `<div class="list">${names.map((x) => `<p>${x}</p>`).join('')}</div>`;
  it('ما رُسم كما كان عقدته نفسها، وما تغيّر أو أُضيف وحده جديد، والترتيب ترتيب الرسم الأخير', () => {
    host().append(...html(`<h3>أ</h3>${rows('1', '2', '3')}${rows('ثابت')}`));
    const [title, , fixed] = host().children, [one, two, three] = host().children[1].children;
    redraw(host(), () => host().replaceChildren(...html(`<h3>أ</h3>${rows('0', '1', 'اثنان', '3')}${rows('ثابت')}`)));
    expect(host().textContent).toBe('أ01اثنان3ثابت');
    expect(host().children[0]).toBe(title);
    expect(host().children[2]).toBe(fixed);
    const now = [...host().children[1].children];
    expect([now[1], now[3]]).toEqual([one, three]);
    expect(now).not.toContain(two);
  });
  it('مفتاح تغيّر حاله ونصه كما هو: يُرسم من جديد، فلا يبقى على حاله القديم', () => {
    const row = (on) => { const [n] = html('<label><span>الخصوصية</span><input type="checkbox"></label>'); n.querySelector('input').checked = on; return n; };
    const group = (...rows) => { const g = document.createElement('div'); g.append(...rows); return g; };
    host().append(group(row(true), row(false)));
    const [first, second] = host().firstElementChild.children;
    redraw(host(), () => host().replaceChildren(group(row(false), row(false))));
    const now = [...host().firstElementChild.children];
    expect(now.map((n) => n.querySelector('input').checked)).toEqual([false, false]);
    expect(now).not.toContain(first);
    expect(now).toContain(second);
  });
  it('صفّان متطابقان لا تُستعمل عقدة أحدهما للاثنين، ورسم أول في حاوية فارغة يبقى', () => {
    host().append(...html(rows('س')));
    redraw(host(), () => host().replaceChildren(...html(rows('س', 'س'))));
    expect(host().textContent).toBe('سس');
    host().replaceChildren();
    redraw(host(), () => host().append(...html(rows('ص'))));
    expect(host().textContent).toBe('ص');
  });
});

describe('تبويب يعيد بناء محتواه', () => {
  it('المحتوى القديم يخفت معه بدل أن يُحذف في إطار، وبطاقة في التبويبين تبقى', () => {
    host().append(...html(`<div class="library-tabs" data-h="40"><button class="library-tab active" id="t1">أ</button><button class="library-tab" id="t2">ب</button></div><div class="grid">${card('a')}${card('b')}</div>`));
    installTabMotion(document.body, { isReduced: () => false });
    const old = host().children[1].children[0];
    // معالج الشاشة على الجذر كما في التطبيق، وبعد مفتاح الحركة
    document.body.addEventListener('click', () => host().children[1].replaceWith(...html(`<div class="grid">${card('b')}${card('z')}</div>`)));
    document.getElementById('t2').dispatchEvent(new document.defaultView.Event('click', { bubbles: true }));
    frames.splice(0).forEach((f) => f());
    expect(old.closest('.motion-ghosts')).not.toBeNull();
    expect(of(old)[0].keys[1].opacity).toBe(0);
    const [b, z] = host().children[1].children;
    expect(of(b)[0].keys[0]).toEqual({ translate: '0px 100px' });
    expect(of(z)[0].keys[0].opacity).toBe(0);
  });
  it('شاشة تصل محتواها بنفسها (repaint) داخل معالج التبويب: وصل واحد، والقديم يخفت مرة', () => {
    host().append(...html(`<div class="library-tabs" data-h="40"><button class="library-tab active" id="t1">أ</button><button class="library-tab" id="t2">ب</button></div><div class="grid">${card('a')}</div>`));
    installTabMotion(document.body, { isReduced: () => false });
    const old = host().children[1];
    document.body.addEventListener('click', () => repaint(host(), ['t2'], () => host().children[1].replaceWith(...html(`<div class="grid">${card('z')}</div>`))));
    document.getElementById('t2').dispatchEvent(new document.defaultView.Event('click', { bubbles: true }));
    frames.splice(0).forEach((f) => f());
    expect(document.querySelectorAll('.motion-ghosts')).toHaveLength(1);
    expect(of(old)).toHaveLength(1);
  });
});

// بلاغ المالك (31 ديسمبر 2026، مقطع «اكتشف» 0:50): بند «الترجمة التلقائية: شغّالة» من قائمة «المزيد» المغلقة ظهر فوق «281 فصلًا» ثلاث
// ثوانٍ. القائمة تُرسم من جديد مع كل مصدر يصل، والوصل كان يُدخل كل جديد إلى شفافية 1 وأسلوبه يخفيه.
describe('الوصل لا يُظهر ما أخفاه أسلوبه', () => {
  it('بند جديد في قائمة مغلقة لا يتحرك، والقديم المخفي لا يخفت من ظاهر، ونصف الشفاف يدخل إلى شفافيته', () => {
    host().append(...html('<nav data-h="100"><button data-h="50">لاحقًا</button></nav>'));
    const menu = host().firstElementChild, old = menu.firstElementChild;
    old._opacity = 0;
    const [shut, dim] = html('<button data-h="40">الترجمة التلقائية: شغّالة</button><p data-h="30">خافت</p>');
    shut._opacity = 0; dim._opacity = 0.5;
    weave(host(), () => menu.replaceChildren(shut, dim));
    expect(of(shut)).toEqual([]);
    expect(of(old).map((c) => c.keys[0].opacity)).toEqual([0]);
    expect(of(dim)[0].keys.map((k) => k.opacity)).toEqual([0, 0.5]);
  });
});

it('وصول بيانات البطاقة لا يوقظ حركات الأقسام النائمة لقراءة شفافيتها', () => {
  host().append(...html(card('a')));
  const b = host().firstElementChild;
  b._opacity = 0.4;
  host().getAnimations = vi.fn(() => [{ effect: { target: b } }]);
  document.getAnimations = vi.fn(() => []);
  weave(host(), () => b.replaceWith(...html(card('a'))));
  expect(document.getAnimations).not.toHaveBeenCalled();
  expect(host().getAnimations).toHaveBeenCalledWith({ subtree: true });
  expect(of(host().firstElementChild)[0].keys[0]).toEqual({ opacity: 0.4 });
});
