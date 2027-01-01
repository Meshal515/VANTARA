import { describe, expect, it } from 'vitest';
import { agoWords, shortTitle } from './bits.js';
import { createLocalStore } from './local-store.js';
import { SERVER_ROOM, createSyncStore, summary } from './store.js';
import { grouped, readMarks, systemText } from './thread.js';

const T = 1_700_000_000_000;
const seed = () => ({
  me: 'me',
  now: () => T + 1_000_000,
  conversations: [
    { id: 'server', kind: 'server', name: 'المجلس', createdAt: 0, members: [{ userId: 'me', role: 'member', joinedAt: T }, { userId: 'a', role: 'owner', joinedAt: 0 }, { userId: 'b', joinedAt: 0 }] },
    { id: 'dm', kind: 'direct', createdAt: 0, members: [{ userId: 'me', joinedAt: 0 }, { userId: 'a', joinedAt: 0 }] },
    { id: 'dm-ab', kind: 'direct', createdAt: 0, members: [{ userId: 'a', joinedAt: 0 }, { userId: 'b', joinedAt: 0 }] },
    { id: 'g', kind: 'group', name: 'فيلم الجمعة', createdAt: 0, members: [{ userId: 'a', role: 'owner', joinedAt: 0 }] },
  ],
  messages: [
    { id: 'm1', conv: 'server', from: 'a', at: T - 10, type: 'text', body: 'قبل انضمامك' },
    { id: 'm2', conv: 'server', from: 'a', at: T + 10, type: 'text', body: 'بعد انضمامك' },
    { id: 'm3', conv: 'dm', from: 'a', at: T + 20, type: 'work', work: { ref: 'anime:1', title: 'Frieren' }, body: '', replyTo: 'x', reactions: [{ userId: 'me', emoji: '🔥' }] },
    { id: 'm4', conv: 'dm-ab', from: 'a', at: T + 30, type: 'text', body: 'بين اثنين غيرك' },
    { id: 'm5', conv: 'g', from: 'a', at: T + 40, type: 'text', body: 'قبل دخولك المجموعة' },
  ],
});

describe('طبقة المحادثات: ما يراه العضو', () => {
  it('لا يصله ما قبل انضمامه، ويعرف من أين تبدأ محادثته', () => {
    const s = createLocalStore(seed());
    expect(s.messages('server').map((m) => m.id)).toEqual(['m2']);
    const c = s.conversations().find((x) => x.id === 'server');
    expect(c.startsAt).toBe(T);
    expect(c.unread).toBe(1);
  });
  it('لا يرى محادثة خاصة ليس طرفًا فيها، ولا مجموعة لم يدخلها إلا في قائمة ما يستطيع دخوله', () => {
    const s = createLocalStore(seed());
    expect(s.conversations().map((c) => c.id).sort()).toEqual(['dm', 'server']);
    expect(s.messages('dm-ab')).toEqual([]);
    expect(s.joinable().map((g) => g.id)).toEqual(['g']);
  });
  it('يدخل المجموعة بنفسه، ولا يظهر له ما قيل قبل دخوله', () => {
    const s = createLocalStore(seed());
    s.join('g');
    expect(s.joinable()).toEqual([]);
    expect(s.messages('g').map((m) => m.type)).toEqual(['system']);
  });
  it('المحادثة الخاصة واحدة مع كل صديق', () => {
    const s = createLocalStore(seed());
    expect(s.direct('a')).toBe('dm');
    expect(s.direct('b')).toBe(s.direct('b'));
  });
  it('التحويل نسخة بلا رد ولا تفاعلات ولا اسم صاحبها، ويصل كل وجهة', () => {
    const s = createLocalStore(seed());
    s.forward(s.messages('dm')[0], ['server'], 'شوفوه');
    const [card, note] = s.messages('server').slice(-2);
    expect(card).toMatchObject({ from: 'me', type: 'work', forwarded: true, reactions: [] });
    expect(card.work.title).toBe('Frieren');
    expect(card.replyTo).toBeUndefined();
    expect(JSON.stringify(card)).not.toContain('"a"');
    expect(note.body).toBe('شوفوه');
  });
  it('ترشيح لأكثر من شخص رسالة مستقلة في خاص كل واحد، ولمجموعة رسالة واحدة', () => {
    const s = createLocalStore(seed());
    const work = { ref: 'anime:1', title: 'Frieren' };
    const ids = s.recommend({ userIds: ['a', 'b'] }, { work, body: 'لك' });
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) { expect(s.messages(id).at(-1)).toMatchObject({ type: 'work', body: 'لك' }); expect(s.conversations().find((c) => c.id === id).kind).toBe('direct'); }
    s.recommend({ conv: 'server' }, { work });
    expect(s.messages('server').at(-1)).toMatchObject({ type: 'work', from: 'me' });
  });
  it('الغرفة رسالة حية في محادثتها، بحقول الدعوة التي تقرؤها بطاقتها', () => {
    const s = createLocalStore(seed());
    s.postRoom(['dm'], { code: 'AB2CD3', mode: 'sync', media: { seriesRef: 'anime:1', title: 'Frieren', kind: 'anime' } });
    expect(s.rooms().at(-1)).toMatchObject({ conv: 'dm', type: 'together', invite: { code: 'AB2CD3', host_id: 'me', mode: 'sync' } });
  });
  it('القراءة تصفّر غير المقروء ولا ترجع للخلف', () => {
    const s = createLocalStore(seed());
    s.markRead('server', T + 50);
    s.markRead('server', T);
    expect(s.conversations().find((c) => c.id === 'server').unread).toBe(0);
  });
});

