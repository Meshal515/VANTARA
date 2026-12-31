# إشعارات الترخيص — VANTARA

حقوق النشر © 2026 مالك مشروع VANTARA والمساهمون فيه.

كود VANTARA مرخّص بموجب **رخصة GNU Affero العامة، الإصدار 3** (AGPL-3.0-only)، ونصها الكامل في [LICENSE](LICENSE).
يحق لك استعمال الكود ودراسته وتعديله وإعادة توزيعه بشروطها. ومن أهمها: من يوزّع نسخة معدّلة، أو يشغّلها خدمة
يستعملها الناس عبر الشبكة، يلزمه إتاحة مصدرها الكامل بالرخصة نفسها.

الرخصة تشمل الكود وحده. **اسم VANTARA وشعاره وهويته البصرية ليست مرخّصة بها**، وتحكمها [سياسة العلامة](TRADEMARKS.md).

> VANTARA is licensed under the GNU Affero General Public License v3.0 only (see `LICENSE`). The VANTARA name, logo and
> visual identity are not licensed under it; see `TRADEMARKS.md`. Third-party components below keep their own licenses.

## مكوّنات من أطراف أخرى (تحتفظ برخصها)

| المكوّن | الموضع | الرخصة |
| --- | --- | --- |
| واجهة المصادر لـ Mihon/Tachiyomi وAniyomi (مكيّفة للتوافق مع الإضافات) | `android/app/src/main/kotlin/eu/kanade/` | Apache-2.0 |
| أسماء واجهة CloudStream للتوافق مع إضافاته (كود توافق مكتوب في VANTARA) | `extensions/runtime-android/cloudstream/src/main/kotlin/com/lagradost/` | تُعامل كعمل مرتبط بـ CloudStream (GPL-3.0)، متوافق مع AGPL-3.0 |
| مكتبة CloudStream ‏library-jvm 4.9.1 وتبعياتها (عالم منفصل داخل عامل CloudStream المعزول، كل ملف مثبّت ببصمته في `world.lock`) | `extensions/runtime-android/cs3world/` | GPL-3.0 — https://github.com/recloudstream/cloudstream |
| NiceHttp (تبعية مكتبة CloudStream) | `extensions/runtime-android/cs3world/` | GPL-3.0 |
| NewPipeExtractor وRhino وKtor وksoup وcryptography-kotlin وJackson وkotlinx (تبعيات مكتبة CloudStream) | `extensions/runtime-android/cs3world/` | GPL-3.0 / MPL-2.0 / Apache-2.0 / MIT |
| jlibtorrent / libtorrent | `android/app/src/main/assets/notices/` | MIT / BSD |
| OpenSSL | `android/app/src/main/assets/notices/` | Apache-2.0 |
| hls.js | `apps/web/vendor/hls*.js` | Apache-2.0 |
| gifenc | `apps/web/vendor/gifenc.js` | MIT |
| خطوط الترجمة (Zain وMarhey وMirza وEstedad وFustat وLalezar وChanga وFirjar وBaloo Bhaijaan 2 وIBM Plex Sans Arabic وReem Kufi وAmiri وRakkas وLemonada وAref Ruqaa وGulzar وAlexandria وRubik وKufam وEl Messiri وMarkazi Text وScheherazade New وAlyamama وBeiruti وHarmattan)، مقصوصة ومعدّلة ومعاد تسميتها VT | `android/app/src/main/assets/fonts/translation-v2/` و`apps/web/fonts/lettering/` | SIL Open Font License 1.1 (ملف OFL بجانب الخطوط) |
| خطا الواجهة Inter وNoto Sans Arabic، مقصوصان | `apps/web/fonts/` | SIL Open Font License 1.1 |
| نماذج ترجمة الصفحات (تُنزَّل إلى الجهاز ويُتحقق من بصمتها، `ModelStore.kt`): comic-text-detector (رأس قناع الحروف وحده) | `translation-models` على جهاز المستخدم | GPL-3.0 — https://github.com/dmMaze/comic-text-detector |
| comic-text-and-bubble-detector وLaMa (‏lama-manga) وPaddleOCR (‏PP-OCRv5 وPP-OCRv6) | `translation-models` و`android/app/src/main/assets/translation/` | Apache-2.0 |
| smali-dexlib2 (يبدّل في نسخة الإضافة على الجهاز إنشاء صفحة المتصفح إلى صفحة معزولة) | تبعية Gradle | BSD-3-Clause |
| Capacitor وElectron | تبعيات npm | MIT |
| Simple Icons 16.42 (شعارات الخدمات في «الحقوق والتراخيص»؛ العلامات لأصحابها) | `apps/web/v35/settings/rights-marks.js` | CC0-1.0 |
| إضافات Keiyoushi المضمّنة في نسخة الإصدار | `android/app/src/release/assets/extensions/` | Apache-2.0 |
| AndroidX وMedia3 وOkHttp وOkio وKotlin وkotlinx وjsoup وJackson وRxJava وInjekt وQuickJS وONNX Runtime | تبعيات Gradle | Apache-2.0 / MIT |
| Suwayomi-Server v2.4.2490 (إصدار المعاينة الرسمي؛ محرك إضافات Mihon في ويندوز؛ لا يُشحن مع التطبيق: يُنزَّل من إصداره الرسمي عند أول حاجة ويُتحقق من بصمته SHA-256 المثبّتة في `apps/desktop/suwayomi-runtime.cjs`، ويعمل عملية منفصلة لا يُدمج كوده في VANTARA) | `userData/suwayomi/engine` على جهاز المستخدم | MPL-2.0 — https://github.com/Suwayomi/Suwayomi-Server (يحمل معه Azul Zulu JRE: GPL-2.0 مع استثناء Classpath) |
| طبقة VANTARA فوق محرك ويندوز (`apps/desktop/engine-tools/VantaraExtensionJar.java`، كود VANTARA، تُبنى بـ`tools/build-engine-tool.mjs`): تصحح تحويل إضافات Mihon إلى JVM قبل تثبيتها في Suwayomi. تستدعي وقت التشغيل مكتبات موجودة داخل Suwayomi-Server.jar نفسه ولا تشحن أيًا منها: dex2jar (Apache-2.0)، ASM (BSD-3-Clause)، apk-parser (BSD-2-Clause) | `apps/desktop/engine-tools/vantara-extension-jar.jar` (أصناف VANTARA فقط) | AGPL-3.0-only؛ المكتبات المستدعاة: https://github.com/ThexXTURBOXx/dex2jar (Apache-2.0)، https://asm.ow2.io (BSD-3-Clause)، https://github.com/hsiafan/apk-parser (BSD-2-Clause) |
| تبعيات npm للويب والأدوات | `package.json` | MIT / ISC / BSD / Apache-2.0 وما يماثلها |

