# آمادگی انتشار Production

آخرین بررسی: ۳۰ دسامبر ۲۰۲۶

## وضعیت فعلی

<badge>BLOCKED — هنوز آماده انتشار نیست</badge>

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
- CI جدید پس از این تغییر با SHA `4e3b9762f7b10289f05d793382a39869b0ef9fee` در صف اجرا ثبت شد:
  [Run 52613384325](https://github.com/afshinmohammadee-svg/telegram-bot-saas/actions/runs/52613384325)

Cloudflare API تأیید کرد که حساب فعلی روی Free است و تنظیم `cpu_ms` برای آن پشتیبانی نمی‌شود (خطای 100328). هیچ ارتقای پلن یا تغییر Billing انجام نشده است. اگر بهینه‌سازی payload کافی نباشد، باید endpoint سبک‌تر شود یا با تأیید کاربر پلن Workers Paid تهیه شود.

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
