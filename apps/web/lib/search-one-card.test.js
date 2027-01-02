/** البحث: العمل الواحد بطاقة واحدة مهما اختلف اسمه بين AniList ومصادرك. الأسماء من ردّ AniList الحقيقي (31 ديسمبر 2026). */
import { expect, it } from 'vitest';
import { fromAnilist, withSources } from './discover-feed.js';
import { normalizeTitle } from './catalog.js';

const official = (id, english, romaji, native, synonyms) => fromAnilist({ id, type: 'MANGA', format: 'MANGA', title: { english, romaji, native }, synonyms, coverImage: { large: 'c', extraLarge: 'C' }, countryOfOrigin: 'KR' }, { search: true });
const source = (title, synonyms = []) => { const id = `ext:${normalizeTitle(title)}`; return { kind: 'manga', ref: id, title, cover: 's', work: { id, title: { english: title }, synonyms } }; };

const BUTLER = official(116353, 'The Devil Butler', 'Mo Huang Da Guanjia', '魔皇大管家', ['Magic Emperor', 'Housekeeper is the Magic Emperor', 'Demon King Steward', "Devil's Butler", 'The Servant Is the Demon King?!', 'Demonic Emperor', 'The Demon King Butler']);
const ORV = official(119257, 'Omniscient Reader', 'Jeonjijeok Dokja Sijeom', '전지적 독자 시점', ["Omniscient Reader's Viewpoint", 'ORV', 'Lector omnisciente', '전독시', '全知读者']);
const SOLO = official(105398, 'Solo Leveling', 'Na Honjaman Level Up', '나 혼자만 레벨업', ['I Level Up Alone', 'Only I Level Up', '俺だけレベルアップな件']);
const RAGNAROK = official(179445, 'Solo Leveling: Ragnarok', 'Na Honjaman Level Up: Ragnarok', '나 혼자만 레벨업 : 라그나로크', ['俺だけレベルアップな件〜ラグナロク〜']);
const titles = (list) => list.map((x) => x.title);

it.each([
  ['اسم بديل بعيد في آخر قائمة أسمائه', BUTLER, source('Demonic Emperor')],
  ['اسم أطول', ORV, source("Omniscient Reader’s Viewpoint")],
  ['عنوان عربي ومعه الأصلي في أسماء المصدر', ORV, source('وجهة نظر القارئ العليم', ['전지적 독자 시점'])],
  ['المصدر يكتب الاسمين في نص واحد', BUTLER, source('امبراطور السحر Magic Emperor')],
])('%s: بطاقة واحدة رسمية تُفتح بفصول المصدر', (_n, off, src) => {
  const out = withSources([off], [src]);
  expect(titles(out)).toEqual([off.title]);
  // الغلاف من مصدرك والرسمي احتياطه (المالك، 2 يناير 2027: «خل الأغلفة تجي من مصادرك، هذا أنظف»)؛ كان الرسمي هو المعروض
  expect(out[0]).toMatchObject({ ref: off.ref, cover: 's', official: 'C', work: { id: src.work.id } });
  // أسماؤه الرسمية ترافق عمل المصدر، فتُعرف بها بقية نسخه حين يُفتح
  expect(out[0].work.synonyms).toEqual(expect.arrayContaining([off.title, off.names.native]));
});

it('عمل آخر لا يُدمج: الجزء الثاني، والقصة الجانبية التي تذكر سلسلتها الأم، وعمل لا يعرفه AniList', () => {
  const side = source('Solo Leveling: Side Story', ['Solo Leveling']);
  expect(titles(withSources([SOLO], [source('Solo Leveling: Ragnarok'), side, source('عمل عربي نادر')]))).toEqual(['Solo Leveling', 'Solo Leveling: Ragnarok', side.title, 'عمل عربي نادر']);
  const both = withSources([SOLO, RAGNAROK], [source('Solo Leveling: Ragnarok'), source('Only I Level Up')]);
  expect(both.map((x) => x.work?.id)).toEqual(['ext:only i level up', source('Solo Leveling: Ragnarok').work.id]);
});

it('مصدران بعنوانين للعمل نفسه: بطاقة واحدة، وترتيب القائمة ومراجعها لا تتغير فلا تقفز بطاقة', () => {
  const list = [SOLO, BUTLER];
  const out = withSources(list, [source('Demonic Emperor'), source('Magic Emperor')]);
  expect(out.map((x) => x.ref)).toEqual(list.map((x) => x.ref));
});

it('بلا رد من AniList: نتائج المصادر وحدها، والعمل نفسه فيها مرة', () => {
  expect(titles(withSources(null, [source('Magic Emperor', ['Demonic Emperor']), source('Demonic Emperor')]))).toEqual(['Magic Emperor']);
});
