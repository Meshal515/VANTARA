/**
 * مسرح شاشات الدخول والخوادم (31 ديسمبر 2026): وحدات التطبيق وأساليبه داخل WebView الحقيقي، ببيانات ثابتة بلا شبكة.
 * كل دالة تُرسل للصفحة كما هي: لا تعتمد على شيء خارجها. المسرح يُزال بـ closeEntryStage.
 */

/**
 * لا قفزة بين حسابين ولا بين خادمين: يمرّ على كل حال (يقرأ، مقفول، مستخدم على جهاز آخر، اسم طويل، طلب معلّق، «+») ويرجع
 * موضع الوجه والاسم والزر في كل واحدة. `moved`: ما تحرّك منها أكثر من بكسل.
 */
export async function runNoJump() {
  const { screenAccounts, screenServersGate } = await import('/screens/accounts.js');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const kept = localStorage.getItem('vantara.servers.v1');
  const stage = document.createElement('div');
  stage.id = 'entryStage';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#000';
  document.body.append(stage);
  const mount = (n) => stage.replaceChildren(n);
  const at = (sel) => { const r = stage.querySelector(sel)?.getBoundingClientRect(); return r ? [Math.round(r.top * 10) / 10, Math.round(r.height * 10) / 10] : null; };
  const walk = async (count) => {
    const rows = [];
    for (let i = 0; i < count; i += 1) {
      await wait(900); // الدوران يهدأ
      rows.push({ name: stage.querySelector('.gate__name').textContent, status: stage.querySelector('.gate__status').textContent, face: at('.gate-card--center .gate-card__face'), title: at('.gate__name'), enter: at('.gate__enter') });
      stage.querySelector('[role="listbox"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    }
    return rows;
  };
  const moved = (rows) => ['face', 'title', 'enter'].filter((k) => rows.some((r) => !r[k] || Math.abs(r[k][0] - rows[0][k][0]) > 1));
  const out = {};
  try {
    localStorage.setItem('vantara.servers.v1', '[]');
    const base = { avatarKey: '/avatars/man.webp', username: 'x' };
    const people = [{ displayName: 'سارة' }, { displayName: 'نورة', status: 'READING', active: true }, { displayName: 'فهد', pinDigits: 4 }, { displayName: 'عبدالرحمن بن عبدالعزيز بن سعود', status: 'ONLINE', active: true }].map((a, i) => ({ userId: `u${i}`, ...base, ...a }));
    await screenAccounts({ sync: { serverId: 'srv-jump', accountsLimit: 10, accounts: async () => people }, mount, onSignedIn: async () => {}, onExitServer() {} });
    out.accounts = await walk(5);
    const srv = (id, o) => ({ id, url: `https://${id}.example`, name: 'العيال', membershipStatus: 'ACTIVE', online: true, memberCount: 2, membersPreview: [{ userId: 'a', displayName: 'سارة', avatarKey: null }], ...o });
    localStorage.setItem('vantara.servers.v1', JSON.stringify([srv('s0'), srv('s1', { membershipStatus: 'PENDING', requestId: 'req-journey', requestSecret: 's' }), srv('s2', { membershipStatus: 'ENDED', requestOutcome: 'REJECTED' }), srv('s3', { online: false, stale: true })]));
    screenServersGate({ mount, onEnterServer() {}, onJoinServer() {}, onCreateServer() {}, onCancelPending() {}, onCheckPending() {} });
    out.servers = await walk(5);
    // «+» بلا فعل ثانٍ: زره كبر إلى آخر الكلام الذي كان تحته، ولمسة في ذلك المكان تصيبه (كان فراغًا)
    for (let i = 0; i < 5 && stage.querySelector('.gate__name').textContent !== 'خادم آخر'; i += 1) { stage.querySelector('[role="listbox"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); await wait(900); }
    const sub = stage.querySelector('.gate__subactions').getBoundingClientRect(), hit = document.elementFromPoint(sub.left + sub.width / 2, sub.top + 14);
    out.fills = { at: stage.querySelector('.gate__name').textContent, hit: hit?.closest('button')?.className ?? hit?.className ?? null, tall: Number(new DOMMatrix(getComputedStyle(stage.querySelector('.gate__enter'), '::before').transform).d.toFixed(2)) };
    out.moved = [...moved(out.accounts).map((k) => `الحسابات: ${k}`), ...moved(out.servers).map((k) => `الخوادم: ${k}`)];
  } finally {
    if (kept === null) localStorage.removeItem('vantara.servers.v1'); else localStorage.setItem('vantara.servers.v1', kept);
  }
  return out;
}

/** «لا تنتظر السيرفر»: وجوه من في الخادم تُرى والخادم لم يرد بعد، والشاشة نفسها تبقى حين يرد. */
export async function runFacesFirst() {
  const { screenAccounts } = await import('/screens/accounts.js');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const kept = localStorage.getItem('vantara.servers.v1');
  document.querySelector('#entryStage')?.remove();
  const stage = document.createElement('div');
  stage.id = 'entryStage';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#000';
  document.body.append(stage);
  const people = ['سارة', 'فهد', 'نورة'].map((displayName, i) => ({ userId: `u${i}`, displayName, avatarKey: '/avatars/man.webp' }));
  try {
    localStorage.setItem('vantara.servers.v1', JSON.stringify([{ id: 'srv-first', url: 'https://first.example', name: 'العيال', membershipStatus: 'ACTIVE', membersPreview: people }]));
    const began = performance.now();
    const done = screenAccounts({ sync: { serverId: 'srv-first', accountsLimit: 10, accounts: async () => { await wait(2500); return people.map((a) => ({ ...a, status: 'READING', active: false })); } }, mount: (n) => stage.replaceChildren(n), onSignedIn: async () => {} });
    const face = () => { const img = stage.querySelector('.gate-card--center img'); const r = img?.getBoundingClientRect(); const hit = r?.width && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return Boolean(img?.complete && img.naturalWidth && hit && (img === hit || hit.contains(img) || img.parentElement.contains(hit))); };
    let shownMs = null;
    while (performance.now() - began < 2400) { if (face()) { shownMs = Math.round(performance.now() - began); break; } await new Promise(requestAnimationFrame); }
    const gate = stage.querySelector('.gate');
    const img = stage.querySelector('.gate-card img');
    await done;
    await wait(300);
    return { shownMs, same: stage.querySelector('.gate') === gate && stage.querySelector('.gate-card img') === img, status: stage.querySelector('.gate__status').textContent };
  } finally {
    if (kept === null) localStorage.removeItem('vantara.servers.v1'); else localStorage.setItem('vantara.servers.v1', kept);
  }
}

/** الانضمام: السؤال وحده، ثم ما يلزم جوابه؛ والدعوة: رمز QR مرسوم فعلًا والرابط تحته. */
export async function runJoinAndInvite() {
  const [{ openJoinServer }, { qrCanvas }] = await Promise.all([import('/screens/join-server.js'), import('/lib/qr.js')]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const seen = (n) => { const r = n?.getBoundingClientRect(); const hit = r?.width && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return Boolean(hit && (n === hit || n.contains(hit))); };
  openJoinServer({ initialUrl: 'https://join.example', fetchImpl: async () => Response.json({ serverId: 'x', name: 'العيال', avatarKey: null, joinPolicy: 'owner_only', accountsCount: 4, limit: 10, spotsLeft: 6, inviteValid: false }) });
  const page = [...document.querySelectorAll('.vacct--page')].at(-1);
  const answers = [...page.querySelectorAll('.vacct__intent')];
  const send = page.querySelector('.vacct__create');
  // جواب الخادم يتأخر والجهاز مشغول: قبله الشاشة خطوة الرابط وزرها ظاهر. الحكم من لحظة ظهور السؤال
  for (const t0 = performance.now(); !seen(answers[0]) && performance.now() - t0 < 8000;) await wait(50);
  await wait(600);
  const out = { asked: answers.map(seen), sendBefore: seen(send) };
  answers[1].click();
  await wait(600);
  out.sendAfter = seen(send);
  out.answersAfter = answers.some(seen);
  page.querySelector('.vacct__close').click();
  const pixels = qrCanvas('https://join.example/?invite=0123456789abcdef0123456789abcdef')?.getContext('2d').getImageData(4, 4, 7, 7).data;
  // زاوية الرمز: إطار أسود 7×7 داخله أبيض ثم مربع أسود
  out.qr = Boolean(pixels && pixels[0] < 40 && pixels[(7 + 1) * 4] > 200 && pixels[(3 * 7 + 3) * 4] < 40);
  return out;
}

/**
 * بعد «الإعدادات ← الحساب والأمان ← الخوادم» بلمس حقيقي: هل جدار الفن خلف الشاشة أم فوقها؟ كان فوقها فلا يُرى إلا الفن.
 * elementFromPoint لا يكشفه: الجدار لا يلتقط اللمس. الحكم على ترتيب الطبقات، ومعه لقطة شاشة.
 */
export function readGateLayer() {
  const z = (n) => (n ? Number(getComputedStyle(n).zIndex) || 0 : null);
  const gate = document.querySelector('.gate'), world = document.querySelector('.eworld');
  return { gate: z(gate), world: z(world), covered: Boolean(gate && world && z(world) > z(gate)), title: gate?.querySelector('.gate__question')?.textContent ?? null };
}

export function closeEntryStage() { document.querySelector('#entryStage')?.remove(); }
