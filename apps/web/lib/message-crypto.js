/**
 * تشفير المحادثات من طرف لطرف. وحدة مستقلة: لا تعرف خادمًا ولا تخزينًا ولا واجهة، وتعمل بـWebCrypto وحده.
 *
 * كل ما فيها معيار منشور، ولا خوارزمية من عندنا:
 *   HPKE الأساسي (RFC 9180): DHKEM(P-256, HKDF-SHA256) + HKDF-SHA256 + AES-256-GCM   لتسليم مفتاح المحادثة لكل عضو
 *   AES-256-GCM                                                                    للرسائل والملفات
 *   ECDSA P-256 / SHA-256                                                          لإثبات الكاتب
 *   HKDF-SHA256                                                                    لاشتقاق المفاتيح من سر عشوائي
 * P-256 لا X25519: WebView القديم (Chromium 113) لا يعرف X25519 ولا Ed25519 في WebCrypto.
 *
 * الشكل:
 *   هوية الحساب    زوجان (تسليم وتوقيع) للحساب كله، تشترك فيهما أجهزته. الخادم يحمل العام فقط.
 *   مفتاح محادثة   سر عشوائي يُسلَّم لكل عضو على حدة. يُبدَّل كلما تغيّر الأعضاء، فلا يفتح الداخل ما قبله ولا الخارج ما بعده.
 *   رسالة          مشفرة بمفتاح المحادثة، موقعة من كاتبها، ومربوطة بمحادثتها ومعرّفها: لا تُنقل ولا تُنسب لغيره.
 *
 * ما لا تحميه: من يراسل من ومتى وحجم الرسالة التقريبي، وجهاز مفتوح في يد غيرك. ولا سرية أمامية: من ملك مفتاح
 * الحساب الخاص فتح ما سُلّم له من قبل (السجل يبقى مقروءًا على جهازك الجديد لهذا السبب نفسه).
 */
const V = 1;
const te = new TextEncoder();
const td = new TextDecoder('utf-8', { fatal: true });
const subtle = () => globalThis.crypto.subtle;
const random = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));
const EC = { name: 'ECDH', namedCurve: 'P-256' };
const SIGN = { name: 'ECDSA', namedCurve: 'P-256' };
const SIGN_WITH = { name: 'ECDSA', hash: 'SHA-256' };
const EMPTY = new Uint8Array(0);

/** سبب الفشل بكلمة تفهمها الواجهة: no_key، forged، corrupt، bad_code، unsupported. */
export class MessageCryptoError extends Error {
  constructor(code) { super(code); this.name = 'MessageCryptoError'; this.code = code; }
}
const fail = (code) => { throw new MessageCryptoError(code); };

const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
export const toB64 = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const fromB64 = (text) => {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]*$/.test(text)) fail('corrupt');
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
/** قائمة نصوص ببايتات واحدة لا لبس فيها: للتوقيع وللبيانات المربوطة. */
const bind = (...fields) => te.encode(JSON.stringify(fields.map(String)));
const sha256 = async (bytes) => new Uint8Array(await subtle().digest('SHA-256', bytes));

// ───────────── HPKE الأساسي، رسالة واحدة لكل سياق (RFC 9180 §4 و§5.1 و§6.1) ─────────────

const i2 = (n) => new Uint8Array([n >> 8, n & 255]);
const KEM_SUITE = concat(te.encode('KEM'), i2(0x0010));
const HPKE_SUITE = concat(te.encode('HPKE'), i2(0x0010), i2(0x0001), i2(0x0002));
const LABEL = te.encode('HPKE-v1');

