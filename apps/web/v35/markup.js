/**
 * هيكل الواجهة — الصفحات والدرج والأوراق.
 *
 * بدأ من نموذج v35 وبقيت هويته: البانر الدائري، الاختصارات الأربعة، شرائط
 * الأعمال، المكتبة، الاستكشاف، الدرج. وتغيّر ما كان يعيق:
 *
 *   - الاتجاه عربي فعلًا: القائمة والرجوع في البداية (يمينًا)، والأفعال في
 *     النهاية. كان النموذج يقلب الترويسة إلى LTR فيضع الرجوع يسارًا.
 *   - صفحة العمل تمرير واحد بترتيب ملف القارئ الذكي، لا تبويبات تخبّئ الفصول.
 *   - الأيقونات كلها من عائلة `icons.js`، والأزرار الأيقونية تحمل اسمها
 *     للقارئ الصوتي وتلميحًا على سطح المكتب.
 *
 * الأفعال مفوَّضة (`data-act` ومعه `data-arg`) إلى `shell.js`، فلا شيفرة داخل
 * السمات تكسرها أول سياسة CSP.
 */
import { glyph, iconButton } from './icons.js';
import { detailMarkup } from './manga-work.js';

const bell = (extra = '') =>
  `<button class="icon-btn has-dot" type="button" data-act="navTo" data-arg="notifications" aria-label="الإشعارات" title="الإشعارات"${extra}>` +
  `<span class="notify-dot"></span>${glyph('bell')}</button>`;

/** ترويسة صفحة رئيسية: القائمة في البداية، العنوان، الجرس في النهاية (وما قبله إن مُرّر). */
const mainTop = (title, extra = '') =>
  `<div class="page-top">` +
  `<div class="page-top-right">${iconButton('menu', 'القائمة', { act: 'openDrawer' })}</div>` +
  `<h1>${title}</h1>` +
  `<div class="page-top-left">${extra}${bell()}</div>` +
  `</div>`;

/** ترويسة مكتبتي المعتمدة (قرار المالك، 3 ديسمبر): «مكتبتي» كبيرة، وزر التحميلات واضح باسمه، بلا قائمة ولا جرس. */
const libraryTop = () =>
  `<div class="page-top lib-top">` +
  `<h1>مكتبتي</h1>` +
  `<button class="lib-dl dl-entry" type="button" data-act="openDownloads" aria-label="التحميلات">` +
  `<span class="dl-entry-ring" aria-hidden="true"></span>${glyph('downloads', { size: 20 })}<span>التحميلات</span></button>` +
  `</div>`;

/** ترويسة الأصدقاء بلغة مكتبتي. بلا جرس: «الإشعارات» قسم في الصفحة نفسها. */
const friendsTop = () =>
  `<div class="page-top lib-top ms-top"><h1>الأصدقاء</h1>` +
  `<button class="ms-new" type="button" hidden aria-label="محادثة جديدة" title="محادثة جديدة">${glyph('edit', { size: 23 })}</button></div>`;

/** ترويسة صفحة فرعية: رجوع في البداية. */
const subTop = (title, { id, back = 'goBack', end = '' } = {}) =>
  `<div class="page-top">` +
  `<div class="page-top-right">${iconButton('back', 'رجوع', { act: back })}</div>` +
  `<h1${id ? ` id="${id}"` : ''}>${title}</h1>` +
  `<div class="page-top-left">${end}</div>` +
  `</div>`;

/**
 * فهرس المانجا: أغلفة صغيرة متراكبة (ما ستجده خلف الباب)، ثم الرقم والاسم وسطر
 * يقول ما فيه، وسهم. يُضغط لأنه يُرى بابًا، لا لأنه داخل صندوق.
 */
const shortcut = (no, label, act, arg) =>
  `<button class="shortcut" type="button" data-act="${act}"${arg ? ` data-arg="${arg}"` : ''} data-index="${arg ?? act}">` +
  `<span class="shortcut-art" aria-hidden="true"></span>` +
  `<span class="shortcut-text">${no ? `<i class="shortcut-no">${no}</i>` : ''}<span class="shortcut-label">${label}</span><small class="shortcut-sub"></small></span>` +
  `${glyph('chevron', { size: 16 })}</button>`;

