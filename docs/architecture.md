# معماری و وضعیت فنی تلگرام‌یار

> این سند بر اساس کد و محیط Preview در commit `58c435b6676dfd5ed9e6c2a4e4efbb1a1298243a` در تاریخ ۱۱ دسامبر ۲۰۲۶ بازبینی شده است. وضعیت قابلیت‌ها از نتیجه تست واقعی تفکیک شده است. گزارش کامل پذیرش مرحله صفر در `docs/stage-zero-audit-fa.md` قرار دارد.

## ۱. تعریف محصول

تلگرام‌یار یک SaaS چندمستاجری برای مدیریت ارتباط با مشتری، پاسخ‌گویی، فروش، پیگیری و عملیات روزمره کسب‌وکار است. هسته محصول مشترک است؛ نوع کسب‌وکار برای مرتبط‌کردن راه‌اندازی و اطلاعات زمینه‌ای دستیار استفاده می‌شود و به‌تنهایی به معنی محصول مستقل صنعتی نیست.

## ۲. معماری اجرا

- **Frontend:** React 18، Vite و TypeScript؛ ورودی رابط `src/main.tsx` و پنل کاربر `src/App.tsx`.
- **Backend:** Cloudflare Worker با ورودی `worker/index.ts`؛ منطق ربات‌های مدیریت مرکزی در `worker/central-management.ts`.
- **Static assets:** خروجی `dist` از طریق binding به نام `ASSETS`.
- **Database:** Neon PostgreSQL؛ اتصال Worker مستقیم به Neon با درایور `@neondatabase/serverless` و سکرت `DATABASE_URL` (رشته اتصال pooled)؛ binding به نام `HYPERDRIVE` فقط fallback است و با ست‌شدن سکرت استفاده نمی‌شود.
- **Authentication:** Better Auth؛ پیکربندی مشترک در `src/lib/auth-core.ts`.
- **AI:** Cloudflare Workers AI از طریق binding به نام `AI`.
- **کانال‌ها:** Telegram، Bale و Rubika دارای API اتصال و webhook پیام هستند. Instagram مسیر OAuth و webhook پیام مستقیم دارد و به تنظیمات Meta وابسته است.
- **انتشار جاری:** Cloudflare Preview؛ Vercel بخشی از مسیر انتشار جاری نیست.

## ۳. مرز محیط‌ها و تغییرات

| جزء | محیط مجاز توسعه | محیط محافظت‌شده |
|---|---|---|
| GitHub | `redesign/role-separated-panels` | `main` |
| Cloudflare | `telegram-bot-saas-cloudflare-preview` | `telegram-bot-saas` |
| Neon | پروژه `purple-tooth-24886188`، شاخه `br-twilight-field-bhaplln6` | Neon Main |

Preview URL: https://telegram-bot-saas-cloudflare-preview.afshinmohammadee.workers.dev

پیکربندی `wrangler.jsonc` مقدار `DEPLOY_ENV=preview`، bindingهای `HYPERDRIVE` و `AI` و ثبت Observability را فعال می‌کند. انتشار Production، ادغام PRها و هرگونه تغییر Neon Main فقط با تأیید صریح مالک پروژه مجاز است.

## ۴. احراز هویت، Workspace و نقش‌ها

- Better Auth نقش سراسری `super_admin` و `user` را مدیریت می‌کند.
- نقش‌های Workspace در `workspace_members` قرار دارند؛ از جمله `admin`، `operator` و `viewer`. اپراتور نقش سراسری حساب نیست.
- مالک واقعی با `workspaces.owner_user_id` مشخص می‌شود و Backend مالکیت و مجوز عملیات را بررسی می‌کند.
- دسترسی پیش‌فرض اپراتورهای بدون تنظیمات نسخه‌دار فقط خواندنی است. پاسخ، تخصیص، ویرایش CRM، سفارش و رزرو به مجوزهای صریح وابسته‌اند.
- تست احراز هویت‌شده Preview دسترسی مالک و اپراتور را بررسی می‌کند؛ اپراتور نمی‌تواند تنظیمات خصوصی AI، اتصال کانال، تیم، تنظیمات کسب‌وکار یا عملیات نوشتن غیرمجاز را انجام دهد.
- `accessibleWorkspace` یک Workspace پیش‌فرض را انتخاب می‌کند؛ اولویت با Workspace دارای ربات است. انتخاب صریح و یکپارچه میان چند Workspace هنوز در محصول کامل نیست.

## ۵. جداسازی داده و RLS

در Neon Preview:

