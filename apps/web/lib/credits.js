/**
 * «الحقوق والتراخيص» (المالك، 31 ديسمبر 2026): كل ما ليس لنا، باسم صاحبه، وفيم نستعمله، ورابطه. لا يُذكر إلا ما يستعمله الكود فعلًا،
 * وكل مكوّن في NOTICE.md له مكان هنا (credits.test.js يقارن الاثنين ويفشل إن نقص أحدهما).
 *
 * الخدمة: `{ id, name, use, url, mark? }`، والمكتبة: `{ name, license, url, use? }`.
 */
const L = Object.freeze({ apache: 'Apache-2.0', mit: 'MIT', gpl: 'GPL-3.0', mpl: 'MPL-2.0', bsd: 'BSD-3-Clause', ofl: 'OFL-1.1' });

export const SOURCE_URL = 'https://github.com/vu1a/VANTARA';
/** أهم ما في الصفحة (المالك، 31 ديسمبر 2026: «أهم شيء وضّح أننا لا نرتبط بها ولا نحظى بتأييدها»): أول جملة وحدها، وتُعاد فوق الخدمات. */
export const INDEPENDENT = 'لا ترتبط فانتارا بأي خدمة أو مشروع مذكور هنا، ولا تحظى بتأييده.';
export const INTRO = 'كل ما ليس من فانتارا مذكور باسم صاحبه ورخصته. والأعمال وأغلفتها حقوق أصحابها، وتُعرض للتعريف بها.';
export const SERVICES_NOTE = 'تستعملها فانتارا، ولا ترتبط بها ولا تحظى بتأييدها.';

export const SERVICES = Object.freeze([
  { id: 'anilist', name: 'AniList', use: 'بيانات الأنمي والمانجا وأغلفتها، ومزامنة قائمتك إن ربطتها.', url: 'https://anilist.co' },
  { id: 'myanimelist', name: 'MyAnimeList', use: 'التقييم وحال العمل، عبر Jikan، ومزامنة قائمتك إن ربطتها.', url: 'https://myanimelist.net' },
  { id: 'trakt', name: 'Trakt', use: 'مزامنة سجل مشاهدتك إن ربطته.', url: 'https://trakt.tv' },
  { id: 'mangadex', name: 'MangaDex', use: 'أسماء المانجا البديلة، وأغلفة مجلداتها، ومصدر للقراءة.', url: 'https://mangadex.org' },
  { id: 'kitsu', name: 'Kitsu', use: 'أغلفة ومشاهد لبعض الأعمال.', url: 'https://kitsu.app' },
  { id: 'anizip', name: 'AniZip', use: 'مطابقة حلقات الأنمي بأرقامها وأسمائها وصورها.', url: 'https://ani.zip' },
  { id: 'aniskip', name: 'AniSkip', use: 'أوقات المقدمة والنهاية لزر التخطي، يكتبها المشاهدون.', url: 'https://aniskip.com' },
  { id: 'stremio', name: 'Stremio', use: 'بيانات الأفلام والمسلسلات وشعاراتها، من Cinemeta وMetaHub.', url: 'https://www.stremio.com' },
  { id: 'imdb', name: 'IMDb', use: 'تقييم الأفلام والمسلسلات كما يصل من Cinemeta.', url: 'https://www.imdb.com' },
  { id: 'tmdb', name: 'The Movie Database', use: 'صور بعض الحلقات والمشاهد. TMDB لا تعتمد فانتارا ولا تصادق عليها.', url: 'https://www.themoviedb.org' },
  { id: 'tvdb', name: 'TheTVDB', use: 'مشاهد الأنمي العريضة.', url: 'https://thetvdb.com' },
  { id: 'wikidata', name: 'Wikidata', use: 'صور الممثلين.', url: 'https://www.wikidata.org' },
  { id: 'opensubtitles', name: 'OpenSubtitles', use: 'ترجمات الأفلام والمسلسلات عبر إضافتها.', url: 'https://www.opensubtitles.com' },
  { id: 'openai', name: 'OpenAI', use: 'ترجمة الفصول، بمفتاحك أو مفتاح مالك خادمك.', url: 'https://openai.com' },
  { id: 'deepseek', name: 'DeepSeek', use: 'تعريب قصص الأفلام والمسلسلات، بمفتاح مالك خادمك.', url: 'https://www.deepseek.com' },
  { id: 'cloudflare', name: 'Cloudflare', use: 'خادمك الشخصي يعمل على حسابك فيها.', url: 'https://www.cloudflare.com' },
]);

