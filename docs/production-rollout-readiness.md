# آمادگی انتشار Production

آخرین بررسی: ۳۰ دسامبر ۲۰۲۶

## وضعیت فعلی

**وضعیت: BLOCKED — هنوز آماده انتشار نیست**

- شاخه کاری: `redesign/role-separated-panels`
- PR: [#10](https://github.com/afshinmohammadee-svg/telegram-bot-saas/pull/10) — هنوز Draft و Merge نشده.
- Production Neon Main: فقط خوانده شده؛ هیچ Migration یا داده‌نویسی روی آن انجام نشده است.
- Worker Production: بدون تغییر.
- یک شاخه آزمایشی موقت از Main ساخته شد و فقط روی همان شاخه Migration و backfill اجرا شد.
- شاخه آزمایشی قدیمی `prod-migration-rehearsal-2026-11-27` با تأیید صریح کاربر حذف شد.

## تمرین مهاجرت روی کپی واقعی Production

شاخه Neon:

- نام: `prod-migration-rehearsal-2026-12-30`
- شناسه: `br-aged-sea-bhzgfpig`
- پروژه: `purple-tooth-24886188`
- والد: Main با شناسه `br-empty-truth-bhpa13hm`
- وضعیت آخرین بررسی: `ready`

### تفاوت ساختار اولیه

- Main در ابتدا ۲۹ جدول عمومی داشت.
- Baseline هدف ۷۱ جدول و ۶۹۸ ستون دارد.
- ۴۲ جدول در Main وجود نداشت و ۵ جدول موجود به ستون‌های جدید نیاز داشتند.
- یک قید یکتای قدیمی `bots_owner_id_key` در Main وجود داشت که در Baseline نبود؛ برای حفظ رفتار و داده قدیمی حذف نشد.

### Migrationهای اجراشده روی کپی

1. `db/production-rehearsal/0001-main-schema-reconciliation.sql`: ایجاد ساختار پایه به‌صورت افزایشی؛ ۴۲ جدول جدید، ۵ ستون جدید، قیدها، ایندکس‌ها، sequence، function و triggerهای لازم. هیچ جدول قدیمی حذف نشد.
2. `db/migrations/0011_*.sql` تا `0045_*.sql`: تمام ۳۵ Migration افزایشی به ترتیب و با ثبت checksum اجرا شدند.
3. `db/production-rehearsal/0002-legacy-workspace-backfill.sql`: انتقال مالکیت و داده‌های اشتراک/مجوز به Workspace بدون حذف جدول‌های legacy.
4. `db/production-rehearsal/0003-legacy-crm-identity-backfill.sql`: تبدیل بازدیدکنندگان قدیمی تلگرام به پروفایل CRM با حفظ شناسه دقیق تلگرام؛ هیچ هویت بین‌کانالی حدس زده نشد.

### نتیجه ساختار و انتقال داده

- ۸۳ جدول عمومی نهایی.
- ۷۴ جدول با RLS فعال.
- ۹ جدول بدون RLS: جداول احراز هویت Better Auth، ledger مهاجرت و جداول داخلی صف یادآوری CRM. دسترسی مستقیم نقش runtime به جداول داخلی صف و ledger رد می‌شود.
- ۳ Workspace و ۳ عضویت مالک.
- ۳ ربات قدیمی به Workspace متناظر متصل شدند.
- هر ۴ مجوز قدیمی و هر ۳ اشتراک legacy به Workspace متناظر متصل شدند.
- ۴ رکورد workspace subscription از روی مجوزهای قدیمی ساخته شد؛ جدول‌های `licenses` و `subscriptions` حفظ شدند.
- ۳ پروفایل کسب‌وکار و ۳ تنظیم یادآوری CRM ایجاد شد.
- ۱ حساب مدیریتی تلگرام منتقل شد.
- ۵ بازدیدکننده قدیمی به ۵ CRM lead و ۵ CRM identity تبدیل شدند.
- تاریخچه ۱۵۲ پیام و ۵ گفت‌وگوی قدیمی در جداول legacy باقی مانده است.
- ledger شامل ۳۸ رکورد است: Baseline، دو backfill اختصاصی و Migrationهای ۰۰۱۱ تا ۰۰۴۵.

### تست RLS روی کپی

- هر سه مالک با نقش `app_preview_runtime` فقط Workspace و داده‌های متعلق به خود را دیدند.
- نقش Super Admin هر سه Workspace و داده‌های کل سامانه را دید.
- نقش runtime اجازه خواندن مستقیم `schema_migrations` و چهار جدول داخلی صف CRM را ندارد.
- این تست‌ها فقط روی شاخه آزمایشی اجرا شدند.

## CI و تست‌های برنامه

آخرین CI مربوط به قبل از اصلاح CPU:
[Run 52608892499](https://github.com/afshinmohammadee-svg/telegram-bot-saas/actions/runs/52608892499)

موارد موفق در آن اجرا:
- Build و اعتبارسنجی migration runner
- Wrangler dry-run و Deploy/Smoke Test محیط Preview
- رزرو عمومی و جلوگیری از رزرو تکراری
- OTP آزمایشی با شماره‌های QA و بدون ارسال SMS واقعی
- CRM و دستیار کسب‌وکار
- خدمات، گزارش هفتگی و رزرو دستی
- تست‌های مربوط به دسترسی Inbox تا قبل از endpoint داشبورد

### مانع باقی‌مانده: CPU داشبورد

تست Inbox در `/api/overview` با 503 متوقف شد. لاگ Cloudflare علت را `exceededCpu` در سقف ۱۰ میلی‌ثانیه نشان داد؛ خطای Migration یا RLS نبود.

اقدام انجام‌شده:
- payload داشبورد سبک‌تر شد: گفتگوها ۴۰ به ۲۰، مشتریان ۵۰ به ۲۰ و درخواست‌ها ۳۰ به ۱۰.
- متن آخرین پیام برای پیش‌نمایش به ۵۰۰ کاراکتر محدود شد.
- رزولوشن Workspace و گزارش داشبورد در یک تراکنش RLS-scoped انجام می‌شود تا تعداد تراکنش‌های Hyperdrive کم شود.
- Cloudflare تنظیم `cpu_ms=50` را با خطای 100328 رد کرد؛ فعلاً سقف ۱۰ms را محدودیت سخت حساب در نظر می‌گیریم. هیچ ارتقای پلن یا تغییر Billing انجام نشده است.
- CI روی نسخه بهینه‌شده با SHA `27fe3e4f01517ab095fd17aea0338f9004ca454f` در حال اجراست:
  [Run 52614059546](https://github.com/afshinmohammadee-svg/telegram-bot-saas/actions/runs/52614059546)

اگر بهینه‌سازی payload و تراکنش کافی نباشد، باید endpoint بیشتر سبک شود یا با تأیید کاربر پلن Workers Paid تهیه شود.

### جداسازی تست AI از سهمیه

- تست AI قبلی به‌دلیل مصرف‌شدن سهمیه Preview با 429 شکست خورد.
- مسیر `/api/ai/test` اکنون فقط در Preview، فقط برای `internal_test` و فقط با هر دو هدر QA، امکان رزرو تست بدون ردشدن به‌خاطر سهمیه را دارد؛ usage و هزینه همچنان ثبت می‌شوند.
- مسیر واقعی پاسخ مشتری و Production این bypass را دریافت نمی‌کند.
- CI شامل این اصلاح و بررسی syntax/help runner جدید در Run زیر است و منتظر آزادشدن صف CI است:
  [Run 52615015885](https://github.com/afshinmohammadee-svg/telegram-bot-saas/actions/runs/52615015885)

### Runner اختصاصی rehearsal

- `scripts/db-migrate-main-rehearsal.mjs` اضافه شد.
- این runner فقط `DB_TARGET=production-rehearsal` و Neon branch دقیق `br-aged-sea-bhzgfpig` را می‌پذیرد و `neon.branch_id` را از خود دیتابیس کنترل می‌کند؛ اجرای آن روی Main/Production رد می‌شود.
- runner در CI از نظر syntax و help بررسی می‌شود. Migrationها روی کپی با Neon tools اجرا و جداگانه verify شدند؛ هنوز runner از طریق connection string روی CI اجرا نشده است.

### تست اجرا نشده

- تست ارسال واقعی پیام تلگرام همچنان عمداً غیرفعال است؛ مقصد آزمایشی مشخص و مجاز برای ارسال واقعی تعیین نشده است.
- هیچ SMS واقعی از تست CI ارسال نشده؛ OTP CI از شماره QA و bypass محدود به Preview استفاده می‌کند.
- CI متصل به دیتابیس Preview موجود است، نه شاخه کپی Production. تست RLS و Migration روی کپی جداگانه انجام شده است.

## موانع قبل از انتشار

1. اجرای CI جدید باید سبز شود؛ به‌خصوص تست Inbox بعد از بهینه‌سازی CPU.
2. اگر سقف ۱۰ms همچنان مانع بود، باید مسیر داشبورد بیشتر سبک شود یا کاربر ارتقای Cloudflare Workers Paid را تأیید کند.
3. باید runner اختصاصی Production ساخته و در حالت rehearsal روی کپی فعلی آزمایش شود. `scripts/db-migrate.mjs` فعلی فقط Preview را می‌پذیرد و نباید برای Main/Production استفاده شود.
4. باید برنامه Backup/Restore و Rollback برای Main نهایی و زمان‌بندی شود.
5. تست واقعی پیام‌رسان‌ها فقط با مقصد آزمایشی که کاربر مشخص و تأیید کند اجرا می‌شود.
6. پس از تأیید همه موارد، PR باید از Draft خارج و با تأیید صریح کاربر Merge شود؛ سپس Migration و Deploy Production در مراحل مستقل انجام شوند.

## مواردی که نباید انجام شوند

- اجرای مستقیم `scripts/db-migrate.mjs` روی Main یا Production.
- اجرای فایل‌های `db/production-rehearsal` روی Main قبل از بازبینی نهایی، Backup قابل‌بازیابی و تأیید جداگانه.
- Merge یا Deploy Production تا وقتی CPU 503 و runner Production حل نشده‌اند.
- ارسال پیام تلگرام یا SMS واقعی بدون مقصد آزمایشی تأییدشده.
- حذف داده‌های legacy یا توکن‌های رمز‌شده در حین مهاجرت.
