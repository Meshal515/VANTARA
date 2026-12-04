# VANTARA — أدوات وكلاء التطوير

هذا المجلد لوكلاء التطوير (Claude Code)، وليس جزءًا من التطبيق ولا يُشحن معه. نقطة البداية دائمًا [`CLAUDE.md`](../CLAUDE.md) ثم [`docs/agent/MAP.md`](../docs/agent/MAP.md).

## المسارات
- `agents/`: وكلاء فانتارا التخصصيون (واجهة، حركة، أداء أندرويد، Media3، الإضافات، الأمان، الإصدارات، الجذر).
- `skills/vantara-*`: معرفة فانتارا نفسها (المعمارية، البيانات، القارئ، المشغّل، الترجمة، الإضافات، الأمان، الإصدار).
- `skills/` (البقية): ثلاث فئات فقط بقرار المالك (4 ديسمبر 2026):
  - **التصميم والحركة:** `animate`، `better-*`، `choreograph`، `emil-design-eng`، `interface-review`، `ext-…-apple-design`، `ext-…-impeccable`، `ext-…-ui-ux-pro-max`، `ext-…-frontend-design`.
  - **الباك اند والأمان:** Cloudflare Workers وD1 (`ext-cloudflare-*`)، `ext-getsentry-*security-review`، أمان أندرويد (`ext-android-*-security`)، `diagnosing-bugs`.
  - **الأداء:** `animation-performance`، `vantara-android-profiling`، `vantara-pwa-performance`، `ext-android-*` (ANR، Profiler، R8)، `ext-chromedevtools-*` (LCP، تسرب الذاكرة)، `ext-cloudflare-*` (profiling، web-perf).
- `vendor/sources/`: المصادر الأصلية للمهارات الخارجية المحفوظة فقط، مع تراخيصها. `vendor-licenses/`: نصوص التراخيص.

## قواعد
1. ملف `ext-*/SKILL.md` يحيل إلى مصدره في `vendor/sources/`. لا تُنفّذ سكربتات أو تنزيلات خارجية دون تدقيق وإذن.
2. `CLAUDE.md` وأوامر المالك تتقدم على أي مهارة.
3. مهارة جديدة تُضاف فقط إن كانت من الفئات الثلاث، وبترخيص متوافق.