const navItem = (page, icon, label) =>
  `<button class="nav" type="button" data-page="${page}" data-act="navTo" data-arg="${page}" aria-label="${label}">` +
  `<span class="nav-pill">${glyph(icon, { solid: true })}<span class="nav-label">${label}</span></span></button>`;

/**
 * قسم في المبدّل: طبقة تملأ كبسولتها وتنزلق فوق أزرارها عند الفتح (الحركة في dock.js).
 */
const dockOption = (id, label) =>
  `<button class="dock-opt" id="secOpt-${id}" type="button" role="radio" aria-checked="false" aria-hidden="true" tabindex="-1" inert data-act="pickSection" data-arg="${id}" aria-label="${label}">` +
  `<span class="dock-opt-label">${glyph(id, { size: 28, solid: true })}<small>${label}</small></span></button>`;

export const SHELL_HTML = `<div class="app">
  <section class="page active" id="home">
    <header class="header">
      <div class="header-start">${iconButton('menu', 'القائمة', { act: 'openDrawer' })}</div>
      <div class="brand-box">
        <div class="brand-lockup" id="brandLockup">
          <span class="brand">VANTARA</span>
          <span class="brand-section" id="brandSection" aria-live="polite"><span class="brand-word" id="brandSectionName">MANGA</span></span>
        </div>
      </div>
      <div class="header-end">${iconButton('search', 'بحث', { act: 'openSearch' })}${bell()}</div>
    </header>

    <div class="home-view" id="mangaHome" data-home="manga">
    <section class="mg-hero" id="hero" aria-roledescription="carousel" aria-label="أعمال مختارة">
      <div class="mg-amb" id="heroAmb" aria-hidden="true"></div>
      <div class="mg-stage" id="heroTrack"></div>
      <div class="mg-lift"><div class="mg-copy" id="heroCopy" aria-live="polite"></div></div>
      <div class="hero-dots" id="heroDots"></div>
    </section>

    <section class="mg-browse" aria-labelledby="mgBrowseTitle">
      <div class="section-head"><div class="section-titles"><h2 id="mgBrowseTitle">تصفّح</h2></div></div>
      <nav class="shortcuts" aria-label="فهرس المانجا">
        ${shortcut('', 'آخر التحديثات', 'openCollection', 'recent')}
        ${shortcut('', 'الرائج', 'openCollection', 'trending')}
        ${shortcut('', 'التصنيفات', 'openCategories')}
        ${shortcut('', 'كل الأعمال', 'openCollection', 'catalogue')}
      </nav>
    </section>
    <main id="homeSections"></main>
    </div>
    <div class="home-view anime-home" id="animeHome" data-home="anime" hidden></div>
    <div class="home-view cinema-home" id="cinemaHome" data-home="cinema" hidden></div>
    <div class="home-view all-home" id="allHome" data-home="all" hidden></div>
  </section>

  <section class="page anime-page" id="anime"></section>

  <section class="page anime-collection-page" id="animeCollection"></section>

  <section class="page cinema-page" id="cinema"></section>

  <!-- صفحة العمل: هيكلها من manga-work.js حسب النمط المختار (الصفحة، المعرض، الملف، من حيث وقفت) -->
  <section class="page mw" id="detail" data-look="page">${detailMarkup('page', { glyph, iconButton })}</section>

  <section class="page" id="collection">
    ${subTop('عرض الكل', { id: 'collectionTitle' })}
    <div class="page-body"><div class="grid" id="collectionGrid"></div>
    <button class="btn btn-secondary load-more" type="button" id="collectionMore" data-act="loadMoreCollection">تحميل المزيد</button></div>
  </section>

  <section class="page" id="categories">
    ${subTop('التصنيفات')}
    <div class="page-body"><div class="category-grid" id="categoryGrid"></div></div>
  </section>

  <section class="page" id="library">
    ${libraryTop()}
    <div class="page-body anime-only" id="animeLibrary"></div>
    <div class="page-body cinema-only" id="cinemaLibrary"></div>
    <div class="page-body" id="unifiedLibrary"></div>
    <div class="page-body manga-only">
      <div class="segmented library-tabs" id="libraryTabs" role="tablist" aria-label="تصفية المكتبة"></div>
      <div class="toolbar" id="libraryToolbar">
        <span class="work-meta" id="libraryCount"></span>
        <select class="select" id="librarySort" data-change="renderLibrary" aria-label="الترتيب">
          <option value="added">آخر إضافة</option><option value="title">الاسم</option>
        </select>
      </div>
      <div class="grid" id="libraryGrid"></div>
    </div>
  </section>

  <section class="page dl-page" id="downloads">
    ${subTop('التحميلات')}
    <div class="page-body" id="downloadsBody"></div>
  </section>

  <section class="page" id="discover">
    ${mainTop('اكتشف')}
    <div class="page-body anime-only" id="animeDiscover"></div>
    <div class="page-body cinema-only" id="cinemaDiscover"></div>
    <div class="page-body" id="unifiedDiscover"></div>
    <div id="worldDiscover"></div>
    <div class="page-body manga-only">
      <form class="search-bar" data-submit="discoverSearch" role="search">
        ${glyph('search')}
        <input class="search-input" id="discoverSearch" type="search" enterkeyhint="search" autocomplete="off" placeholder="ابحث في كل المصادر" data-input="discoverSearch" aria-label="ابحث في كل المصادر">
        ${iconButton('close', 'امسح البحث', { act: 'clearDiscoverSearch', cls: 'icon-btn search-clear' }).replace('<button', '<button hidden')}
      </form>
      <div class="grid" id="discoverGrid"></div>
      <button class="btn btn-secondary load-more" type="button" id="discoverMore" data-act="loadMoreDiscover">أعمال أكثر</button>
    </div>
  </section>

  <section class="page dw dw-list" id="discoverList"></section>
  <section class="page dw dw-pick" id="discoverPick"></section>
  <section class="page dw dw-news" id="discoverNews"></section>

  <section class="page" id="search">
    <div id="worldSearch"></div>
    ${subTop('البحث')}
    <div class="page-body">
      <form class="search-bar" data-submit="noop" role="search">
        ${glyph('search')}
        <input class="search-input" id="searchInput" type="search" enterkeyhint="search" autocomplete="off" placeholder="اسم العمل بالعربي أو الإنجليزي" data-input="debouncedSearch" aria-label="بحث">
        ${iconButton('close', 'امسح البحث', { act: 'clearSearch', cls: 'icon-btn search-clear' }).replace('<button', '<button hidden')}
      </form>
      <div class="search-idle" id="searchIdle"></div>
      <p class="search-count" id="searchCount" hidden></p>
      <div class="grid" id="searchGrid"></div>
    </div>
  </section>

  <section class="page" id="settings">
    ${subTop('الإعدادات')}
    <div class="page-body settings-body" id="settingsBody"></div>
  </section>

  <section class="page" id="settingsPane">
    ${subTop('الإعدادات', { id: 'settingsPaneTitle' })}
    <div class="page-body settings-body" id="settingsPaneBody"></div>
  </section>

  <section class="page" id="insights">
    ${subTop('إحصائيات المتابعة')}
    <div class="page-body insights-body" id="insightsBody"></div>
  </section>

  <section class="page" id="insightsPerson">
    ${subTop('إحصائياتك', { id: 'insightsPersonTitle' })}
    <div class="page-body insights-body" id="insightsPersonBody"></div>
  </section>

  <section class="page" id="majlis">
    ${friendsTop()}
    <div class="social-tabs" id="socialTabs" role="tablist" aria-label="أقسام الأصدقاء"></div>
    <div class="page-body social-friends" id="friendsBody"></div>
    <div class="page-body mj-body" id="majlisBody" hidden></div>
    <div class="page-body notif-body" id="socialNotifs" hidden></div>
  </section>

  <section class="page" id="profile"><div id="profileBody"></div></section>

  <section class="page" id="rafiq">
    <div class="page-top">
      <div class="page-top-right">${iconButton('menu', 'القائمة', { act: 'openDrawer' })}</div>
      <h1>رفيق</h1>
      <div class="page-top-left">${iconButton('history', 'سجل المحادثات', { act: 'rafiqHistory' })}${iconButton('plus', 'محادثة جديدة', { act: 'rafiqNew' })}${iconButton('layers', 'ذاكرة رفيق', { act: 'rafiqMemory' })}</div>
    </div>
    <div id="rafiqBody"></div>
  </section>

  <section class="page" id="notifications">
    ${subTop('الإشعارات', { end: iconButton('check', 'علّمها كلها مقروءة', { act: 'readAllNotifications' }) })}
    <div class="page-body notif-body" id="notificationsBody"></div>
  </section>

  <section class="page" id="utility">
    ${subTop('VANTARA', { id: 'utilityTitle' })}
    <div class="page-body" id="utilityBody"></div>
  </section>

  <div class="dock-scrim" id="dockScrim" data-act="toggleSections" hidden></div>
  <nav class="bottom-nav dock brand-dock" id="bottomNav" aria-label="التنقّل الرئيسي">
    <div class="dock-group" role="radiogroup" aria-label="أقسام VANTARA" aria-owns="secOpt-manga secOpt-anime secOpt-cinema"></div>
    <div class="dock-cap dock-cap--nav">
      <div class="cap-body"><span class="cap-ind" aria-hidden="true"></span>${navItem('home', 'home', 'الرئيسية')}${navItem('search', 'search', 'بحث')}</div>
      ${dockOption('manga', 'مانجا')}
    </div>
    <div class="dock-cap dock-cap--switch">
      <button class="dock-switch" id="sectionSwitch" type="button" data-act="toggleSections" aria-expanded="false" aria-label="بدّل القسم"><span class="dock-section-glyphs">${['manga','anime','cinema'].map(id => `<span class="dock-section-icon" data-arg="${id}" hidden>${glyph(id, { size: 28, solid: true })}</span>`).join('')}</span><span class="dock-section-lines"><span class="dock-sq" data-arg="manga"></span><span class="dock-sq" data-arg="anime"></span><span class="dock-sq" data-arg="cinema"></span></span></button>
      ${dockOption('anime', 'أنمي')}
    </div>
    <div class="dock-cap dock-cap--nav">
      <div class="cap-body"><span class="cap-ind" aria-hidden="true"></span>${navItem('library', 'library', 'مكتبتي')}${navItem('settings', 'user', 'حسابي')}</div>
      ${dockOption('cinema', 'سينما')}
    </div>
  </nav>
</div>

<div class="drawer-backdrop" id="drawerBackdrop" data-act="drawerBackdropClick">
  <aside class="drawer" aria-label="القائمة">
    <div class="drawer-brand">
      <button class="rail-logo" type="button" data-act="railLogo" aria-label="VANTARA" title="VANTARA">
        <span class="rail-mark" aria-hidden="true"></span>
        <span class="rail-panel" aria-hidden="true">${glyph('sidebar')}</span>
      </button>
      <div class="drawer-wordmark" aria-hidden="true"><svg class="drawer-wordmark-svg" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1104 126" fill="#fff"><g transform="translate(0.0 0.0) scale(0.25) translate(0 503) scale(.1 -.1)"><path d="M80 5019 c-97 -28 -107 -111 -27 -235 78 -121 232 -356 412 -625 88
-132 182 -275 210 -317 55 -86 419 -634 482 -727 23 -33 78 -118 123 -190 46
-71 100 -155 121 -185 22 -30 167 -248 324 -485 157 -236 316 -475 354 -530
38 -55 97 -145 132 -200 34 -55 111 -174 170 -265 59 -91 134 -205 165 -255
32 -49 85 -133 119 -185 34 -52 101 -155 148 -228 252 -386 599 -586 1017
-585 434 1 755 182 1005 569 44 67 110 167 146 221 36 54 122 183 190 288 149
227 324 494 474 720 61 91 126 192 145 224 19 32 77 119 128 192 75 109 291
432 423 634 60 92 242 365 281 422 24 34 75 112 113 173 78 125 76 122 300
458 88 133 187 284 220 337 33 52 92 140 130 194 39 54 99 144 135 200 36 56
86 132 113 169 59 83 62 116 13 170 l-34 37 -374 7 c-528 10 -611 2 -864 -78
-310 -98 -626 -304 -860 -560 -68 -76 -284 -386 -374 -539 -13 -22 -74 -116
-135 -210 -62 -93 -169 -260 -240 -370 -70 -110 -156 -243 -190 -295 -33 -52
-88 -137 -121 -188 -32 -51 -82 -128 -111 -170 -28 -42 -86 -132 -130 -200
-43 -68 -117 -183 -164 -255 -47 -73 -100 -156 -119 -184 l-33 -53 -57 88
c-89 139 -130 203 -219 344 -47 73 -126 196 -176 273 -50 77 -114 175 -141
219 -52 82 -95 149 -266 411 -58 88 -127 196 -155 240 -28 44 -86 133 -129
199 -43 65 -104 157 -134 206 -409 651 -734 914 -1321 1070 -64 16 -150 35
-190 40 -106 14 -985 22 -1029 9z M21055 5019 c-443 -6 -422 -4 -600 -69 -184
-67 -315 -158 -457 -315 -193 -214 -248 -372 -248 -717 0 -167 0 -167 31 -202
17 -20 47 -40 67 -46 24 -6 350 -10 916 -10 992 0 931 5 986 -77 25 -38 25
-38 30 -1750 l5 -1713 38 -37 c37 -38 37 -38 245 -37 191 0 215 2 304 26 329
89 651 348 824 664 19 34 58 131 87 215 l52 154 5 1195 c5 1312 2 1232 63
1299 54 59 67 61 482 61 209 0 412 5 450 10 269 39 499 165 750 415 248 245
635 748 635 825 0 30 -37 82 -74 102 -23 13 -3782 19 -4591 7z M32165 5021
c-250 -14 -398 -82 -547 -253 -130 -147 -186 -285 -199 -488 -15 -251 -11
-4127 5 -4158 37 -73 78 -81 386 -78 215 2 256 5 333 24 323 81 602 362 753
760 55 144 57 172 63 920 l6 693 115 -146 c63 -81 151 -192 195 -247 44 -55
103 -130 130 -167 28 -36 95 -120 150 -187 93 -111 136 -165 240 -298 21 -28
109 -138 195 -245 85 -107 166 -208 179 -225 14 -17 66 -83 116 -146 50 -63
117 -150 150 -193 162 -216 510 -441 805 -520 115 -31 115 -31 600 -35 528 -4
574 -1 610 45 25 32 26 98 2 135 -47 72 -150 216 -330 459 -75 103 -195 266
-267 364 -121 165 -180 245 -379 514 -42 57 -78 108 -79 113 -1 5 57 24 128
42 131 33 373 143 443 200 15 13 49 37 75 55 60 41 252 221 330 310 150 170
310 463 363 666 67 257 69 617 4 915 -62 282 -319 644 -598 840 -108 76 -349
201 -442 229 -126 38 -306 80 -390 91 -99 12 -2935 22 -3145 11z m2768 -1377
c205 -53 344 -250 323 -456 -5 -55 -44 -167 -75 -218 -45 -76 -172 -168 -262
-190 -29 -7 -360 -11 -1002 -13 l-958 -2 3 380 c3 380 3 380 33 425 64 96 -3
90 998 90 768 0 887 -2 940 -16z M18102 5004 c-368 -73 -692 -411 -799 -834
-15 -57 -18 -172 -22 -929 l-6 -863 -170 158 c-93 88 -246 233 -340 324 -94
91 -209 201 -255 245 -47 44 -173 166 -280 270 -749 727 -1439 1383 -1544
1467 -142 113 -408 186 -584 161 -207 -30 -348 -101 -497 -248 -112 -112 -183
-227 -234 -380 -26 -80 -26 -80 -29 -2093 -2 -1826 -4 -2015 -18 -2038 -22
-33 -11 -125 19 -159 54 -60 534 -64 760 -6 331 85 638 413 733 784 45 178 44
143 44 980 l0 798 203 -192 c111 -106 274 -261 362 -345 88 -84 264 -250 390
-370 127 -119 293 -279 370 -353 77 -75 207 -199 290 -276 82 -77 275 -261
429 -408 469 -451 505 -481 678 -565 467 -226 1029 55 1214 608 29 85 29 85
32 2136 2 2051 2 2051 -21 2085 -13 19 -37 39 -57 46 -53 18 -573 15 -668 -3z
M8960 5000 c-163 -34 -385 -160 -495 -281 -53 -58 -245 -349 -320 -484 -22
-38 -89 -147 -150 -242 -182 -284 -307 -484 -351 -563 -17 -30 -56 -92 -85
-136 -30 -45 -66 -101 -82 -125 -15 -24 -53 -85 -85 -135 -63 -100 -183 -290
-282 -449 -36 -58 -109 -176 -164 -262 -158 -254 -192 -309 -295 -478 -89
-146 -190 -309 -324 -520 -28 -44 -67 -110 -87 -146 -36 -65 -70 -120 -162
-265 -26 -41 -91 -145 -144 -232 -53 -86 -118 -191 -144 -232 -26 -41 -66
-106 -88 -145 -23 -38 -50 -83 -61 -100 -43 -63 -10 -143 67 -165 47 -13 670
-13 772 0 392 50 775 270 1122 644 138 150 171 195 286 386 25 41 64 104 88
140 65 100 245 389 397 640 12 19 46 71 76 115 30 44 73 112 96 150 23 39 79
129 125 200 46 72 99 157 118 190 19 33 81 130 137 215 56 85 119 183 140 218
l38 63 45 -78 c25 -43 61 -103 80 -133 20 -30 71 -113 114 -185 42 -71 97
-161 121 -200 25 -38 82 -133 127 -210 46 -77 96 -162 113 -190 17 -27 78
-129 135 -225 58 -96 126 -209 152 -250 27 -41 91 -148 144 -237 53 -90 106
-180 119 -200 13 -21 57 -94 97 -163 40 -69 94 -159 121 -200 52 -83 192 -317
284 -479 33 -57 79 -125 102 -150 l42 -46 513 -6 c282 -3 652 -3 821 0 309 6
309 6 334 35 32 38 29 119 -6 167 -13 17 -51 81 -86 144 -35 62 -97 164 -138
226 -41 63 -100 159 -131 214 -73 127 -88 153 -151 250 -29 44 -71 114 -95
155 -23 41 -47 82 -54 90 -7 8 -35 53 -63 100 -27 47 -73 121 -100 165 -28 44
-118 190 -201 325 -82 135 -177 288 -210 340 -34 52 -78 124 -98 160 -21 36
-71 117 -112 180 -108 166 -135 207 -179 280 -46 75 -191 306 -288 460 -36 58
-94 150 -129 205 -34 55 -86 138 -116 185 -86 137 -148 237 -227 365 -40 66
-106 172 -146 235 -41 63 -91 144 -112 180 -138 234 -307 374 -550 456 -102
35 -120 38 -240 40 -71 2 -150 -1 -175 -6z M27045 4996 c-94 -22 -243 -84
-320 -134 -139 -91 -219 -185 -385 -457 -83 -137 -114 -186 -223 -357 -43 -68
-126 -199 -185 -292 -59 -92 -135 -211 -169 -265 -107 -167 -154 -243 -223
-356 -37 -60 -95 -153 -129 -205 -33 -52 -80 -126 -103 -165 -22 -38 -76 -124
-118 -190 -81 -126 -264 -420 -383 -615 -38 -63 -84 -137 -102 -165 -18 -27
-63 -99 -100 -160 -37 -60 -102 -166 -144 -235 -43 -69 -87 -141 -98 -160 -11
-19 -58 -93 -103 -165 -46 -71 -128 -204 -182 -295 -55 -91 -112 -183 -127
-205 -16 -22 -62 -96 -103 -165 -160 -267 -162 -274 -104 -338 l34 -37 414 0
c413 0 413 0 538 32 69 17 157 46 195 63 39 18 101 45 138 61 89 37 249 142
359 235 161 137 410 411 473 521 15 27 83 134 150 238 67 105 154 244 195 310
40 66 96 156 125 200 29 44 83 130 120 190 37 61 93 149 125 196 32 47 66 101
75 120 18 34 42 72 184 292 102 157 196 304 261 405 29 45 56 85 60 87 4 3 34
-40 66 -95 33 -55 91 -149 129 -210 39 -60 90 -145 115 -190 60 -108 108 -189
250 -420 66 -107 149 -242 184 -300 35 -58 94 -154 131 -215 38 -60 90 -146
116 -190 27 -44 61 -100 76 -125 15 -25 47 -79 71 -120 24 -41 58 -97 76 -125
18 -27 66 -106 106 -175 40 -69 96 -163 125 -210 29 -47 73 -122 99 -167 164
-293 219 -368 280 -384 51 -14 1555 -16 1601 -2 43 13 78 69 72 114 -4 33 -48
118 -112 219 -77 121 -194 309 -342 550 -35 58 -88 143 -118 190 -30 47 -86
137 -125 200 -38 63 -94 153 -124 200 -30 47 -102 164 -161 260 -59 96 -131
211 -160 255 -85 131 -150 235 -195 315 -24 41 -84 138 -135 215 -50 77 -110
172 -133 210 -51 84 -87 141 -162 260 -95 150 -160 256 -217 350 -30 50 -80
131 -111 182 -31 51 -97 159 -146 240 -49 81 -121 198 -161 258 -68 105 -120
189 -194 313 -174 295 -287 417 -483 521 -165 88 -399 124 -563 87z M40525
4995 c-268 -59 -507 -232 -646 -465 -31 -52 -72 -122 -91 -155 -19 -33 -72
-118 -118 -190 -46 -71 -103 -164 -128 -205 -24 -41 -59 -95 -76 -120 -18 -25
-73 -112 -123 -195 -50 -82 -126 -204 -168 -270 -43 -66 -89 -140 -104 -164
-14 -25 -50 -80 -79 -124 -29 -44 -101 -159 -159 -256 -58 -97 -127 -207 -153
-246 -25 -38 -58 -90 -73 -115 -15 -25 -55 -91 -89 -147 -35 -56 -114 -186
-177 -290 -63 -103 -124 -201 -136 -218 -12 -16 -52 -79 -89 -140 -37 -60
-104 -169 -149 -241 -45 -73 -99 -160 -119 -195 -21 -35 -66 -107 -99 -159
-34 -52 -119 -189 -189 -305 -207 -343 -300 -497 -336 -557 -45 -74 -46 -124
-5 -170 29 -33 29 -33 453 -33 423 0 423 0 548 34 452 122 947 527 1215 996
16 28 70 113 121 190 50 77 126 195 168 263 42 68 105 166 139 217 34 52 91
140 126 197 35 57 92 146 126 198 34 52 100 155 146 229 46 73 123 195 171
270 48 75 102 161 119 191 18 30 51 81 75 112 l42 58 60 -98 c33 -53 69 -116
81 -140 12 -23 43 -75 69 -116 26 -40 79 -126 117 -190 39 -64 98 -160 131
-214 34 -53 87 -142 119 -197 61 -105 87 -148 232 -390 50 -82 151 -253 226
-380 75 -126 153 -257 174 -290 21 -33 61 -100 89 -150 80 -142 155 -268 176
-298 24 -34 134 -222 195 -332 55 -101 84 -130 139 -144 64 -16 1534 -14 1589
3 44 13 85 63 85 103 0 37 -89 199 -215 393 -23 36 -88 142 -144 235 -56 94
-134 224 -175 290 -40 66 -116 190 -167 275 -51 85 -116 191 -145 235 -28 44
-85 136 -127 205 -42 69 -105 170 -140 225 -35 55 -88 139 -118 188 -30 48
-81 130 -114 181 -123 194 -141 222 -200 317 -33 54 -91 146 -129 206 -38 59
-94 149 -124 198 -30 50 -64 104 -76 120 -13 17 -46 71 -76 120 -29 50 -89
146 -135 215 -45 69 -98 154 -119 190 -69 120 -108 184 -175 290 -141 219
-191 299 -277 440 -185 302 -384 450 -693 516 -82 17 -197 17 -276 -1z"/></g></svg></div>
      ${iconButton('menu', 'اطوِ الشريط الجانبي', { act: 'toggleRail', cls: 'icon-btn rail-toggle' })}${iconButton('menu', 'إغلاق القائمة', { act: 'closeDrawer', cls: 'icon-btn drawer-mobile-close' })}
    </div>
    <div class="drawer-scroll" id="drawerContent"></div>
    <div class="drawer-footer" id="drawerFooter"></div>
    <div class="drawer-head">
      <button class="drawer-me" type="button" id="drawerMe" data-act="drawerNavigate" data-arg="profile"></button>
      ${iconButton('switchUser', 'تبديل الحساب', { act: 'drawerNavigate', arg: 'switchAccount', cls: 'icon-btn drawer-account-switch' })}
    </div>
    <div class="drawer-version" id="drawerVersion">VANTARA</div>
  </aside>
</div>

<div class="sheet-backdrop" id="sheet" data-act="sheetBackdrop" hidden inert aria-hidden="true"><div class="sheet" role="dialog" aria-modal="true" id="sheetBody"></div></div>
<div class="toast" id="toast" role="status" aria-live="polite"></div>`;
