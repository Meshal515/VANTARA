/**
 * محرك المحادثات الخاصة والمجموعات على هذا الجهاز: يفتح ما وصل، ويقفل ما يُرسل، ويحرس المفاتيح.
 *
 *   الخادم      صفوف مقفلة (sync.rows)            ← المزامنة العادية، بلا اتصال كذلك
 *   هذا الملف   يفتحها في الذاكرة وحدها             ← لا نص صريح يُكتب على القرص إلا ما لم يُرسل بعد (صندوق الصادر)
 *   الواجهة     v35/messages/store.js                 ← لا تعرف مفتاحًا ولا صندوقًا
 *
 * حالة هذا الجهاز (`status`):
 *   off          خادم لا يعرف المحادثات، أو لم تصل صفوفها بعد
 *   ready        عنده مفتاح الحساب الحالي: يقرأ ويكتب
 *   locked       للحساب مفتاح ليس على هذا الجهاز: رقم سري، أو جهاز آخر، أو بداية جديدة
 *   unavailable  الجهاز لا يحفظ المفاتيح. لا تُنشر هوية تضيع مع الإغلاق
 */
import {
  cleanPin, codeKeys, createConversationKey, createIdentity, fingerprint, lockRing, newPairCode, openConversationKey, openFile, openMessage,
  PIN_MIN, sealFile, sealMessage, signRotation, unlockRing, verifyRotation, weakPin,
} from './message-crypto.js';
import { createMessageKeys } from './message-keys.js';

export { PIN_MIN, cleanPin, weakPin };
export const directId = (a, b) => `dm:${[a, b].sort().join('+')}`;
/** محاولات إقفال رسالة واحدة قبل أن يُقال لصاحبها إنها لم تُرسل. */
const MAX_TRIES = 6;
/** رسائل تُفتح معًا ثم ترسم الشاشة: محادثة طويلة تظهر من أحدثها بلا انتظار أولها. */
const OPEN_BATCH = 40;
const TABLES = ['conversations', 'conversation_members', 'conversation_messages', 'conversation_keys', 'conversation_reactions', 'conversation_reads', 'message_identities', 'majlis_hidden'];
/** تذكير الرقم السري: بعد خامس رسالة ترسلها، ثم كل ثلاثين إن قلت لاحقًا. */
export const PIN_AFTER = 5;
export const PIN_AGAIN = 30;

const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };
const same = (a, b) => Boolean(a && b && a.kem === b.kem && a.sig === b.sig);

