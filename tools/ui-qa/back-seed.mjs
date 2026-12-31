// بيانات خريطة الرجوع: مكتبات الأقسام الثلاثة وآخر المشاهدات، وصديقة لها نشاط ومحادثة وترشيح، وعلى الخادم الحقيقي بنداءاته نفسها.
import { anilistFixture } from './rig.mjs';
import { hashDeviceSecret } from '../../services/sync-worker/src/secure-index.ts';

const HERS = { deviceId: 'sara-phone-0001', deviceCredential: 'sara-credential-at-least-32-chars-001' };
let n = 0;
const op = (kind, payload) => ({ opId: `seed-${++n}`, kind, payload });

export async function seed(h) {
  // أعمال لها علاقات (عمل يفتح عملًا): الحزام العام بلا علاقات كي لا تتغيّر لقطاته
  await h.page.route((u) => String(u).includes('graphql.anilist.co'), async (route) => {
    const out = anilistFixture(route.request().postData(), h.origin), media = out?.data?.Media;
    if (media) {
      const next = (id, relationType) => ({ relationType, node: { ...media, id, idMal: id, title: { romaji: `Fixture Anime ${id}`, english: `Fixture Anime ${id}`, native: '' }, relations: { edges: [] } } });
      media.relations = { edges: [next(media.id + 100, 'SEQUEL'), next(media.id + 200, 'SIDE_STORY')] };
    }
    // «مشابهة» المانجا: توصيات عمل رقمه n هي n+1 وn+2، فتُفتح سلسلة أعمال بعضها من بعض
    const body = route.request().postDataJSON() ?? {};
    if (media && /recommendations\(perPage/.test(body.query ?? '')) {
      const n = Number(/(\d+)\s*$/.exec(String(body.variables?.q ?? ''))?.[1] ?? 10) % 30;
      media.recommendations = { nodes: [n + 1, n + 2].map((i) => ({ mediaRecommendation: { ...media, id: 7000 + i, type: 'MANGA', format: 'MANGA', title: { romaji: `Fixture Work ${i}`, english: `Fixture Work ${i}`, native: '' }, relations: undefined, recommendations: undefined } })) };
    }
    return route.fulfill({ json: out });
  });
  const now = Date.now(), cover = `${h.origin}/__art/cover.svg`;
  const works = [
    ...Array.from({ length: 9 }, (_, i) => ({ seriesRef: `ext:fixture work ${i + 1}`, seriesTitle: `Fixture Work ${i + 1}`, coverUrl: `${h.origin}/__art/cover-${i + 1}.svg`, chapterLabel: `الفصل ${i + 2}`, chapterNumber: i + 2 })),
    ...Array.from({ length: 9 }, (_, i) => ({ seriesRef: `anime:${1000 + i}`, seriesTitle: `Fixture Anime ${1000 + i}`, coverUrl: cover, chapterLabel: `الحلقة ${i + 2}`, chapterNumber: i + 2 })),
    ...Array.from({ length: 9 }, (_, i) => ({ seriesRef: `cinema:tt${9000100 + i}`, seriesTitle: `Fixture Series tt${9000100 + i}`, coverUrl: cover, chapterLabel: `الموسم 1 · الحلقة ${i + 2}`, chapterNumber: i + 2 })),
  ];
  const push = async (auth, ops) => { for (let i = 0; i < ops.length; i += 40) { const r = await h.call('POST', '/v1/ops', { ops: ops.slice(i, i + 40) }, auth); if (r.status !== 200) throw new Error(`بذر: ${r.status} ${JSON.stringify(r.json)}`); } };
  const life = (skip) => works.flatMap((w, i) => (i % 9 < skip ? [] : [op('library.add', { ...w, at: now - i * 3600_000 }), op('view.add', { ...w, at: now - i * 1800_000 }), ...(i % 3 === 0 ? [op('favorite.set', { ...w, member: true })] : []), ...(i % 4 === 1 ? [op('readLater.set', { ...w, member: true })] : [])]));
  await push(h.first, life(0));
  h.db.prepare('INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at) VALUES (?, ?, ?, 1, 1, NULL)').run(HERS.deviceId, h.memberId, await hashDeviceSecret(HERS.deviceCredential, h.env.VANTARA_DEVICE_PEPPER));
  const s = await h.call('POST', '/v1/session', { ...HERS, userId: h.memberId, username: 'sara' });
  if (!s.json?.token) throw new Error(`دخول سارة: ${s.status} ${JSON.stringify(s.json)}`);
  const hers = { authorization: `Bearer ${s.json.token}` };
  await push(hers, [
    ...life(4),
    ...Array.from({ length: 18 }, (_, i) => op('majlis.send', { kind: 'text', body: `رسالة من سارة رقم ${i + 1}` })),
    op('recommendation.send', { ...works[4], toId: h.ownerId, message: 'جرّب هذا' }),
    op('recommendation.send', { ...works[13], toId: h.ownerId, message: 'أنمي يستاهل' }),
    op('recommendation.send', { ...works[22], toId: h.ownerId, message: 'مسلسل قصير' }),
  ]);
  return { works, hers };
}