async function hmac(key, data) {
  // ملح فارغ يساوي 32 بايتًا من الأصفار (RFC 2104)، وWebCrypto يرفض المفتاح الفارغ
  const k = await subtle().importKey('raw', key.length ? key : new Uint8Array(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await subtle().sign('HMAC', k, data));
}
const labeledExtract = (suite, salt, label, ikm) => hmac(salt, concat(LABEL, suite, te.encode(label), ikm));
/** كل ما نشتقه 32 بايتًا أو أقل: كتلة توسيع واحدة تكفي. */
const labeledExpand = async (suite, prk, label, info, length) =>
  (await hmac(prk, concat(i2(length), LABEL, suite, te.encode(label), info, new Uint8Array([1])))).slice(0, length);

async function hpkeContext(dh, enc, pkR, info) {
  const prk = await labeledExtract(KEM_SUITE, EMPTY, 'eae_prk', dh);
  const shared = await labeledExpand(KEM_SUITE, prk, 'shared_secret', concat(enc, pkR), 32);
  const context = concat(new Uint8Array([0]), await labeledExtract(HPKE_SUITE, EMPTY, 'psk_id_hash', EMPTY), await labeledExtract(HPKE_SUITE, EMPTY, 'info_hash', info));
  const secret = await labeledExtract(HPKE_SUITE, shared, 'secret', EMPTY);
  const key = await subtle().importKey('raw', await labeledExpand(HPKE_SUITE, secret, 'key', context, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { key, iv: await labeledExpand(HPKE_SUITE, secret, 'base_nonce', context, 12) };
}
const dhBits = async (priv, pub) => new Uint8Array(await subtle().deriveBits({ name: 'ECDH', public: pub }, priv, 256));
/** نقطة ليست على المنحنى يرفضها WebCrypto نفسه عند الاستيراد. */
const importPoint = (raw, algorithm, uses) => subtle().importKey('raw', raw, algorithm, true, uses).catch(() => fail('corrupt'));

export async function hpkeSeal(pkRaw, info, aad, plain) {
  const pkR = await importPoint(pkRaw, EC, []);
  const e = await subtle().generateKey(EC, true, ['deriveBits']);
  const enc = new Uint8Array(await subtle().exportKey('raw', e.publicKey));
  const { key, iv } = await hpkeContext(await dhBits(e.privateKey, pkR), enc, pkRaw, info);
  return { enc, ct: new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, plain)) };
}
export async function hpkeOpen(privateKey, pkRaw, enc, info, aad, ct) {
  const { key, iv } = await hpkeContext(await dhBits(privateKey, await importPoint(enc, EC, [])), enc, pkRaw, info);
  return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, ct).catch(() => fail('corrupt')));
}

// ───────────── هوية الحساب ─────────────

/** العام وحده يخرج من الجهاز: `public`. */
export async function createIdentity() {
  const [kem, sig] = await Promise.all([subtle().generateKey(EC, true, ['deriveBits']), subtle().generateKey(SIGN, true, ['sign', 'verify'])]);
  const raw = async (k) => toB64(new Uint8Array(await subtle().exportKey('raw', k)));
  return { kem: kem.privateKey, sig: sig.privateKey, public: { v: V, kem: await raw(kem.publicKey), sig: await raw(sig.publicKey) } };
}
/** بصمة الهوية: ما يثبّته كل جهاز عن غيره، وعليها يُوجَّه المفتاح المسلَّم. */
export const fingerprint = async (pub) => (pub?.v === V ? toB64(await sha256(bind('vantara identity', V, pub.kem, pub.sig))) : fail('unsupported'));

/** «رقم الأمان» بين اثنين: ستون رقمًا متطابقة على الجهازين إن لم يتوسط أحد. */
export async function safetyNumber(pubA, pubB) {
  const [a, b] = [await fingerprint(pubA), await fingerprint(pubB)].sort();
  const digits = async (n) => {
    const h = new DataView((await sha256(bind('vantara safety number', V, a, b, n))).buffer);
    return Array.from({ length: 6 }, (_, i) => String(h.getUint32(i * 4) % 100_000).padStart(5, '0'));
  };
  return [...await digits(0), ...await digits(1)].join(' ');
}

const sign = async (key, bytes) => toB64(new Uint8Array(await subtle().sign(SIGN_WITH, key, bytes)));
async function verify(pub, signature, bytes) {
  if (pub?.v !== V) fail('unsupported');
  const key = await importPoint(fromB64(pub.sig), SIGN, ['verify']);
  if (!await subtle().verify(SIGN_WITH, key, fromB64(signature), bytes)) fail('forged');
}