describe('الخادم الحالي: المجلس مجموعة الخادم، ولا زر لما لا يدعمه', () => {
  const tables = {
    accounts: [{ user_id: 'me' }, { user_id: 'a', badge: 'owner' }],
    majlis_messages: [{ id: '1', sender_id: 'a', kind: 'text', body: 'هلا', created_at: 5 }],
    recommendations: [{ id: 'r', from_id: 'me', to_id: 'a', series_ref: 'ext:x', series_title: 'X', chapter_label: 'الفصل 9', chapter_number: 9, created_at: 6 }],
  };
  const ops = [];
  const sync = { user: { userId: 'me' }, rows: (t, p) => (tables[t] ?? []).filter(p ?? (() => true)), enqueue: (kind, payload) => ops.push([kind, payload]) };
  const s = createSyncStore(sync);
  it('محادثة واحدة فيها رسائل المجلس وترشيحاته بمكانها ومن أُرسلت إليه', () => {
    const [c] = s.conversations();
    expect(c).toMatchObject({ id: SERVER_ROOM, kind: 'server', unread: 1 });
    expect(s.messages(SERVER_ROOM).map((m) => m.type)).toEqual(['text', 'work']);
    expect(s.messages(SERVER_ROOM)[1]).toMatchObject({ to: 'a', work: { at: { label: 'الفصل 9', number: 9 } } });
  });
  it('لا يَعِد بخاص ولا مجموعات ولا تحويل ولا صور', () => {
    const { privateRec, ...can } = s.can;
    expect(Object.values(can).some(Boolean)).toBe(false);
    expect(privateRec).toBe(true); // ترشيح لشخص يصله وحده اليوم أيضًا
    expect(s.canReact({ type: 'text' })).toBe(false);
  });
  it('الإرسال والرد بعمليات الخادم نفسها', () => {
    s.send(SERVER_ROOM, { type: 'text', body: 'أهلًا', replyTo: 'msg:1' });
    expect(ops.at(-1)).toEqual(['majlis.send', { kind: 'text', body: 'أهلًا', replyTo: 'msg:1' }]);
  });
});

describe('غرف انتهت', () => {
  const at = (id, type = 'together') => ({ m: { id, type }, first: true, last: true });
  const over = (m) => m.id !== 'live';
  it('المتتالية سطر واحد ولو بين أيام، والوحيدة كما هي، والحية لا تُطوى', async () => {
    const { foldRooms } = await import('./thread.js');
    const out = foldRooms([at('t1', 'text'), at('a'), at('b'), at('c'), at('t2', 'text'), at('d'), at('live'), at('e'), at('f')], over);
    expect(out.map((u) => (u.rooms ? u.rooms.map((r) => r.m.id).join('') : u.m.id))).toEqual(['t1', 'abc', 't2', 'd', 'live', 'ef']);
    // مفتاح السطر ثابت حين تُضاف غرفة إلى آخره: من فتحه يبقى مفتوحًا
    expect(out[1].key).toBe(foldRooms([at('a'), at('b')], over)[0].key);
  });
  it('العدد ومعدوده', async () => {
    const { countLabel } = await import('../plural.js');
    expect([2, 3, 12].map((n) => countLabel(n, 'room'))).toEqual(['غرفتان', '3 غرف', '12 غرفة']);
  });
});

describe('المحادثة', () => {
  it('كلام المرسل المتتالي مجموعة واحدة، والحدث يقطعها', () => {
    const m = (id, from, at, type = 'text') => ({ id, from, at, type });
    const g = grouped([m(1, 'a', T), m(2, 'a', T + 60_000), m(3, 'a', T + 61_000, 'system'), m(4, 'a', T + 62_000)]);
    expect(g.map((x) => [x.first, x.last])).toEqual([[true, false], [false, true], [true, true], [true, true]]);
  });
  it('وجه القارئ مرة واحدة عند آخر ما قرأه، ومن كتب بعدها لا وجه له', () => {
    const list = [{ id: 1, from: 'me', at: 1, type: 'text' }, { id: 2, from: 'me', at: 2, type: 'text' }, { id: 3, from: 'b', at: 3, type: 'text' }];
    const marks = readMarks(list, (m) => (m.from === 'me' ? [{ id: 'a', seen: true }, { id: 'b', seen: true }] : []), 'me');
    expect([...marks]).toEqual([[2, ['a']]]);
  });
  it('النصوص: العنوان الطويل باسمه، والوقت كلام، والحدث لك بصيغتك', () => {
    expect(shortTitle("Frieren: Beyond Journey's End")).toBe('Frieren');
    expect(shortTitle('Dune: Part Two')).toBe('Dune: Part Two');
    expect(agoWords(T, T + 2 * 86_400_000)).toBe('أول أمس');
    expect(systemText({ from: 'me', event: 'join' }, 'me', String)).toBe('انضممت إلى المجموعة');
    expect(summary({ type: 'image', media: { gif: true } })).toMatchObject({ text: 'صورة متحركة' });
  });
});

it('جهاز لم تُفتح عليه الرسائل: سطر واحد بعددها، لا فقاعة مقفلة لكل رسالة', async () => {
  const { systemText } = await import('./thread.js');
  const say = (count) => systemText({ type: 'system', event: 'locked', count }, 'me', String);
  expect([say(1), say(7)]).toEqual(['رسالة واحدة لم تُفتح على هذا الجهاز', '7 رسائل لم تُفتح على هذا الجهاز']);
});
