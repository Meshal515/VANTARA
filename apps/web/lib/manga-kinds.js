/**
 * تصنيفنا للمانجا فوق تصنيفات الدليل العامة (المالك، 31 ديسمبر 2026: «تصنيفات خاصة فينا، موريم إلى آخره»). كل نوع وسم دقيق في AniList
 * جُرّبت نتائجه: «موريم» يعطي Nano Machine وReturn of the Blossoming Blade، لا كل ما فيه قتال. `face` رقم العمل الذي يمثّله.
 *
 * `tags` تجتمع كلها في العمل وبقوة 60% على الأقل (minimumTagRank): وسم ذكره قارئ واحد لا يُدخل عملًا في نوع ليس له.
 */
const k = (id, title, face, tags, country) => ({ id, title, face, filters: { tags, ...(country && { country }) } });
const KINDS = [
  k('murim', 'موريم', 120980, ['Martial Arts', 'Wuxia'], 'KR'), k('regression', 'عودة بالزمن', 128067, ['Time Manipulation'], 'KR'), k('gates', 'أبراج وبوابات', 105398, ['Dungeon']),
  k('system', 'داخل اللعبة', 153825, ['Video Games', 'Virtual World']), k('reborn', 'إعادة ولادة', 86399, ['Reincarnation']), k('cultivation', 'زراعة الطاقة', 116353, ['Cultivation'], 'CN'),
  k('necro', 'استحضار الموتى', 123582, ['Necromancy']), k('antihero', 'بطل مضاد', 119521, ['Anti-Hero'], 'KR'), k('games', 'ألعاب موت', 107098, ['Death Game']),
  k('streets', 'عصابات مدارس', 102988, ['Delinquents']), k('assassins', 'قتلة مأجورون', 125828, ['Assassins']), k('yakuza', 'ياكوزا', 169355, ['Yakuza']),
  k('samurai', 'ساموراي', 30656, ['Samurai']), k('detective', 'تحقيق', 30021, ['Detective']), k('cosmic', 'رعب كوني', 31133, ['Cosmic Horror']), k('zombies', 'زومبي', 104660, ['Zombie']),
  k('ruins', 'ما بعد الكارثة', 98416, ['Post-Apocalyptic']), k('kaiju', 'وحوش عملاقة', 120760, ['Kaiju']), k('heroes', 'أبطال خارقون', 85486, ['Superhero']), k('academy', 'مدارس سحر', 98263, ['School', 'Magic']),
  k('royals', 'قصور وملوك', 99022, ['Royal Affairs']), k('villainess', 'الشريرة', 114542, ['Villainess']), k('boxing', 'ملاكمة', 119174, ['Boxing']), k('football', 'كرة قدم', 106130, ['Football']),
  k('basketball', 'كرة سلة', 30051, ['Basketball']), k('cyber', 'سايبربانك', 31409, ['Cyberpunk']), k('space', 'فضاء', 30481, ['Space']), k('medicine', 'طب', 30001, ['Medicine']),
  k('food', 'طبخ', 86082, ['Food']), k('calm', 'هادئة', 118586, ['Iyashikei']),
];
const y = (id, title, face, yearFrom, yearTo) => ({ id, title, face, filters: { ...(yearFrom && { yearFrom }), ...(yearTo && { yearTo }) } });
/** بسنة أول فصل، من الدليل نفسه. */
const YEARS = [y('y2020', '2020 وما بعد', 132029, 2020), y('y2010', '2010 – 2019', 101517, 2010, 2019), y('y2000', '2000 – 2009', 30012, 2000, 2009), y('y1990', 'التسعينات', 30013, 1990, 1999), y('classic', 'كلاسيك قبل 1990', 30664, null, 1989)];
/** فئة المجلة التي نشرتها. */
const AUDIENCE = [k('shounen', 'شونين', 105778, ['Shounen']), k('seinen', 'سينين', 30642, ['Seinen']), k('shoujo', 'شوجو', 34571, ['Shoujo']), k('josei', 'جوسي', 86717, ['Josei'])];
export const MANGA_GROUPS = Object.freeze([['kinds', 'أنواع أدق', KINDS], ['years', 'بالسنوات', YEARS], ['audience', 'الفئة', AUDIENCE]]);
/** أوصافها كما تُكتب القوائم الجاهزة (catalogSpecs في discover-feed.js). */
export const mangaKindSpecs = () => MANGA_GROUPS.flatMap(([group, , list]) => list.map((x) => ({ key: `manga.${x.id}`, group, title: x.title, note: null, world: 'manga', face: x.face, filters: x.filters })));
export const KIND_FACES = Object.freeze(MANGA_GROUPS.flatMap(([, , list]) => list.map((x) => x.face)));