- ۷۳ جدول در schema عمومی وجود دارد؛ RLS روی ۶۸ جدول فعال است.
- پنج جدول بدون RLS عبارت‌اند از `user`، `session`، `account`، `verification` و `schema_migrations`. چهار جدول Better Auth برای ورود و نشست سرورمحور باقی می‌مانند؛ جدول تاریخچه Migration نیز فقط برای ابزار استقرار است.
- Worker در تراکنش درخواست، context هویتی را تنظیم و به نقش `app_preview_runtime` با `BYPASSRLS=false` سوئیچ می‌کند.
- مجوزهای `SELECT`، `INSERT`، `UPDATE` و `DELETE` نقش Runtime روی `schema_migrations` لغو شده‌اند.
- تست‌های احراز هویت‌شده مالک/اپراتور و تست‌های API در Preview موفق‌اند؛ این نتیجه جایگزین تست جامع همه ترکیب‌های Workspace و همه مسیرهای عمومی/وب‌هوک نیست.

## ۶. دیتابیس و Migrationها

- Baseline مرجع Preview: `db/schema/preview-baseline-2026-12-09.sql`؛ این فایل schema-only است و روی دیتابیس موجود نباید دوباره اجرا شود.
- ابزار استاندارد Migration: `npm run db:migrate`؛ اجرای آن فقط برای Preview مجاز است. Runner از baseline ثبت‌شده، Migrationهای شماره‌دار ۰۰۱۱ به بعد، تراکنش و SHA-256 checksum استفاده می‌کند.
- فایل‌های تاریخی `0002` تا `0010` و پوشه تاریخ‌دار `migrations/` برای ممیزی نگه‌داری شده‌اند و توسط runner جدید replay نمی‌شوند.
- در Neon Preview، baseline و Migrationهای `0011` تا `0019` ثبت شده‌اند. Migrationهای `0017` تا `0019` شامل هم‌ترازی نوع فرستنده پیام قدیمی، محدودسازی مجوز پیش‌فرض اپراتور و لغو دسترسی Runtime به جدول تاریخچه Migration هستند.
- آخرین اجرای CI اعتبارسنجی runner را انجام داده است؛ هیچ Migrationی روی Neon Main یا Production اجرا نشده است.

جزئیات و دستورهای مجاز در `docs/database-migrations.md` ثبت شده‌اند.

## ۷. اشتراک، قابلیت‌ها و سهمیه‌ها

Worker از تابع `app_get_workspace_entitlements` برای دریافت `license_plans.features` و سقف‌های `max_bots`، `max_menus` و `max_visitors` استفاده می‌کند. کنترل‌های اجرایی مشاهده‌شده شامل قابلیت‌های کانال، `aiReplies`، سفارش‌ها، ساخت ربات و تعداد منو است.

**محدودیت مهم:** داده‌های `plan_entitlements` در مسیر runtime خوانده نمی‌شوند. در Preview، پلن آزمایشی ۱۲ ردیف entitlement دارد، ولی پلن شش‌ماهه هیچ ردیف entitlement ندارد. همچنین قابلیت Instagram در JSON پلن آزمایشی فعال است، درحالی‌که entitlement ساختاریافته `channels.instagram` غیرفعال است. پلن شش‌ماهه با کد `-----` ثبت شده و تنها قیمت فعال مشاهده‌شده، یک‌باره و به مبلغ ۱۰٬۰۰۰٬۰۰۰ ریال است.

سهمیه‌های `ai_replies_daily`، `ai_replies_monthly`، `ai_requests_per_minute`، محدودیت نویسه ورودی/خروجی AI، `orders_monthly`، `operator_seats` و `max_visitors` در داده‌های entitlement وجود دارند، اما enforcement متناظر آن‌ها در Worker فعلی مشاهده نشد. پرچم `autoReplies` نیز در تنظیم پلن وجود دارد، اما کنترل اجرایی مستقل آن در مسیر پاسخ‌گویی دیده نشد. این موارد مانع تأیید تجاری‌سازی و دریافت وجه بر مبنای سهمیه‌های ادعاشده هستند و باید پیش از Production تعیین تکلیف شوند.

## ۸. وضعیت قابلیت‌ها

| حوزه | وضعیت کد | شواهد تست / محدودیت |
|---|---|---|
| ورود و نشست | Better Auth در Worker | Smoke Test مسیرهای بدون نشست را رد می‌کند؛ تست احراز هویت‌شده مالک/اپراتور موفق |
| Workspace و نقش‌ها | مالک، admin، operator و viewer | تست مجوزهای مالک/اپراتور موفق؛ انتخاب چند Workspace کامل نیست |
| Telegram | اتصال، webhook پیام، Inbox و پاسخ قدیمی | یک پاسخ زنده به گفت‌وگوی آزمایشی مالک ارسال و توسط مالک دریافت شد |
| Bale و Rubika | اتصال، reconnect و webhook پیام | در DB هرکدام یک حساب active و بدون last_error؛ ارسال زنده جدید انجام نشده |
| Instagram | OAuth و webhook پیام مستقیم | در Preview حساب active وجود ندارد؛ تست OAuth/ارسال زنده انجام نشده |
| کامنت شبکه‌های اجتماعی | در مسیر webhook فعلی مشاهده نشد | webhook اینستاگرام فقط رویدادهای messaging را می‌خواند؛ مسیر مستقل comment reply وجود ندارد |
| Inbox | گفتگوهای کانال و legacy Telegram، پاسخ، تخصیص و وضعیت ارسال | تست مجوزهای Inbox موفق؛ ارسال زنده فقط Telegram تأیید شده |
| دستیار و دانش کسب‌وکار | retrieval اطلاعات ذخیره‌شده، قواعد پاسخ، confidence و fallback | ۴۵ تست deterministic موفق؛ این تست‌ها به‌تنهایی تست زنده مدل نیستند |
| Workers AI | binding و مدل‌های Llama/Qwen، ثبت مصرف token | دو model request در شمارنده روزانه Workspace آزمایشی ثبت شده؛ اجرای CI اخیر از self-test استفاده کرده و فراخوانی مدل را انجام نداده است |
| CRM، سفارش و رزرو | API و کنترل مجوز Workspace | تست دسترسی و منع نوشتن اپراتور موفق |
| فروشگاه و پرتال مشتری | مسیرهای عمومی و APIهای درخواست/سفارش | Smoke Test و تست‌های داده کسب‌وکار؛ تست جامع پرداخت/تراکنش مالی در این مرحله انجام نشده |
| Super Admin و اشتراک | API کاربران، پلن‌ها، اشتراک و audit | endpointهای محافظت‌شده در Smoke Test؛ ماتریس entitlement نیازمند تکمیل |