export function createConversations({ sync, keys = createMessageKeys(), now = Date.now }) {
  const net = sync.conversations;
  const listeners = new Set();
  const emit = () => { for (const fn of [...listeners]) fn(); };

  // ما يخص الحساب الحالي. يُستبدل كله مع تبديله.
  let me = null, scope = null, epoch = 0;
  let status = 'off', identity = null, ring = [], pins = {}, prefs = {}, hasPin = null;
  let outbox = new Map(), opened = new Map(), convKeys = new Map(), fresh = new Map(), files = new Map();

  const rows = (table, where) => sync.rows(table, where);
  const row = (table, key) => sync.row(table, key);
  const conversation = (id) => row('conversations', id) ?? null;
  const membersOf = (conv) => rows('conversation_members', (m) => m.conv_id === conv && !m.left_at);
  const isMember = (conv, who = me) => { const m = row('conversation_members', `${conv}/${who}`); return Boolean(m && !m.left_at); };
  const identitiesOf = (who) => rows('message_identities', (r) => r.user_id === who).map((r) => ({ version: r.version, public: parse(r.public_json), proof: r.proof })).filter((r) => r.public).sort((a, b) => a.version - b.version);
  /** المفتاح الذي يُقفل له الآن: آخر ما ثبّته هذا الجهاز عنه. null: لم يفتح نسخة تعرف التشفير بعد. */
  const keyOf = (who) => (who === me ? identity?.public : pins[who]?.list.at(-1)?.public) ?? null;

  // ───────────── الدور: خطوة واحدة في كل وقت، وما يصل أثناءها يعيدها ─────────────

  let running = null, again = false, stopped = false;
  function wake() {
    if (stopped) return Promise.resolve();
    if (running) { again = true; return running; }
    running = (async () => {
      do { again = false; await step().catch((error) => { if (error?.message !== 'moved') console.warn('conversations', error?.code ?? error?.name ?? 'failed'); }); } while (again);
    })().finally(() => { running = null; });
    return running;
  }
  /** كل انتظار قد يعود والحساب غيره: ما بدأ لحساب لا يكتب في حساب آخر. */
  const guard = (mine) => { if (mine !== epoch) throw new Error('moved'); };

  async function step() {
    const owner = net?.owner ?? null;
    if (owner !== me) await enter(owner);
    if (!me) return;
    const mine = epoch, before = status;
    if (!sync.supports('conversations')) status = 'off';
    else {
      await settleIdentity(mine);
      await settlePins(mine);
      if (status === 'ready') await deliver(mine);
      await openWaiting(mine);
    }
    if (before !== status) emit();
  }

  async function enter(owner) {
    epoch += 1;
    const mine = epoch;
    for (const f of files.values()) if (f.url) URL.revokeObjectURL?.(f.url);
    me = owner; scope = owner ? net.scope : null; status = 'off'; identity = null; ring = []; pins = {}; prefs = {}; hasPin = null;
    outbox = new Map(); opened = new Map(); convKeys = new Map(); fresh = new Map(); files = new Map();
    if (!owner) return emit();
    try {
      const [kept, known, chosen, waiting] = await Promise.all([keys.get(scope, 'ring'), keys.get(scope, 'pins'), keys.get(scope, 'prefs'), keys.list(scope, 'out')]);
      guard(mine);
      ring = kept ?? []; pins = known ?? {}; prefs = chosen ?? {};
      outbox = new Map(waiting.sort((a, b) => a.at - b.at).map((e) => [e.id, e]));
      readable = true;
    } catch (error) { if (error.message === 'moved') throw error; readable = false; }
    emit();
  }
  let readable = false;
  const savePrefs = (patch) => { prefs = { ...prefs, ...patch }; void keys.put(scope, 'prefs', prefs); };

  // ───────────── هوية الحساب ─────────────

  async function keepRing(next, mine) {
    const kept = await keys.put(scope, 'ring', next) && Boolean(await keys.get(scope, 'ring').catch(() => null));
    guard(mine);
    if (kept) ring = next;
    return kept;
  }
  async function settleIdentity(mine) {
    if (!readable) { status = 'unavailable'; return; }
    const latest = identitiesOf(me).at(-1);
    if (latest) {
      const held = ring.find((r) => same(r.identity.public, latest.public));
      // جهازان أنشآ الأولى معًا: الخادم أخذ واحدة، والأخرى لم يُقفل لها شيء
      if (!held && ring.some((r) => r.version === latest.version)) await keepRing(ring.filter((r) => r.version !== latest.version), mine);
      identity = held?.identity ?? null;
      status = held ? 'ready' : 'locked';
      return;
    }
    if (!net.whole) return; // لم تصل الصفوف كلها: غياب الهوية الآن لا يقول شيئًا
    let first = ring.find((r) => r.version === 1);
    if (!first) {
      const made = await createIdentity();
      guard(mine);
      first = { version: 1, identity: made };
      if (!await keepRing([first], mine)) { status = 'unavailable'; return; }
    }
    if (!first.opId || sync.opState(first.opId) === 'rejected') {
      const opId = sync.enqueue('message.identity', { version: 1, public: first.identity.public });
      await keepRing(ring.map((r) => (r.version === 1 ? { ...r, opId } : r)), mine);
    }
    identity = first.identity;
    status = 'ready';
  }

  /**
   * مفاتيح الآخرين: أول ما نراه يُثبَّت، والتالي يُقبل بشهادة سابقه. بلا شهادة يُقبل كذلك (بدّل جهازه وبدأ من جديد)
   * لكن `changedAt` تقولها في المحادثة: لا يتبدل مفتاح أحد بصمت. ومفتاح ثُبِّت لا يستبدله الخادم تحت رقمه.
   */
  async function settlePins(mine) {
    let changed = false;
    const next = { ...pins };
    for (const who of new Set(rows('message_identities').map((r) => r.user_id))) {
      if (who === me) continue;
      const known = next[who]?.list ?? [];
      const news = identitiesOf(who).filter((r) => r.version > (known.at(-1)?.version ?? 0));
      if (!news.length) continue;
      const list = [...known];
      let changedAt = next[who]?.changedAt ?? null;
      for (const r of news) {
        const old = list.at(-1);
        if (old && known.length) {
          const vouched = r.proof ? await verifyRotation(old.public, r.public, who, r.proof).then(() => true, () => false) : false;
          if (!vouched) changedAt = now();
        }
        list.push({ version: r.version, public: r.public });
      }
      next[who] = { list, changedAt };
      changed = true;
    }
    guard(mine);
    if (!changed) return;
    pins = next;
    opened.forEach((o, id) => { if (o.reason === 'no_author') opened.delete(id); });
    await keys.put(scope, 'pins', pins);
    guard(mine);
    emit();
  }
  const publicsOf = (who) => (who === me ? [...ring.map((r) => r.identity.public).reverse(), ...identitiesOf(me).filter((r) => r.version < (ring[0]?.version ?? 1)).map((r) => r.public)] : [...(pins[who]?.list ?? [])].reverse().map((p) => p.public));

  // ───────────── مفتاح المحادثة ─────────────

  /** يفتحه أي مفتاح سابق لحسابي، ويشهد له أي مفتاح معروف لصانعه. */
  async function openKey(conv, keyId) {
    const id = `${conv}/${keyId}`;
    if (convKeys.has(id)) return convKeys.get(id);
    const held = row('conversation_keys', id), sealed = held && parse(held.sealed);
    if (!sealed) return null;
    const gone = held.by_user === '~deleted';
    for (const mineKey of [...ring].reverse()) {
      if (!sealed.wraps?.[await fingerprint(mineKey.identity.public)]) continue;
      for (const author of gone ? [null] : publicsOf(held.by_user)) {
        const key = await openConversationKey({ conv, by: held.by_user, author, identity: mineKey.identity, sealed }).catch(() => null);
        if (key) { const out = { ...key, trusted: !gone }; convKeys.set(id, out); return out; }
      }
    }
    return null;
  }
  /** المفتاح الذي تُقفل به الرسالة الآن: سلّمه عضو معروف، بعد آخر تغيّر في الأعضاء، ولكل من له مفتاح منهم. */
  async function sendingKey(conv, mine) {
    const info = conversation(conv), since = info?.members_rev ?? -1;
    const others = membersOf(conv).filter((m) => m.user_id !== me).map((m) => keyOf(m.user_id)).filter(Boolean);
    const needed = await Promise.all([identity.public, ...others].map(fingerprint));
    guard(mine);
    const covers = (wraps) => needed.every((f) => wraps[f]);
    for (const k of rows('conversation_keys', (r) => r.conv_id === conv && r.rev >= since).sort((a, b) => b.rev - a.rev)) {
      if (!covers(parse(k.sealed)?.wraps ?? {})) continue;
      const key = await openKey(conv, k.key_id);
      guard(mine);
      if (key?.trusted) return key;
    }
    const ready = fresh.get(conv);
    if (ready && ready.since === since && covers(ready.wraps)) return ready.key;
    const { key, sealed } = await createConversationKey({ conv, by: me, identity, members: others });
    guard(mine);
    sync.enqueue('conv.key', { convId: conv, key: sealed, membersRev: since });
    fresh.set(conv, { key, since, wraps: sealed.wraps });
    convKeys.set(`${conv}/${key.id}`, { ...key, trusted: true });
    return key;
  }

  // ───────────── الإرسال ─────────────

  const peerOf = (conv) => (conv.startsWith('dm:') ? conv.slice(3).split('+').find((u) => u !== me) : null);
  const keepEntry = (e) => { outbox.set(e.id, e); return keys.putItem(scope, 'out', e.id, e); };
  const dropEntry = (id) => { outbox.delete(id); return keys.dropItem(scope, 'out', id); };

  /**
   * الرسالة في الصندوق حتى يظهر صفها من الخادم. إقفالها من جديد بالمعرّف نفسه آمن دائمًا: الخادم يبقي الأولى.
   * ما ينتظر (`waiting`): peer لم يحدّث صاحبه بعد، media ملفها لم يُرفع.
   */
  async function deliver(mine) {
    const unsettled = new Set(net.takeUnsettled());
    for (const e of [...outbox.values()]) {
      const landed = row('conversation_messages', e.id);
      if (landed) {
        if (landed.box) opened.set(e.id, { content: e.content, box: landed.box });
        // وصورتها المعروضة تبقى هي نفسها: لا تُنزَّل من جديد
        const shown = files.get(`out:${e.id}`);
        if (shown && landed.media_id) { files.set(landed.media_id, shown); files.delete(`out:${e.id}`); }
        await dropEntry(e.id); guard(mine); emit(); continue;
      }
      if (e.failed) continue;
      if (e.opId) {
        const state = sync.opState(e.opId);
        if (state === 'pending') continue;
        if (state === 'rejected') { await keepEntry({ ...e, failed: 'rejected' }); guard(mine); emit(); continue; }
        if (!unsettled.has(e.id)) {
          // أُقرّت ولم يظهر صفها. سحب كامل بعدها ولا أثر لها: لم تدخل (أُغلق التطبيق قبل أن يقرأ الرد)
          if (!e.doneAt) { await keepEntry({ ...e, doneAt: now() }); guard(mine); continue; }
          if (net.pulledAt <= e.doneAt) continue;
        }
        if (e.tries >= MAX_TRIES || (conversation(e.conv) && !isMember(e.conv))) { await keepEntry({ ...e, failed: 'rejected' }); guard(mine); emit(); continue; }
      }
      const peer = peerOf(e.conv);
      if (peer && !keyOf(peer)) { if (e.waiting !== 'peer') { await keepEntry({ ...e, waiting: 'peer' }); guard(mine); emit(); } continue; }
      if (!conversation(e.conv)) { if (!peer) continue; sync.enqueue('conv.open', { userId: peer }); }
      let content = e.content, mediaId = e.mediaId ?? null;
      if (e.file && !mediaId) {
        const sent = await sendFile(e).catch((error) => ({ error }));
        guard(mine);
        if (sent.error) {
          if ([413, 400].includes(sent.error.status)) { await keepEntry({ ...e, failed: sent.error.status === 413 ? 'too_large' : 'rejected' }); emit(); } else retryLater();
          continue;
        }
        if (!sent.id) continue; // المحادثة لم يعرفها الخادم بعد: الملف بعدها
        mediaId = sent.id; content = { ...content, media: { ...content.media, ...sent.secret } };
      }
      const key = await sendingKey(e.conv, mine);
      const box = await sealMessage({ key, conv: e.conv, id: e.id, from: me, identity, content });
      guard(mine);
      const opId = sync.enqueue('conv.send', { convId: e.conv, id: e.id, box, ...(mediaId ? { mediaId } : {}) });
      await keepEntry({ ...e, content, mediaId, file: mediaId ? null : e.file, opId, tries: (e.tries ?? 0) + 1, doneAt: null, waiting: null });
      guard(mine);
    }
  }
  async function sendFile(e) {
    if (conversation(e.conv)?.members_rev === -1 || !conversation(e.conv)) return {};
    const { bytes, secret } = await sealFile(e.file);
    const { id } = await net.upload(e.conv, bytes);
    return { id, secret };
  }
  let retry = null, delay = 0;
  function retryLater() { if (retry) return; delay = Math.min(300_000, (delay || 4_000) * 2); retry = setTimeout(() => { retry = null; void wake(); }, delay); retry.unref?.(); }

  /** المعرّف فورًا، والحفظ والإقفال والإرسال بعده بترتيبهما. */
  function send(conv, content, { file = null, preview = null } = {}) {
    const e = { id: crypto.randomUUID(), conv, content, file, at: now(), tries: 0 };
    if (preview) files.set(`out:${e.id}`, { url: preview });
    outbox.set(e.id, e);
    savePrefs({ sent: (prefs.sent ?? 0) + 1 });
    emit();
    void keys.putItem(scope, 'out', e.id, e).then(() => wake());
    return e.id;
  }

  /** ما أضيفه أنا إلى رسالة: تفاعلي ووقت قراءتي معًا، فلا يمحو أحدهما الآخر. */
  async function annotate(conv, messageId, patch) {
    if (status !== 'ready') return;
    const mine = epoch, id = `re:${messageId}/${me}`, was = opened.get(id)?.content ?? {};
    const content = Object.fromEntries(Object.entries({ ...was, ...patch }).filter(([, v]) => v));
    if (!Object.keys(content).length) { sync.enqueue('conv.react', { messageId, box: null }); return; }
    const key = await sendingKey(conv, mine);
    const box = await sealMessage({ key, conv, id: `re:${messageId}`, from: me, identity, content });
    guard(mine);
    sync.enqueue('conv.react', { messageId, box });
  }

  // ───────────── القراءة ─────────────

  let wanted = new Set();
  /** محتوى الرسالة إن فُتح، وإلا سبب غيابه. ما لم يُفتح يُطلب، وتُنادى الواجهة حين يُفتح. */
  function content(r) {
    const o = opened.get(r.id);
    if (o && o.box === r.box) return o;
    // رسالتي التي وصل صفها الآن: نصها معي، فلا تختفي لحظة ثم تعود
    if (outbox.has(r.id) && r.sender_id === me) return { content: outbox.get(r.id).content, box: r.box };
    wanted.add(r.id);
    queueMicrotask(() => void wake());
    return { reason: status === 'locked' ? 'locked' : 'opening' };
  }
  async function openRow(r) {
    const box = parse(r.box);
    if (!box) return { reason: 'corrupt' };
    const key = await openKey(r.conv_id, box.k);
    if (!key) return { reason: status === 'locked' ? 'locked' : 'no_key' };
    const authors = publicsOf(r.sender_id);
    if (!authors.length) return { reason: 'no_author' };
    let reason = 'forged';
    for (const author of authors) {
      try { return { content: await openMessage({ key, conv: r.conv_id, id: r.id, from: r.sender_id, author, box }) }; } catch (error) { reason = error?.code ?? 'corrupt'; if (reason !== 'forged') break; }
    }
    return { reason };
  }
  async function openWaiting(mine) {
    while (wanted.size) {
      const list = [...wanted].map((id) => row('conversation_messages', id)).filter((r) => r?.box && opened.get(r.id)?.box !== r.box).sort((a, b) => b.created_at - a.created_at);
      wanted = new Set();
      for (let i = 0; i < list.length; i += OPEN_BATCH) {
        await Promise.all(list.slice(i, i + OPEN_BATCH).map(async (r) => {
          const out = await openRow(r);
          if (mine === epoch) opened.set(r.id, { ...out, box: r.box });
        }));
        guard(mine);
        emit();
      }
    }
    // ردود الفعل صناديق مقفلة كذلك
    let news = false;
    for (const x of rows('conversation_reactions', (r) => r.box)) {
      const id = `re:${x.message_id}/${x.user_id}`;
      if (opened.get(id)?.box === x.box) continue;
      const conv = row('conversation_messages', x.message_id)?.conv_id;
      if (!conv) continue;
      const out = await openRow({ id: `re:${x.message_id}`, conv_id: conv, sender_id: x.user_id, box: x.box });
      guard(mine);
      opened.set(id, { ...out, box: x.box });
      news = true;
    }
    if (news) emit();
  }
  /** وصل مفتاح أو هوية أو فُتح القفل: ما تعذّر لغيابها يُعاد. */
  function forgetMissing() { for (const [id, o] of opened) if (['no_key', 'locked', 'no_author'].includes(o.reason)) opened.delete(id); }

  /** رابط ملف الرسالة على هذا الجهاز، أو null وهو يُجلب ويُفتح. */
  function fileUrl(mediaId, secret, type) {
    const held = files.get(mediaId);
    if (held) return held.url ?? null;
    const mine = epoch;
    files.set(mediaId, {});
    void file(mediaId, secret, type).then((blob) => {
      if (mine !== epoch) return;
      files.set(mediaId, { url: URL.createObjectURL(blob) });
      emit();
    }).catch(() => { if (mine === epoch) setTimeout(() => files.delete(mediaId), 15_000).unref?.(); });
    return null;
  }
  /** الملف نفسه مفتوحًا: لتحويله إلى محادثة أخرى. */
  const file = async (mediaId, secret, type) => new Blob([await openFile(await net.download(mediaId), secret)], { type: type || 'application/octet-stream' });

  // ───────────── الرقم السري والأجهزة ─────────────

  async function merge(more) {
    const mine = epoch;
    const next = [...ring];
    for (const r of more) if (!next.some((x) => same(x.identity.public, r.identity.public))) next.push(r);
    next.sort((a, b) => a.version - b.version);
    if (!await keepRing(next, mine)) throw Object.assign(new Error('unavailable'), { code: 'unavailable' });
    forgetMissing();
    await wake();
    emit();
  }
  async function lock(kind, code) {
    const sealed = await lockRing(ring, { kind, code, userId: me });
    await net.vault.save(kind, sealed);
  }
  /** خطأ الخادم كلمة واحدة: bad_code ومعه ما بقي، locked ومتى يُفتح، not_found، offline. */
  const reasonOf = (error) => {
    const body = error?.payload ?? {};
    const code = body.error ?? error?.code ?? ({ 403: 'bad_code', 404: 'not_found', 410: 'lost', 429: 'locked' }[error?.status] ?? 'offline');
    return Object.assign(new Error(code), { code, left: body.left ?? null, until: body.until ?? null });
  };
  async function unlock(kind, code) {
    try {
      const told = (await net.vault.status())?.[kind];
      if (!told) throw Object.assign(new Error('not_found'), { code: 'not_found' });
      if (told.lockedUntil) throw Object.assign(new Error('locked'), { payload: { error: 'locked', until: told.lockedUntil } });
      const { key, proof } = await codeKeys({ kind, code, salt: told.salt, rounds: told.rounds, userId: me });
      const { vault } = await net.vault.open(kind, proof);
      await merge(await unlockRing(vault, { kind, key, userId: me }));
      if (kind === 'pin') { hasPin = true; emit(); }
    } catch (error) { throw reasonOf(error); }
  }

  const off = sync.onChange((tables) => {
    if (tables.includes('conversation_keys') || tables.includes('message_identities')) forgetMissing();
    if (!me || tables.includes('sync') || tables.includes('accounts') || tables.some((t) => TABLES.includes(t))) void wake();
  });
  void wake();

  return {
    get status() { return status; },
    get me() { return me; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /** انتهى ما بدأ: للاختبار ولمن ينتظر الفتح. */
    settled: wake,
    keyOf, content, file, fileUrl, send,
    hears: (who) => Boolean(keyOf(who)),
    changedAt: (who) => pins[who]?.changedAt ?? null,
    pending: (conv) => [...outbox.values()].filter((e) => e.conv === conv),
    previewOf: (id) => files.get(`out:${id}`)?.url ?? null,
    async resend(id) { const e = outbox.get(id); if (!e) return; await keepEntry({ ...e, failed: null, opId: null, tries: 0, at: now() }); emit(); void wake(); },
    async discard(id) { await dropEntry(id); emit(); },
    reaction(x) { return opened.get(`re:${x.message_id}/${x.user_id}`)?.content?.emoji ?? null; },
    /** متى قرأها صاحب هذا الصف، أو null. */
    seenAt(x) { return Number(opened.get(`re:${x.message_id}/${x.user_id}`)?.content?.seen) || null; },
    react: (conv, messageId, emoji) => annotate(conv, messageId, { emoji: emoji || null }),
    /** «شافها» بوقتها: تُقفل في صف التفاعل نفسه بلا رمز. الخادم لا يعرف متى قرأت، والإصدار الأقدم يتجاهلها. */
    seen: (conv, messageId, at = now()) => annotate(conv, messageId, { seen: at }),
    // الرقم السري
    get pinned() { return hasPin; },
    async askPin() { if (hasPin === null && me) { const mine = epoch; const told = await net.vault.status().catch(() => null); if (mine === epoch && told) { hasPin = Boolean(told.pin); emit(); } } return hasPin; },
    /** التذكير مستحق الآن: بلا رقم، وأرسلت ما يستحق أن يبقى. */
    get pinDue() { return status === 'ready' && hasPin === false && (prefs.sent ?? 0) >= (prefs.pinLater ? prefs.pinLater + PIN_AGAIN : PIN_AFTER); },
    get sentCount() { return prefs.sent ?? 0; },
    pinLater() { savePrefs({ pinLater: prefs.sent ?? 0 }); emit(); },
    async setPin(pin) {
      if (weakPin(pin) || cleanPin(pin).length < PIN_MIN) throw Object.assign(new Error('weak'), { code: 'weak' });
      try { await lock('pin', pin); } catch (error) { throw reasonOf(error); }
      hasPin = true; emit();
    },
    async removePin() { await net.vault.remove('pin'); hasPin = false; emit(); },
    unlockWithPin: (pin) => unlock('pin', pin),
    unlockWithPair: (code) => unlock('pair', code),
    /** رمز يُكتب على الجهاز الجديد: عشر دقائق ومرة واحدة. */
    async pairCode() { const code = newPairCode(); try { await lock('pair', code); } catch (error) { throw reasonOf(error); } return code; },
    /** بلا رقم وبلا جهاز آخر: مفتاح جديد. ما قبله لا يُفتح على هذا الجهاز، وأصدقاؤك يُقال لهم إن مفتاحك تغيّر. */
    async startOver() {
      const mine = epoch, latest = identitiesOf(me).at(-1), version = (latest?.version ?? 0) + 1;
      const made = await createIdentity(), held = latest && ring.find((r) => same(r.identity.public, latest.public));
      const proof = held ? await signRotation(held.identity, made, me) : null;
      guard(mine);
      if (!await keepRing([...ring, { version, identity: made }], mine)) throw Object.assign(new Error('unavailable'), { code: 'unavailable' });
      await net.vault.remove('pin').catch(() => {});
      sync.enqueue('message.identity', { version, public: made.public, ...(proof ? { proof } : {}) });
      hasPin = false;
      await sync.push({ force: true });
      await wake();
      emit();
    },
    stop() { stopped = true; off?.(); clearTimeout(retry); listeners.clear(); epoch += 1; for (const f of files.values()) if (f.url) URL.revokeObjectURL?.(f.url); files.clear(); },
  };
}
