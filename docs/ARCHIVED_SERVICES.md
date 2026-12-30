# خدمات مؤرشفة

أُرشفت بقرار المالك في 30 ديسمبر 2026. لا نسخة منشورة تستعملها: عنوان خادم المحتوى فارغ في بناء Stable 259 وويب Pages وWeb Debug، وخدمة الترجمة لا يناديها إلا خادم المحتوى.

| ما أُزيل | ما كان |
| --- | --- |
| `apps/api` | خادم المحتوى (Fastify): مكتبة وفصول وصور من Uchiyomi على جهاز البيت |
| `packages/db`، `packages/uchiyomi` | هجرات Postgres وعميل Uchiyomi لذلك الخادم |
| `infra` و`.env.example` و`docs/DEPLOY.md` | حاويات المكدس نفسه (Postgres وUchiyomi وSuwayomi وFlareSolverr والنفق والنسخ الاحتياطي) ودليل تشغيله |
| `services/translation-worker` | ترجمة الصفحات بـPython خلف خادم المحتوى |

## الأرشيف هو تاريخ Git

آخر إصدار يحويها كلها `stable-259` (الالتزام `f5868691`).

```bash
# قراءة ملف بلا استرجاع
git show f5868691:docs/DEPLOY.md

# استرجاع المجلدات إلى نسخة عملك
git checkout f5868691 -- apps/api packages/db packages/uchiyomi infra services/translation-worker .env.example docs/DEPLOY.md
```

بعد الاسترجاع: `pnpm install` يعيد تبعياتها إلى ملف القفل، وخطوات فحصها الحي في `.github/workflows/ci.yml` عند الالتزام نفسه.

## ما بقي حيًا ويشبهها بالاسم

- **الترجمة على أندرويد** (`android/.../plugins/translation/`) مكتوبة بـKotlin وتعمل على الجهاز. نُقلت في الأصل من `vantara_worker` (الملفات `regions.py` و`clean.py` و`layout.py` و`models.py`)، وتعليقاتها تشير إلى تلك الأسماء. خطوطها ونماذجها نسختها هي. أدواتها `tools/translation-*` باقية.
- **ترجمة النص في الخادم** (`services/sync-worker/src/translate.ts`) باقية.
- **محرك Suwayomi في ويندوز** (`apps/desktop`) نسخة محلية لا علاقة لها بحاويات `infra`.
- **أسماء Uchiyomi وPostgres** في `packages/domain/src/ownership.ts` عقد ملكية يقرؤه الخادم والعميل، ولم يتغير.
- **مسارات خادم المحتوى في العميل** (`apps/web/lib/content-api.js` و`report.js` وشاشات `app.js` القديمة) باقية في التطبيق، ولا خادم يرد عليها ما لم يكتب المستخدم عنوانًا بنفسه.