أدوات التطوير في `.claude/` (مهارات ووكلاء) ليست جزءًا من التطبيق الموزَّع، وتحتفظ كل منها برخصتها في مجلدها.

## رسوم المعاينة في «المظهر»

الصور في `apps/web/v35/demo/` (عدا `knuckle-*` و`geometry-*` و`room-*`، وهي من المالك) مشتقة من أعمال مفتوحة الرخصة تسمح بالاستعمال التجاري مع
النسبة. قُصّت وغُيّر مقاسها، وعولج بعضها بالحبر ونقاط الشاشة. لا يعني استعمالها أن أصحابها يدعمون فانتارا. مصدر كل صورة في
`tools/preview-art/sources.json`.

- David Revoy، ‏`peppercarrot.com`: ‏[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). يمنع صاحبها الاشتقاق بالذكاء الاصطناعي؛ معالجتها هنا قص وفلاتر حسابية فقط.
- Morevna Project، ‏`morevnaproject.org`: ‏[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Blender Studio (Charge، ‏Singularity، ‏Spring، ‏Hero، ‏Cosmos Laundromat، ‏Sprite Fright): ‏[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- (CC) Blender Foundation | mango.blender.org (Tears of Steel)، و© copyright Blender Foundation | www.sintel.org ‏(Sintel): ‏[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).

## مصدر الكود

مصدر VANTARA الكامل متاح للعموم على GitHub. أي نسخة موزَّعة أو مشغّلة خدمةً يجب أن تتيح لمستخدميها رابطًا لمصدر
نسختها نفسها (البند 13 من AGPL-3.0).
