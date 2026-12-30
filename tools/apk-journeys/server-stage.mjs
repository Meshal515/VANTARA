/**
 * مسرح شاشات الخادم (23 ديسمبر 2026): وحدات التطبيق وأساليبه نفسها داخل WebView الحقيقي، ببيانات ثابتة بلا شبكة.
 * كل دالة تُرسل للصفحة كما هي: لا تعتمد على شيء خارجها.
 */

/** ما يراه المستخدم من أزرار: حجمها، وهل هي داخل الشاشة ولا شيء يغطيها، وهل لها خلفية مرسومة. */
export function readButtons(selector) {
  return [...document.querySelectorAll(selector)].map((b) => {
    const r = b.getBoundingClientRect(), s = getComputedStyle(b);
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const clear = (c) => c === 'transparent' || /rgba\(.*,\s*0\)$/.test(c);
    return {
      text: b.textContent.trim().slice(0, 40), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width), height: Math.round(r.height),
      seen: Boolean(at && (b === at || b.contains(at))) && r.left >= -1 && r.right <= innerWidth + 1,
      painted: !clear(s.backgroundColor) || s.backgroundImage !== 'none', screen: innerHeight,
    };
  });
}

/** خوادم فارغة، فوق كل شيء. */
export async function mountEmptyServers() {
  const { screenServersGate } = await import('/screens/accounts.js');
  const kept = localStorage.getItem('vantara.servers');
  const stage = document.createElement('div');
  stage.id = 'serverStage';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#000';
  document.body.append(stage);
  screenServersGate({ mount: (node) => stage.append(node), onEnterServer() {}, onJoinServer() {}, onCreateServer() {} });
  await new Promise((r) => setTimeout(r, 900));
  return { saved: kept };
}

/**
 * الدخول بحساب قائم على جهاز ثانٍ (30 ديسمبر 2026): طلب معلّق برقمه، ثم صف الوجوه بعشرة حسابات، ثم الوجه يصل لوحة رمزه.
 * يرجع ما يراه الشخص في كل واحدة: الرقم، والزر الأبيض، والوجه الأوسط مرسومًا فوق كل شيء، ووجه اللوحة.
 */
export async function runEntryFaces() {
  const [{ screenAccounts, screenServersGate }, { requestNumber }] = await Promise.all([import('/screens/accounts.js'), import('/lib/request-number.js')]);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const kept = localStorage.getItem('vantara.servers.v1');
  const stage = document.createElement('div');
  stage.id = 'serverStage';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#000';
  document.body.append(stage);
  const seen = (n) => {
    const r = n?.getBoundingClientRect();
    const at = r?.width && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { seen: Boolean(at && (n === at || n.contains(at) || at.contains(n))), width: Math.round(r?.width ?? 0), bottom: Math.round(r?.bottom ?? 0) };
  };
  const out = { screen: innerHeight };
  try {
    localStorage.setItem('vantara.servers.v1', JSON.stringify([{ id: 'srv-j', url: 'https://journey.example', name: 'العيال', membershipStatus: 'PENDING', requestId: 'req-journey', requestSecret: 's' }]));
    screenServersGate({ mount: (n) => stage.replaceChildren(n), onEnterServer() {}, onJoinServer() {}, onCreateServer() {}, onCancelPending() {}, onCheckPending() {} });
    await wait(900);
    out.number = { text: stage.querySelector('.gate__wait-number b')?.textContent, owner: requestNumber('req-journey'), ...seen(stage.querySelector('.gate__wait-number b')) };
    out.check = { text: stage.querySelector('.gate__enter').textContent, disabled: stage.querySelector('.gate__enter').disabled, ...seen(stage.querySelector('.gate__enter')) };
    const accounts = Array.from({ length: 10 }, (_, i) => ({ userId: `u${i}`, displayName: `حساب ${i}`, avatarKey: '/avatars/man.webp', pinDigits: i ? null : 4 }));
    await screenAccounts({ sync: { serverId: 'srv-j', accountsLimit: 10, accounts: async () => accounts }, mount: (n) => stage.replaceChildren(n), onSignedIn: async () => {} });
    await wait(1200);
    const img = stage.querySelector('.gate-card--center img');
    out.face = { decoded: Boolean(img?.naturalWidth), ...seen(img) };
    out.enter = seen(stage.querySelector('.gate__enter'));
    stage.querySelector('.gate__enter').click();
    await wait(900);
    const pad = document.querySelector('.vpin');
    stage.append(pad);
    out.pinFace = seen(pad.querySelector('.vpin__face'));
    out.pinKey = seen(pad.querySelector('[data-digit="0"]'));
  } finally {
    document.querySelectorAll('.vpin').forEach((n) => n.remove());
    if (kept === null) localStorage.removeItem('vantara.servers.v1'); else localStorage.setItem('vantara.servers.v1', kept);
  }
  return out;
}

/** «أعضاء الخادم» بعشرة أعضاء في الورقة نفسها، بخادم وهمي في الذاكرة. */
export async function mountMembers() {
  const [{ createOwnerPanel }, { createSheetController }] = await Promise.all([import('/v35/shell/owner-panel.js'), import('/v35/sheet-lifecycle.js')]);
  const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
  const stage = el('div', 'v35');
  stage.id = 'serverStage';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#000';
  stage.innerHTML = '<div class="sheet-backdrop" hidden><div class="sheet"></div></div>';
  document.body.append(stage);
  const accounts = Array.from({ length: 10 }, (_, i) => ({ userId: `u${i}`, username: `member_${i}`, displayName: i ? `عضو رقم ${i}` : 'المالك', owner: !i, lifecycle: 'ACTIVE', suspended: false, devices: i, lastSeen: 1 }));
  const sheet = createSheetController(stage.firstElementChild, stage.querySelector('.sheet'));
  const sync = { adminCall: async (path, body) => {
    const a = accounts.find((x) => x.userId === body?.userId);
    if (path === 'suspend') a.suspended = body.on;
    return { ok: true, status: 200, data: { accounts: structuredClone(accounts) } };
  } };
  createOwnerPanel({ el, sync, toast() {}, iAmOwner: () => true, timeAgo: () => 'أمس', openSheet: sheet.open, closeSheet: sheet.close, doubleConfirm() {}, deps: {}, state: {} }).openAdminPanel();
  await new Promise((r) => setTimeout(r, 900));
}

export function closeServerStage() { document.querySelector('#serverStage')?.remove(); }
