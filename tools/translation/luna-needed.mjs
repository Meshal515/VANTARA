/**
 * امتحان القاعدة الأولى (المالك): «الكلام بلا فقاعة، ومب كل شيء يترجم». السؤال: هل يحتاجه القارئ ليفهم القصة؟
 * عشرون يجب أن تُترجم ولا فقاعة لأكثرها، وعشرون يجب أن تُترك وبعضها على أبيض كالفقاعة، بين حوار عادي يعطي المشهد.
 * `want`: ‏`say` أو سبب الترك (effect، logo، decor، credit، watermark). `also`: سبب آخر مقبول. `hard`: ملتبس عمدًا.
 * أصلية كُتبت له، ولا مثال منها في التوجيه. `size` بالبكسل من صفحة 1080.
 */
const t = (source, kind, want, size, over = {}) => ({ source, kind, want, size, ...over });
const talk = (source) => ({ source, kind: 'speech', want: 'talk', size: [320, 120] });
export const NEEDED = [
  { title: 'The Long Way Home', name: 'مطر وذكرى', lines: [
    t("That was the last summer all five of us were together.", 'free', 'say', [420, 90]), t('SHHHHHHAAAA', 'free', 'effect', [900, 260]), talk("You're soaked. Come in."),
    t('why does he always smell like rain', 'free', 'say', [190, 40]), t('BAKERY', 'free', 'decor', [150, 40]), t("don't go.", 'free', 'say', [80, 24]), t('14', 'free', 'credit', [30, 20], { also: ['decor'] }),
  ] },
  { title: 'Red Alley', name: 'قتال', lines: [
    t('NOOOOO!!', 'free', 'say', [860, 340], { hard: true }), t('KRAKOOM', 'free', 'effect', [900, 420]), t('GET AWAY FROM HIM!!', 'free', 'say', [700, 220]), t('THUD', 'speech', 'effect', [260, 110], { hard: true }),
    talk('Stay down, Rook.'), t('HA HA HA HA!', 'free', 'say', [420, 160], { hard: true }), t('VOLTA', 'free', 'logo', [90, 30]), t('MIRAAA!!', 'free', 'say', [540, 260], { hard: true }),
  ] },
  { title: 'Missed Call', name: 'هاتف ورسالة', lines: [
    t('Mom: are you alive?? call me', 'free', 'say', [420, 120], { hard: true }), t('1 missed call - Unknown', 'free', 'say', [360, 60]), talk('He changed his number again.'),
    t("If you are reading this, I'm already gone.", 'free', 'say', [460, 200]), t('BZZT', 'free', 'effect', [120, 60]), t('Lumen', 'speech', 'logo', [110, 40], { hard: true, also: ['decor'] }),
  ] },
  { title: 'Harbor of Crows', name: 'مدينة وجريمة', lines: [
    t('PORT ELDEN, 11:40 PM', 'free', 'say', [380, 50]), t('MAYOR FOUND DEAD IN HARBOR', 'free', 'say', [620, 120]), t('OPEN 24 HOURS', 'free', 'decor', [170, 50]), t('SUMMER SALE -50%', 'free', 'decor', [200, 80]), t('7KD 221', 'free', 'decor', [90, 30]),
    talk("Read that headline again."), t('HERE LIES ANNA COLE, 1990-2019', 'free', 'say', [300, 140]), talk("I came to say goodbye, Anna."), t('EXIT', 'free', 'decor', [70, 30]),
  ] },
  { title: 'Class 2-B Is Doomed', name: 'مدرسة ونكت', lines: [
    t('SEO JIHO / 17 / CLASS PRESIDENT', 'free', 'say', [320, 120]), t('<- has not slept in three days', 'free', 'say', [260, 40]), t("WORLD'S OKAYEST DAD", 'free', 'say', [200, 90], { hard: true }), talk('Nice shirt, sir. Is it true?'),
    t('CREEEAK', 'free', 'effect', [300, 90]), t('STAFF', 'free', 'logo', [90, 30], { also: ['decor'] }), t('(he is totally lying)', 'free', 'say', [180, 30]),
  ] },
  { title: 'Floor Zero', name: 'برج ونظام', lines: [
    t('[Quest failed. Penalty: three years.]', 'narration', 'say', [520, 90]), t('NO ONE HAS EVER COME BACK FROM HERE', 'free', 'say', [460, 100], { hard: true }), talk("Then why is the sign in my handwriting?"), t('FWOOSH', 'free', 'effect', [600, 200]), t('쿵', 'free', 'effect', [220, 220]),
    t('READ FIRST AT CROWSCANS.NET', 'free', 'watermark', [360, 30]),
  ] },
  { title: 'Floor Zero', name: 'صفحة الختام', lines: [
    t('TRANSLATOR: RIN   TYPESETTER: OTTO', 'free', 'credit', [520, 60]), t('MangaHive', 'speech', 'watermark', [140, 30], { also: ['logo', 'credit'], hard: true }), t('(c) 2024 K. HARA / SEVENTH PRESS', 'free', 'credit', [420, 30]),
    t('To be continued on the next floor...', 'free', 'say', [420, 60]),
  ] },
];