const rotation = async (userId, from, to) => bind('vantara rotate', V, userId, await fingerprint(from), await fingerprint(to));
/** المفتاح القديم يشهد للجديد: صاحبه بدّله، لا الخادم. بلا هذه الشهادة تقول الواجهة «تغيّر مفتاح فلان». */
export const signRotation = async (old, next, userId) => sign(old.sig, await rotation(userId, old.public, next.public));
export const verifyRotation = async (oldPub, nextPub, userId, proof) => verify(oldPub, proof, await rotation(userId, oldPub, nextPub));

// ───────────── مفتاح المحادثة ─────────────

async function derive(secret, purpose) {
  const base = await subtle().importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: EMPTY, info: bind('vantara conversation', V, purpose) }, base, 256));
}
/** معرّف المفتاح مشتق منه: لا يستطيع صانعه أن يسلّم كل عضو مفتاحًا مختلفًا تحت معرّف واحد. */
async function conversationKey(secret) {
  return {
    id: toB64(await derive(secret, 'id')),
    key: await subtle().importKey('raw', await derive(secret, 'messages'), 'AES-GCM', false, ['encrypt', 'decrypt']),
  };
}
const wrapInfo = (conv, keyId) => bind('vantara conversation key', V, conv, keyId);
const keySigned = (conv, keyId, by, wraps) => bind('vantara conversation key', V, conv, keyId, by, JSON.stringify(Object.keys(wraps).sort().map((k) => [k, wraps[k]])));

/**
 * مفتاح جديد لمحادثة، مسلَّم لكل عضو (وللمرسل نفسه: أجهزته الأخرى تحتاجه).
 * @returns {{ key: { id: string, key: CryptoKey }, sealed: object }} `sealed` يُرفع كما هو.
 */
export async function createConversationKey({ conv, by, identity, members }) {
  const secret = random(32);
  const key = await conversationKey(secret);
  const wraps = {};
  for (const pub of [identity.public, ...members]) {
    const to = await fingerprint(pub);
    if (wraps[to]) continue;
    const { enc, ct } = await hpkeSeal(fromB64(pub.kem), wrapInfo(conv, key.id), bind(to), secret);
    wraps[to] = `${toB64(enc)}.${toB64(ct)}`;
  }
  return { key, sealed: { v: V, id: key.id, wraps, s: await sign(identity.sig, keySigned(conv, key.id, by, wraps)) } };
}

export async function openConversationKey({ conv, by, author, identity, sealed }) {
  if (sealed?.v !== V) fail('unsupported');
  await verify(author, sealed.s, keySigned(conv, sealed.id, by, sealed.wraps));
  const me = await fingerprint(identity.public);
  const [enc, ct] = String(sealed.wraps[me] ?? '').split('.');
  if (!enc || !ct) fail('no_key');
  const secret = await hpkeOpen(identity.kem, fromB64(identity.public.kem), fromB64(enc), wrapInfo(conv, sealed.id), bind(me), fromB64(ct));
  const key = await conversationKey(secret);
  return key.id === sealed.id ? key : fail('forged');
}

// ───────────── الرسالة ─────────────

/** الطول الظاهر للخادم مضاعفات 128: «نعم» و«لا» لا تُفرَّقان بحجمهما. مسافات بعد JSON لا تغيّر قراءته. */
const PAD = 128;
function pack(content) {
  const text = JSON.stringify(content);
  const size = te.encode(text).length;
  return te.encode(text + ' '.repeat((PAD - (size % PAD)) % PAD));
}
const messageFields = (conv, id, from, keyId) => ['vantara message', V, conv, id, from, keyId];

/** `content` أي شيء تعرضه الواجهة: نوع الرسالة ونصها وما ترد عليه والعمل ومكانه. الخادم يرى صندوقًا مقفلًا. */
export async function sealMessage({ key, conv, id, from, identity, content }) {
  const iv = random(12);
  const fields = messageFields(conv, id, from, key.id);
  const ct = toB64(new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: bind(...fields) }, key.key, pack(content))));
  const n = toB64(iv);
  return { v: V, k: key.id, n, c: ct, s: await sign(identity.sig, bind(...fields, n, ct)) };
}

