// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  createConversationKey, createIdentity, fingerprint, fromB64, hpkeOpen, hpkeSeal, lockRing, newPairCode, codeKeys, unlockRing, weakPin, openConversationKey, openFile, openMessage,
  safetyNumber, sealFile, sealMessage, signRotation, toB64, verifyRotation,
} from './message-crypto.js';

const hex = (s) => Uint8Array.from(s.match(/../g), (h) => parseInt(h, 16));
const te = new TextEncoder();
const CONV = 'dm:a+b';
const denied = (promise, code) => expect(promise).rejects.toMatchObject({ code });

async function pair() {
  const [a, b, c] = await Promise.all([createIdentity(), createIdentity(), createIdentity()]);
  const made = await createConversationKey({ conv: CONV, by: 'a', identity: a, members: [b.public] });
  return { a, b, c, ...made };
}
const say = (t, content, over = {}) => sealMessage({ key: t.key, conv: CONV, id: 'm1', from: 'a', identity: t.a, content, ...over });
const read = (t, box, over = {}) => openMessage({ key: t.key, conv: CONV, id: 'm1', from: 'a', author: t.a.public, box, ...over });

describe('HPKE', () => {
  // متجه رسمي من cfrg/draft-irtf-cfrg-hpke (test-vectors.json): mode_base، DHKEM(P-256)، HKDF-SHA256، AES-256-GCM
  const TV = {
    info: '4f6465206f6e2061204772656369616e2055726e',
    skRm: '317f915db7bc629c48fe765587897e01e282d3e8445f79f27f65d031a88082b2',
    pkRm: '04abc7e49a4c6b3566d77d0304addc6ed0e98512ffccf505e6a8e3eb25c685136f853148544876de76c0f2ef99cdc3a05ccf5ded7860c7c021238f9e2073d2356c',
    enc: '04c06b4f6bebc7bb495cb797ab753f911aff80aefb86fd8b6fcc35525f3ab5f03e0b21bd31a86c6048af3cb2d98e0d3bf01da5cc4c39ff5370d331a4f1f7d5a4e0',
    aad: '436f756e742d30',
    ct: '58c61a45059d0c5704560e9d88b564a8b63f1364b8d1fcb3c4c6ddc1d291742465e902cd216f8908da49f8f96f',
    pt: '4265617574792069732074727574682c20747275746820626561757479',
  };
  const privateKey = () => crypto.subtle.importKey('jwk', {
    kty: 'EC', crv: 'P-256', d: toB64(hex(TV.skRm)), x: toB64(hex(TV.pkRm).slice(1, 33)), y: toB64(hex(TV.pkRm).slice(33)),
  }, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);

  it('يفتح المتجه الرسمي بايتًا ببايت', async () => {
    expect(await hpkeOpen(await privateKey(), hex(TV.pkRm), hex(TV.enc), hex(TV.info), hex(TV.aad), hex(TV.ct))).toEqual(hex(TV.pt));
  });
  it('ما يغلقه يفتحه صاحبه بنفس السياق وحده', async () => {
    const k = await privateKey();
    const { enc, ct } = await hpkeSeal(hex(TV.pkRm), te.encode('i'), te.encode('a'), te.encode('سر'));
    expect(new TextDecoder().decode(await hpkeOpen(k, hex(TV.pkRm), enc, te.encode('i'), te.encode('a'), ct))).toBe('سر');
    await denied(hpkeOpen(k, hex(TV.pkRm), enc, te.encode('غيره'), te.encode('a'), ct), 'corrupt');
    await denied(hpkeOpen(k, hex(TV.pkRm), enc, te.encode('i'), te.encode('غيره'), ct), 'corrupt');
    await denied(hpkeSeal(new Uint8Array(65).fill(4), te.encode('i'), te.encode('a'), te.encode('x')), 'corrupt');
  });
});