### مرز پشتیبانی پیام و کامنت

وجود migration تاریخی با نام `0009_group_comment_auto_replies.sql` اثبات نمی‌کند که پردازش کامنت در Worker فعلی فعال است. در کد جاری، webhook اینستاگرام `entry.messaging` را پردازش می‌کند و subscription Meta برای `messages,messaging_postbacks` است؛ رویداد کامنت یا پاسخ به کامنت مشاهده نشد. وب‌هوک Telegram/Bale/Rubika نیز بر پیام و callback متمرکز است.

## ۹. کنترل کیفیت و سلامت Preview

آخرین اجرای Push روی commit کد `58c435b6676dfd5ed9e6c2a4e4efbb1a1298243a`:

- GitHub Actions run: https://github.com/afshinmohammadee-svg/telegram-bot-saas/actions/runs/48823228530
- PR validation run: https://github.com/afshinmohammadee-svg/telegram-bot-saas/actions/runs/48823237830
- npm install، اعتبارسنجی Migration runner، `npm run build` و `wrangler deploy --dry-run`: موفق
- Deploy Preview روی Cloudflare: موفق
- Smoke Test: موفق
- Business Assistant self-test: ۴۵ از ۴۵ موفق
- Inbox permissions test: موفق؛ بدون تغییر پیام یا رکورد مشتری
- Telegram test: اجرای مجدد به‌دلیل وجود پیام idempotent قبلی با وضعیت `sent` از ارسال دوباره خودداری کرد.
- Cloudflare Observability: سه رخداد Error در ۲۴ ساعت منتهی به Deploy ثبت شده بود که همگی قبل از Deploy اخیر بودند؛ از زمان Deploy تا زمان ممیزی رخداد Error جدیدی ثبت نشد.

## ۱۰. تصمیم‌های باز و اولویت ادامه

1. **P1 ـ entitlement و تجاری‌سازی:** منبع حقیقت پلن‌ها (JSON features یا plan_entitlements)، تناقض Instagram، کد پلن شش‌ماهه و سهمیه‌های قابل فروش باید یکپارچه و تست شوند.
2. **P2 ـ کانال‌ها:** ارسال/دریافت زنده Bale و Rubika و اتصال OAuth/وب‌هوک Instagram با حساب آزمایشی مجاز جداگانه تست شود.
3. **P2 ـ کامنت‌ها:** دامنه پشتیبانی کامنت برای هر پلتفرم مشخص و در صورت نیاز پیاده‌سازی شود؛ فعلاً نباید به‌عنوان قابلیت موجود معرفی شود.
4. **P2 ـ AI:** یک تست زنده کنترل‌شده Workers AI با ثبت مصرف و هزینه انجام شود؛ self-test فعلی جای آن را نمی‌گیرد.
5. **P2 ـ چند Workspace:** طراحی و پیاده‌سازی انتخاب Workspace برای حساب‌های چندعضوی/چندمالک تعیین تکلیف شود.

## ۱۱. وضعیت پذیرش مرحله صفر

**مرحله صفر ـ ممیزی و تثبیت پایه: تکمیل شد.** شاخه و HEAD مشخص، Preview و اتصال Neon بررسی، CI/Build/Smoke و تست‌های احراز هویت‌شده اجرا، جداسازی داده و مجوزهای مالک/اپراتور بررسی و یافته‌های باقیمانده با شدت و شواهد ثبت شدند.

تکمیل مرحله صفر به معنی آماده‌بودن Production یا رفع تمام قابلیت‌های تجاری نیست. موارد P1/P2 بالا باید در مراحل بعدی رسیدگی شوند. تا تأیید صریح مالک، Production، Neon Main و ادغام PRها خارج از محدوده باقی می‌مانند.