/** `author` الهوية المثبتة على هذا الجهاز لصاحب `from`، لا ما أرسله الخادم مع الرسالة. */
export async function openMessage({ key, conv, id, from, author, box }) {
  if (box?.v !== V) fail('unsupported');
  if (!key || box.k !== key.id) fail('no_key');
  const fields = messageFields(conv, id, from, key.id);
  await verify(author, box.s, bind(...fields, box.n, box.c));
  const plain = await subtle().decrypt({ name: 'AES-GCM', iv: fromB64(box.n), additionalData: bind(...fields) }, key.key, fromB64(box.c)).catch(() => fail('corrupt'));
  try { return JSON.parse(td.decode(plain)); } catch { return fail('corrupt'); }
}

// ───────────── الملف (صوت، صورة) ─────────────

/** لكل ملف مفتاحه، ويسافر المفتاح داخل الرسالة المشفرة. الخادم يحفظ بايتات لا يعرف نوعها. */
export async function sealFile(bytes) {
  const secret = random(32);
  const iv = random(12);
  const key = await subtle().importKey('raw', secret, 'AES-GCM', false, ['encrypt']);
  return { bytes: new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, key, bytes)), secret: { k: toB64(secret), n: toB64(iv) } };
}
export async function openFile(bytes, { k, n }) {
  const key = await subtle().importKey('raw', fromB64(k), 'AES-GCM', false, ['decrypt']);
  return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: fromB64(n) }, key, bytes).catch(() => fail('corrupt')));
}

// ───────────── نقل الهوية لجهاز آخر، واسترجاعها ─────────────

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** عشوائي كله، خمس بتات لكل حرف: 26 حرفًا (130 بت) لرمز الاسترجاع، و16 (80 بت) لرمز النقل المؤقت. لا يُختار باليد. */
export const newCode = (length = 26) => Array.from(random(length), (b) => ALPHABET[b & 31]).join('').replace(/.{4}(?=.)/g, '$&-');
/** ما يخطئ فيه الناسخ: O صفر، وI وL واحد. */
const readCode = (code) => {
  const clean = String(code ?? '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
  return clean.length >= 16 && [...clean].every((c) => ALPHABET.includes(c)) ? te.encode(clean) : fail('bad_code');
};
async function codeKey(code, salt) {
  const base = await subtle().importKey('raw', readCode(code), 'HKDF', false, ['deriveKey']);
  return subtle().deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: bind('vantara vault', V) }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
const PRIVATE = [['kem', EC, ['deriveBits']], ['sig', SIGN, ['sign']]];

/** الهوية كاملة مقفلة بالرمز. الخادم يحملها ولا يفتحها؛ الرمز لا يُرسل إليه أبدًا. */
export async function lockIdentity(identity, code, userId) {
  const salt = random(16);
  const iv = random(12);
  const keys = {};
  for (const [name] of PRIVATE) keys[name] = await subtle().exportKey('jwk', identity[name]);
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: bind('vantara vault', V, userId) }, await codeKey(code, salt), te.encode(JSON.stringify({ keys, public: identity.public })));
  return { v: V, s: toB64(salt), n: toB64(iv), c: toB64(new Uint8Array(ct)) };
}
export async function unlockIdentity(vault, code, userId) {
  if (vault?.v !== V) fail('unsupported');
  const key = await codeKey(code, fromB64(vault.s));
  const plain = await subtle().decrypt({ name: 'AES-GCM', iv: fromB64(vault.n), additionalData: bind('vantara vault', V, userId) }, key, fromB64(vault.c)).catch(() => fail('bad_code'));
  const { keys, public: pub } = JSON.parse(td.decode(plain));
  const out = { public: pub };
  for (const [name, algorithm, uses] of PRIVATE) out[name] = await subtle().importKey('jwk', keys[name], algorithm, true, uses);
  return out;
}