describe('الرسالة', () => {
  it('يقرؤها الطرف الآخر وكاتبها من جهاز ثانٍ، ولا يظهر منها شيء في ما يُرفع', async () => {
    const t = await pair();
    const content = { type: 'work', body: 'لازم تشوفه 🔥', work: { ref: 'anime:1', title: 'عمل', at: { label: 'الحلقة 12', clock: '14:20' } }, replyTo: 'first-message-id' };
    const box = await say(t, content);
    const wire = JSON.stringify([box, t.sealed]);
    for (const secret of ['anime:1', 'الحلقة', '"work"', 'first-message-id']) expect(wire).not.toContain(secret);
    for (const identity of [t.b, t.a]) {
      const key = await openConversationKey({ conv: CONV, by: 'a', author: t.a.public, identity, sealed: JSON.parse(JSON.stringify(t.sealed)) });
      expect(await read(t, JSON.parse(JSON.stringify(box)), { key })).toEqual(content);
    }
  });
  it('من لم يُسلَّم المفتاح لا يفتحها، ولو كان عنده كل ما على الخادم', async () => {
    const t = await pair();
    await denied(openConversationKey({ conv: CONV, by: 'a', author: t.a.public, identity: t.c, sealed: t.sealed }), 'no_key');
    // يضع بصمته على صندوق غيره: التوقيع يكشفه أولًا
    const mine = await fingerprint(t.c.public);
    const theirs = t.sealed.wraps[await fingerprint(t.b.public)];
    await denied(openConversationKey({ conv: CONV, by: 'a', author: t.a.public, identity: t.c, sealed: { ...t.sealed, wraps: { [mine]: theirs } } }), 'forged');
  });
  it('لا تُنسب لغير كاتبها، ولا تُنقل لمحادثة أخرى، ولا يُعاد استعمالها بمعرّف آخر', async () => {
    const t = await pair();
    const box = await say(t, { type: 'text', body: 'هلا' });
    await denied(read(t, box, { author: t.b.public }), 'forged');
    await denied(read(t, box, { from: 'b' }), 'forged');
    await denied(read(t, box, { conv: 'dm:a+c' }), 'forged');
    await denied(read(t, box, { id: 'm2' }), 'forged');
    // عضو يملك مفتاح المحادثة ويوقع بنفسه مدعيًا أنه غيره
    const fake = await say(t, { type: 'text', body: 'أنا غيري' }, { identity: t.b });
    await denied(read(t, fake), 'forged');
  });
  it('أي بت يتغيّر يُرفض', async () => {
    const t = await pair();
    const box = await say(t, { type: 'text', body: 'هلا' });
    for (const field of ['n', 'c', 's']) {
      const bytes = fromB64(box[field]);
      bytes[3] ^= 1;
      await denied(read(t, { ...box, [field]: toB64(bytes) }), 'forged');
    }
    await denied(read(t, { ...box, k: 'x' }), 'no_key');
    await denied(read(t, { ...box, v: 2 }), 'unsupported');
  });
  it('الطول الظاهر لا يفرق بين رسالتين قصيرتين', async () => {
    const t = await pair();
    const [a, b] = [await say(t, { type: 'text', body: 'لا' }), await say(t, { type: 'text', body: 'نعم، الليلة بعد العشاء إن شاء الله' })];
    expect(a.c.length).toBe(b.c.length);
    expect(a.n).not.toBe(b.n);
  });
});

describe('تبديل المفتاح مع تغيّر الأعضاء', () => {
  it('الداخل لا يفتح ما قبله، والخارج لا يفتح ما بعده', async () => {
    const t = await pair();
    const before = await say(t, { type: 'text', body: 'قبل' });
    // دخل c وخرج b
    const next = await createConversationKey({ conv: CONV, by: 'a', identity: t.a, members: [t.c.public] });
    const after = await say(t, { type: 'text', body: 'بعد' }, { key: next.key });
    const c = await openConversationKey({ conv: CONV, by: 'a', author: t.a.public, identity: t.c, sealed: next.sealed });
    expect(await read(t, after, { key: c })).toMatchObject({ body: 'بعد' });
    await denied(read(t, before, { key: c }), 'no_key');
    // حتى لو كذب معرّف المفتاح: التوقيع مربوط به
    await denied(read(t, { ...before, k: c.id }, { key: c }), 'forged');
    await denied(openConversationKey({ conv: CONV, by: 'a', author: t.a.public, identity: t.b, sealed: next.sealed }), 'no_key');
  });
  it('مفتاح مختلف لكل عضو تحت معرّف واحد يُكشف', async () => {
    const t = await pair();
    const other = await createConversationKey({ conv: CONV, by: 'a', identity: t.a, members: [t.b.public] });
    await denied(openConversationKey({ conv: CONV, by: 'a', author: t.a.public, identity: t.b, sealed: { ...other.sealed, id: t.sealed.id } }), 'forged');
  });
});

