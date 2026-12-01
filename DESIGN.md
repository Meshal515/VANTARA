# VANTARA — Visual DNA & Design Intelligence (`DESIGN.md`)

> المرجع البصري والتفاعلي الدائم لجميع واجهات VANTARA. مستخرج مباشرةً من أفضل واجهات VANTARA الأصلية (`core.css`, `cards.css`, `anime.css`, `cinema.css`, `account.css`, `icons.js`) ومصقول بمبادئ Impeccable وAnthropic Frontend Design وTaste Skill وUI/UX Pro Max وEmil Kowalski وRauno Freiberg وApple HIG وLinear وVercel.
> **قاعدة الأولوية:** عند أي تعارض بين نصيحة خارجية وهوية VANTARA الأصلية المتقنة، الغلبة دائمًا لهوية VANTARA.

---

## 1. Visual DNA & Surface Hierarchy

### A. In-App Surfaces (`.v35` — `apps/web/v35/core.css`)
- **Canvas & Elevation (from deepest to closest to the finger):**
  - `--bg: #08070c` (أسود فحمي مائل للبنفسجي بخفة)
  - `--bg-raised: #0c0b12` (أوراق سفلية وأسطح مرتفعة)
  - `--surface-1: #121019` (صفوف وحاويات هادئة)
  - `--surface-2: #18161f` (حقول إدخال، أزرار ثانوية، شرائح)
  - `--surface-3: #211e2b` (حالات الضغط، التنبيهات، القوائم المختارة)
- **Hairline Borders:** `--line: rgba(255, 255, 255, 0.065)` و`--line-strong: rgba(255, 255, 255, 0.12)` — خطوط شعرية تفصل المعلومات دون تحويل الشاشة إلى صناديق متكررة.
- **Typography Scale (4 درجات نص فقط):**
  - `--text-1: #f3f4f8` (العناوين والأسماء والأفعال الأساسية)
  - `--text-2: #bab6c6` (الأوصاف الثانوية والقيم)
  - `--text-3: #85809a` (التلميحات والبيانات التكميلية)
  - `--text-4: #57536a` (الحالات غير النشطة والفواصل الصامتة)
  - الخط: `'Vantara Sans', system-ui, sans-serif` مع `font-variant-numeric: tabular-nums` للأرقام والعدادات والأكواد، وحجم `>= 16px` لحقول الإدخال على الجوال لمنع التكبير التلقائي.
- **Accent Discipline:** `--accent` (بنفسجي المانجا `#8f5cff`، أزرق الأنمي `#3b82f6`، أحمر السينما، أو اختيار المستخدم) يُستعمل **للفعل الأساسي والمختار فقط** — ليس زينةً في كل مكان.
- **Semantic States:** `--success: #5fd49a` · `--warning: #f2b75b` · `--danger: #ff6b7d` · `--danger-soft: rgba(255, 107, 125, 0.12)` (مقرونة دائمًا بنص أو أيقونة، لا باللون وحده).

### B. Gate & Auth Surfaces (Obsidian — `apps/web/account.css` & `welcome.js`)
- خلفية Obsidian عميقة (`#060608` / `#0d0c12`)، بطاقات اختيار ذات حواف concentric (`16px` داخل لوح `26px`)، أيقونة `40px` يمينًا وسهم RTL يسارًا، زر أساسي أبيض نقي (`#f5f5f7` بنص `#08070c`) للفعل المحوري الواحد.

---

## 2. Information Architecture Rules (Anti-Slop Law)
1. **صفحة مستقلة (`#settingsPane`) للعمليات المركّبة:** إدارة الخادم (`serverManage`) وVANTARA Trust (`trust`) صفحات كاملة بترويسة ثابتة `.page-top` وفواصل شعرية — **ممنوع** حشر 5 أقسام داخل Bottom Sheet عملاق.
2. **Bottom Sheet للمهام المركّزة البسيطة فقط:** تعديل كلمة المرور، قائمة الدعوات، طلبات الانضمام، اختيار صورة/خيار سريع.
3. **Dialog مستقل للتأكيدات الحساسة (تأكيدان):** التأكيد الأول يشرح الإجراء وأثره بوضوح ← التأكيد الثاني يطلب الموافقة النهائية الصريحة مع حماية من الضغط المزدوج العابر.
4. **بلا صناديق حول القوائم (`Settings`):** الإعدادات في VANTARA تعتمد خطوطًا شعرية ومساحات تتنفس، لا بطاقات داخل بطاقات.
5. **بلا أزرار طائرة:** كل إجراء ثانوي يرتبط ببنية الشاشة (شريط إجراءات أرضي واضح أو صف قائمة منظم)، ولا يُرمى كنص عائم بلا سياق.
6. **أيقونات VANTARA فقط (`apps/web/v35/icons.js`):** شبكة 24، خط `1.75` مدوّر، بلا رموز تعبيرية وبلا سقوط لأيقونة `(i)`.
7. **طبقات Z-Index المحكومة:**
   - Dock: `50` · Drawer: `120` · Sheet Backdrop: `260` · PIN: `900` · Obsidian Modals (`.vacct`): `910` · Delete Overlay: `920` · **Toasts: `1100`** (فوق كل البطاقات والنوافذ دائمًا دون حجب الأزرار).

---

## 3. Navigation & Dock Geometry
- الشريط السفلي (`.dock`) ارتفاعه `58px` بدون أي أسماء نصية تحت الأيقونات (`.nav-label { display: none }`).
- دائرة التحديد النشطة `.cap-ind` مقاسها `40×40px` في المنتصف تمامًا.
- في **الوضع المحلي**، يحلّ أفاتار الحساب (`32×32px` دائري مع `flex-shrink: 0` وحلقة شعرية متزنة) داخل `.nav-pill` مكان أيقونة الأصدقاء — متمركز هندسيًا بالضبط وبلا أي نص عائم فوقه.

---

## 4. Interaction & Motion Craft
- **التكرار مقابل الحركة:** شاشة الترحيب تشغّل أنميشنها الخماسي **مرة واحدة فقط عند الإقلاع البارد**؛ أي رجوع لاحق يظهر في `0ms`.
- **حركة قابلة للمقاطعة وقصيرة (`<= 240ms`):** منحنى `cubic-bezier(0.2, 0.8, 0.2, 1)` و`ease-out`، مع احترام `prefers-reduced-motion` و`html[data-motion='off']`.
- **تحديد الخصائص المتحركة صراحةً:** ممنوع `transition: all`؛ يُحرَّك `transform` و`opacity` و`background-color` فقط.
- **لمس حقيقي بلا Sticky Hover:** كل `:hover` محصور داخل `@media (hover: hover) and (pointer: fine)`، وكل عنصر تفاعلي له `:active` فوري (`transform: scale(0.97)` أو خفض شفافية مضبوط) و`touch-action: manipulation`.
- **حالات مكتملة لكل واجهة:** Default · Hover · Pressed · Focused (`:focus-visible`) · Selected · Disabled · Loading (يبقي السياق ويمنع التكرار) · Success · Error (رسالة تشرح السبب الحقيقي وتوجّه للحل) · Empty (أيقونة + عنوان + سطر توجيهي) · Offline.