export const LIBRARIES = Object.freeze([
  { title: 'محركات الإضافات', items: [
    { name: 'Mihon', license: L.apache, url: 'https://github.com/mihonapp/mihon' },
    { name: 'Tachiyomi', license: L.apache, url: 'https://github.com/tachiyomiorg' },
    { name: 'Aniyomi', license: L.apache, url: 'https://github.com/aniyomiorg/aniyomi' },
    { name: 'Keiyoushi', license: L.apache, url: 'https://github.com/keiyoushi/extensions-source' },
    { name: 'CloudStream', license: L.gpl, url: 'https://github.com/recloudstream/cloudstream' },
    { name: 'NiceHttp', license: L.gpl, url: 'https://github.com/Blatzar/NiceHttp' },
    { name: 'NewPipeExtractor', license: L.gpl, url: 'https://github.com/TeamNewPipe/NewPipeExtractor' },
    { name: 'Rhino', license: L.mpl, url: 'https://github.com/mozilla/rhino' },
    { name: 'Suwayomi-Server', license: L.mpl, url: 'https://github.com/Suwayomi/Suwayomi-Server', use: 'على ويندوز' },
    { name: 'Azul Zulu JRE', license: 'GPL-2.0-CE', url: 'https://www.azul.com', use: 'على ويندوز' },
    { name: 'dex2jar', license: L.apache, url: 'https://github.com/ThexXTURBOXx/dex2jar', use: 'على ويندوز' },
    { name: 'ASM', license: L.bsd, url: 'https://asm.ow2.io', use: 'على ويندوز' },
    { name: 'apk-parser', license: 'BSD-2-Clause', url: 'https://github.com/hsiafan/apk-parser', use: 'على ويندوز' },
  ] },
  { title: 'التشغيل والتحميل', items: [
    { name: 'AndroidX Media3', license: L.apache, url: 'https://github.com/androidx/media' },
    { name: 'hls.js', license: L.apache, url: 'https://github.com/video-dev/hls.js' },
    { name: 'libtorrent', license: L.bsd, url: 'https://www.libtorrent.org' },
    { name: 'jlibtorrent', license: L.mit, url: 'https://github.com/frostwire/frostwire-jlibtorrent' },
    { name: 'OpenSSL', license: L.apache, url: 'https://www.openssl.org' },
    { name: 'gifenc', license: L.mit, url: 'https://github.com/mattdesl/gifenc' },
  ] },
  { title: 'ترجمة الصفحات', items: [
    { name: 'ONNX Runtime', license: L.mit, url: 'https://onnxruntime.ai' },
    { name: 'PaddleOCR', license: L.apache, url: 'https://github.com/PaddlePaddle/PaddleOCR' },
    { name: 'comic-text-detector', license: L.gpl, url: 'https://github.com/dmMaze/comic-text-detector' },
    { name: 'comic-text-and-bubble-detector', license: L.apache, url: 'https://huggingface.co/ogkalu/comic-text-and-bubble-detector' },
    { name: 'LaMa', license: L.apache, url: 'https://github.com/advimman/lama' },
  ] },
  { title: 'أساس التطبيق', items: [
    { name: 'AndroidX', license: L.apache, url: 'https://developer.android.com/jetpack/androidx' },
    { name: 'Capacitor', license: L.mit, url: 'https://capacitorjs.com' },
    { name: 'Electron', license: L.mit, url: 'https://www.electronjs.org', use: 'على ويندوز' },
    { name: 'Kotlin وkotlinx', license: L.apache, url: 'https://kotlinlang.org' },
    { name: 'OkHttp وOkio', license: L.apache, url: 'https://square.github.io/okhttp' },
    { name: 'Ktor', license: L.apache, url: 'https://ktor.io' },
    { name: 'cryptography-kotlin', license: L.apache, url: 'https://github.com/whyoleg/cryptography-kotlin' },
    { name: 'jsoup', license: L.mit, url: 'https://jsoup.org' },
    { name: 'smali-dexlib2', license: L.bsd, url: 'https://github.com/google/smali' },
    { name: 'ksoup', license: L.mit, url: 'https://github.com/fleeksoft/ksoup' },
    { name: 'Jackson', license: L.apache, url: 'https://github.com/FasterXML/jackson' },
    { name: 'RxJava', license: L.apache, url: 'https://github.com/ReactiveX/RxJava' },
    { name: 'Injekt', license: L.mit, url: 'https://github.com/mihonapp/injekt' },
    { name: 'QuickJS', license: L.mit, url: 'https://bellard.org/quickjs' },
    { name: 'Simple Icons', license: 'CC0-1.0', url: 'https://simpleicons.org' },
  ] },
]);

export const FONTS = Object.freeze(['Inter', 'Noto Sans Arabic', 'Zain', 'Marhey', 'Mirza', 'Estedad', 'Fustat', 'Lalezar', 'Changa', 'Firjar', 'Baloo Bhaijaan 2', 'IBM Plex Sans Arabic', 'Reem Kufi', 'Amiri', 'Rakkas', 'Lemonada', 'Aref Ruqaa', 'Gulzar', 'Alexandria', 'Rubik', 'Kufam', 'El Messiri', 'Markazi Text', 'Scheherazade New', 'Alyamama', 'Beiruti', 'Harmattan']);
export const FONT_LICENSE = Object.freeze({ name: L.ofl, url: 'https://openfontlicense.org' });

/** شرط رخصة رسوم المعاينة: الرسام والرخصة وأن الرسم عُدّل، داخل التطبيق. */
export const ARTISTS = Object.freeze([
  { name: 'David Revoy', license: 'CC BY 4.0', url: 'https://www.peppercarrot.com' },
  { name: 'Morevna Project', license: 'CC BY 4.0', url: 'https://morevnaproject.org' },
  { name: 'Blender Foundation', license: 'CC BY 3.0 / 4.0', url: 'https://studio.blender.org' },
]);
export const ART_NOTE = 'رسوم معاينات «المظهر» وبطاقة «إنجليزي فقط» مقصوصة ومعالجة من أعمال:';