describe('الهوية', () => {
  it('رقم الأمان واحد عند الطرفين، ويتغيّر إن توسط أحد', async () => {
    const { a, b, c } = await pair();
    const n = await safetyNumber(a.public, b.public);
    expect(n).toMatch(/^(\d{5} ){11}\d{5}$/);
    expect(await safetyNumber(b.public, a.public)).toBe(n);
    expect(await safetyNumber(a.public, c.public)).not.toBe(n);
  });
  it('تبديل الهوية يشهد له القديم وحده', async () => {
    const { a, b, c } = await pair();
    const proof = await signRotation(a, b, 'a');
    await verifyRotation(a.public, b.public, 'a', proof);
    await denied(verifyRotation(a.public, c.public, 'a', proof), 'forged');
    await denied(verifyRotation(a.public, b.public, 'z', proof), 'forged');
  });
  const unlock = async (sealed, kind, code, userId) => {
    const { key, proof } = await codeKeys({ kind, code, salt: sealed.salt, rounds: sealed.rounds, userId });
    return { proof, ring: await unlockRing(sealed.vault, { kind, key, userId }) };
  };
  it('تنتقل لجهاز ثانٍ بالرمز: يقرأ القديم ويوقع، وبرمز خطأ لا شيء', async () => {
    const t = await pair();
    const box = await say(t, { type: 'text', body: 'قديمة' });
    const code = newPairCode();
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
    const sealed = JSON.parse(JSON.stringify(await lockRing([{ version: 3, identity: t.b }], { kind: 'pair', code, userId: 'b' })));
    expect(JSON.stringify(sealed)).not.toContain(t.b.public.kem);
    const { ring, proof } = await unlock(sealed, 'pair', code.toLowerCase().replace('-', ' '), 'b');
    expect(proof).toBe(sealed.proof);
    expect(ring[0].version).toBe(3);
    const phone2 = ring[0].identity;
    const key = await openConversationKey({ conv: CONV, by: 'a', author: t.a.public, identity: phone2, sealed: t.sealed });
    expect(await read(t, box, { key })).toMatchObject({ body: 'قديمة' });
    const reply = await sealMessage({ key, conv: CONV, id: 'm2', from: 'b', identity: phone2, content: { type: 'text', body: 'رد' } });
    expect(await openMessage({ key: t.key, conv: CONV, id: 'm2', from: 'b', author: t.b.public, box: reply })).toMatchObject({ body: 'رد' });
    await denied(unlock(sealed, 'pair', newPairCode(), 'b'), 'bad_code');
    await denied(unlock(sealed, 'pair', code, 'c'), 'bad_code');
    await denied(unlock(sealed, 'pair', '1234', 'b'), 'bad_code');
  }, 30_000);
  it('الرقم السري: يُقبل بالأرقام العربية، ولا يخفض الخادم كلفة تجربته، والسهل منه يُعرف', async () => {
    const { a } = await pair();
    const sealed = await lockRing([{ version: 1, identity: a }], { kind: 'pin', code: ' 482917 ', userId: 'a' });
    expect((await unlock(sealed, 'pin', '٤٨٢٩١٧', 'a')).ring[0].identity.public).toEqual(a.public);
    await denied(codeKeys({ kind: 'pin', code: '482917', salt: sealed.salt, rounds: 1000, userId: 'a' }), 'unsupported');
    await denied(lockRing([{ version: 1, identity: a }], { kind: 'pin', code: '12345', userId: 'a' }), 'bad_code');
    for (const easy of ['000000', '123456', '٩٨٧٦٥٤']) expect(weakPin(easy), easy).toBe(true);
    for (const fine of ['482917', '112233', 'قطتي سوداء']) expect(weakPin(fine), fine).toBe(false);
  }, 30_000);
});

it('الملف: ما على الخادم لا يُفتح بلا مفتاحه الذي في الرسالة', async () => {
  const voice = crypto.getRandomValues(new Uint8Array(70_000 % 65_536));
  const { bytes, secret } = await sealFile(voice);
  expect(bytes.length).toBe(voice.length + 16);
  expect(await openFile(bytes, secret)).toEqual(voice);
  bytes[9] ^= 1;
  await denied(openFile(bytes, secret), 'corrupt');
});
