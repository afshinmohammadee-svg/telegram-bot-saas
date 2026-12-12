# گزارش پذیرش مرحله صفر تلگرام‌یار

- تاریخ بررسی: ۱۱ دسامبر ۲۰۲۶
- مخزن: `afshinmohammadee-svg/telegram-bot-saas`
- شاخه مجاز: `redesign/role-separated-panels`
- commit کد بررسی‌شده: `58c435b6676dfd5ed9e6c2a4e4efbb1a1298243a`
- محیط: Cloudflare Preview + Neon Preview
- وضعیت: **مرحله صفر تکمیل شد؛ موارد P1/P2 برای مراحل بعد ثبت شده‌اند.**

این گزارش وضعیت مشاهده‌شده و آزمون‌شده را از قابلیت‌های صرفاً موجود در کد جدا می‌کند. تکمیل ممیزی به معنی تأیید Production یا رفع تمام شکاف‌های تجاری نیست.

## ۱. محدوده و مرز ایمنی

- هیچ تغییری روی شاخه `main`، Worker Production یا Neon Main انجام نشد.
- هیچ PR ادغام نشد.
- Migrationهای 0017، 0018 و 0019 فقط روی Neon Preview اعمال شدند.
- ارسال زنده پیام فقط به گفت‌وگوی آزمایشی مالک انجام شد؛ مالک دریافت آن را تأیید کرد. CIهای بعدی با همان کلید idempotency ارسال مجدد نکردند.
- اجرای تست Inbox هیچ پیام یا رکورد مشتری را تغییر نداد.

## ۲. شاخه، Preview و CI

### GitHub

- شاخه: `redesign/role-separated-panels`
- commit کد مورد ممیزی: `58c435b6676dfd5ed9e6c2a4e4efbb1a1298243a`
- PR شماره ۱۰: باز و Draft؛ ادغام نشده.
- PR شماره ۱۱: باز و Draft؛ ادغام نشده.
- اجرای Push: [Actions run 48823228530](https://github.com/afshinmohammadee-svg/telegram-bot-saas/actions/runs/48823228530) — موفق.
- اجرای PR: [Actions run 48823237830](https://github.com/afshinmohammadee-svg/telegram-bot-saas/actions/runs/48823237830) — موفق.

### Cloudflare Preview

- Worker: `telegram-bot-saas-cloudflare-preview`
- URL: https://telegram-bot-saas-cloudflare-preview.afshinmohammadee.workers.dev
- `DEPLOY_ENV=preview`
- اتصال Neon از Hyperdrive با binding `HYPERDRIVE`
- Workers AI با binding `AI`
- Observability و ذخیره invocation logs فعال است.

### مراحل موفق CI

1. نصب وابستگی‌ها
2. اعتبارسنجی syntax و help مربوط به Migration runner
3. `npm run build` (TypeScript + Vite)
4. `wrangler deploy --dry-run`
5. استقرار Preview
6. Smoke Test صفحه SPA، نشست، endpointهای محافظت‌شده، APIهای Workspace، AI، webhook و مسیر ناشناخته
7. تست احراز هویت‌شده Business Assistant: **۴۵/۴۵**
8. تست مجوزهای Inbox برای مالک و اپراتور: موفق
9. تست idempotent ارسال تلگرام: پیام قبلی با وضعیت `sent` پیدا شد و ارسال مجدد انجام نشد.

**تفسیر تست AI:** ۴۵ تست Business Assistant از نوع self-test قطعی هستند و با `selfTest=true` اجرا می‌شوند؛ این مجموعه به‌تنهایی اثبات‌کننده دسترسی زنده به مدل نیست. در جدول مصرف روزانه Workspace آزمایشی، برای ۱۱ دسامبر دو درخواست مدل و token usage ثبت شده است، اما CI اخیر فراخوانی مدل انجام نداده است.

## ۳. سلامت Runtime

Cloudflare Observability برای Worker Preview بررسی شد:

- در بازه ۲۴ ساعت منتهی به Deploy اخیر، سه رویداد Error دیده شد؛ دو رویداد HTTP متناظر با یک درخواست Inbox و یک خطای قدیمی قید `messages_sender_type_check` بودند.
- این رویدادها پیش از Deploy commit بررسی‌شده ثبت شده بودند.
- از زمان Deploy موفق در ۱۱ دسامبر ساعت 16:17:20 UTC تا زمان بررسی، تعداد Errorهای ثبت‌شده **صفر** بود.

این نتیجه فقط بازه و Worker Preview فوق را پوشش می‌دهد؛ تضمین نبود خطا در آینده نیست.

## ۴. Neon Preview و جداسازی داده

- Neon project: `purple-tooth-24886188`
- Neon branch: `br-twilight-field-bhaplln6`
- Database: `telegram_saas`
- جدول‌های public: ۷۳
- جدول‌های دارای RLS: ۶۸
- جدول‌های بدون RLS: پنج مورد
  - `user`
  - `session`
  - `account`
  - `verification`
  - `schema_migrations`

چهار جدول Better Auth برای ورود و نشست سرورمحور خارج از RLS هستند. جدول `schema_migrations` متعلق به ابزار استقرار است. روی نقش `app_preview_runtime` هر چهار مجوز SELECT، INSERT، UPDATE و DELETE برای این جدول لغو و با query دیتابیس تأیید شد.

تست احراز هویت‌شده مالک/اپراتور و سیاست‌های API نشان دادند:
- مالک به عملیات مجاز Workspace دسترسی دارد.
- اپراتور بدون مجوز نسخه‌دار فقط خواندنی است.
- اپراتور نمی‌تواند تنظیمات خصوصی AI، اتصال کانال، تیم، اطلاعات کسب‌وکار یا عملیات نوشتن غیرمجاز را انجام دهد.
- دسترسی CRM، سفارش و رزرو برای اپراتور مطابق مجوزها کنترل می‌شود.
- مسیرهای مدیریتی و عملیات تغییر پلن برای نقش غیرمجاز رد می‌شوند.

این تست‌ها مجموعه سناریوهای موجود در `scripts/test-preview-inbox.mjs` را پوشش می‌دهند؛ همه ترکیب‌های ممکن از چند Workspace و همه endpointها به‌صورت exhaustive آزمایش نشده‌اند.

## ۵. Migrationها

تاریخچه Preview شامل baseline و نسخه‌های شماره‌دار 0011 تا 0019 است. نسخه‌های 0017 تا 0019:

| نسخه | هدف | وضعیت |
|---|---|---|
| 0017 | هم‌ترازی sender type پیام legacy با قید دیتابیس و RLS | فقط Preview؛ ثبت و تأیید شد |
| 0018 | پیش‌فرض فقط‌خواندنی برای اپراتورهای فاقد permission version | فقط Preview؛ ثبت و تأیید شد |
| 0019 | لغو تمام مجوزهای Runtime روی `schema_migrations` | فقط Preview؛ ثبت و تأیید شد |

Runner جدید فقط Migrationهای 0011 به بعد را اجرا می‌کند. فایل‌های تاریخی 0002 تا 0010 و پوشه `migrations/` برای audit حفظ شده‌اند و replay نمی‌شوند. Baseline فایل schema-only است و روی دیتابیس موجود نباید دوباره اجرا شود.

## ۶. ماتریس قابلیت‌ها

| حوزه | وضعیت مشاهده‌شده | سطح تأیید |
|---|---|---|
| Auth و نشست | Better Auth در Worker | Smoke + تست احراز هویت‌شده |
| Workspace و نقش‌ها | مالک، admin، operator، viewer | تست مالک/اپراتور |
| Telegram | اتصال، webhook پیام، Inbox و پاسخ legacy | یک پاسخ زنده؛ دریافت توسط مالک تأیید شد |
| Bale | اتصال و webhook پیام | یک حساب active بدون last_error؛ ارسال زنده جدید تست نشده |
| Rubika | اتصال و webhook پیام | یک حساب active بدون last_error؛ ارسال زنده جدید تست نشده |
| Instagram | OAuth و webhook پیام مستقیم | حساب active در Preview وجود ندارد؛ اتصال زنده تست نشده |
| کامنت‌ها | handler مستقل در Worker فعلی مشاهده نشد | موجود فرض نشود |
| Inbox | فهرست، تاریخچه، پاسخ، تخصیص و وضعیت ارسال | تست مجوز موفق؛ ارسال زنده فقط Telegram |
| Business Assistant | retrieval، داده‌های صنفی، قیمت، confidence و fallback | self-test، ۴۵/۴۵ |
| Workers AI | Cloudflare AI binding، مدل‌های Llama/Qwen و ثبت token usage | مسیر کد و مصرف ثبت‌شده؛ live test در CI اخیر انجام نشد |
| CRM | خواندن/نوشتن با مجوز Workspace | تست API و منع نوشتن اپراتور |
| سفارش و رزرو | API و مجوزهای Workspace | تست API و منع نوشتن اپراتور |
| Storefront و customer portal | مسیرهای عمومی و احراز مشتری | بخشی از Smoke/API tests؛ پرداخت واقعی تست نشده |
| Super Admin | کاربران، پلن‌ها، اشتراک، audit و گزارش | مسیرهای محافظت‌شده در Smoke Test |

### وضعیت کانال‌ها در دیتابیس Preview

| کانال | حساب active | حساب دارای last_error |
|---|---:|---:|
| Telegram | ۲ | ۰ |
| Bale | ۱ | ۰ |
| Rubika | ۱ | ۰ |
| Instagram | ۰ | ۰ |

وضعیت `active` و نبود `last_error`، وضعیت ذخیره‌شده در دیتابیس است و به‌تنهایی جایگزین ارسال/دریافت زنده از ارائه‌دهنده نیست. مسیر reconnect برای Telegram، Bale و Rubika در API وجود دارد.

### مرز قابلیت کامنت

در Worker فعلی، handler اینستاگرام `entry.messaging` را پردازش می‌کند و Meta برای `messages,messaging_postbacks` subscribe می‌شود. پردازش `comments` یا پاسخ به کامنت مشاهده نشد. handler کانال‌های Telegram/Bale/Rubika نیز بر پیام و callback متمرکز است. وجود Migration تاریخی `0009_group_comment_auto_replies.sql` به معنی فعال بودن این قابلیت در Worker جاری نیست.

## ۷. یافته‌های باز و اولویت‌بندی

### P1 — یکپارچگی پلن و سهمیه‌ها (مانع تجاری‌سازی)

شواهد Neon Preview:
- فقط دو پلن active وجود دارد: `trial-3d` و پلن شش‌ماهه با code برابر `-----`.
- پلن شش‌ماهه هیچ ردیف `plan_entitlements` ندارد.
- پلن آزمایشی ۱۲ ردیف entitlement دارد؛ در همان پلن، JSON ویژگی‌ها `channels.instagram=true` ولی entitlement ساختاریافته `channels.instagram=false` است.
- تنها قیمت فعال مشاهده‌شده، قیمت یک‌باره ۱۰٬۰۰۰٬۰۰۰ ریال برای پلن شش‌ماهه است.
- تابع `app_get_workspace_entitlements` و Worker، `license_plans.features` و سقف‌های سه‌گانه را می‌خوانند؛ `plan_entitlements` در مسیر runtime خوانده نمی‌شود.
- کلیدهای `ai_replies_daily`، `ai_replies_monthly`، `ai_requests_per_minute`، `ai_input_characters_max`، `ai_output_characters_max`، `orders_monthly` و `operator_seats` در داده وجود دارند، اما در Worker enforcement متناظر ندارند.
- `max_visitors` در تنظیم و نمایش پلن موجود است، اما کنترل اجرایی آن در Worker مشاهده نشد.
- پرچم `autoReplies` در داده پلن ذخیره می‌شود، اما gate مستقل آن در runtime مشاهده نشد.

**اقدام لازم:** پیش از تجاری‌سازی باید یک منبع حقیقت برای entitlement انتخاب، داده دو پلن اصلاح، و quota enforcement همراه تست‌های مرزی پیاده‌سازی شود. مقادیر یا رفتارهای تجاری نباید بدون تصمیم مالک حدس زده شوند.

### P2 — اتصال زنده پیام‌رسان‌ها

Bale و Rubika در دیتابیس Preview active هستند، اما ارسال زنده جدید تأیید نشده است. Instagram حساب متصل ندارد و به Meta App credentials و مجوزهای Meta وابسته است. برای بستن این مورد، حساب‌های آزمایشی مجاز و تست ارسال/دریافت جداگانه لازم است.

### P2 — کامنت‌ها

کامنت و پاسخ به کامنت در Worker فعلی پیاده‌سازی‌شده/تأییدشده نیست. محدوده هر پلتفرم و مجوزهای API باید پیش از پیاده‌سازی مشخص شود.

### P2 — تست زنده مدل AI

CI فعلی self-test است. یک تست کنترل‌شده Workers AI با ورودی آزمایشی، بررسی پاسخ، ثبت token usage و بررسی هزینه باید جداگانه انجام شود.

### P2 — انتخاب Workspace

Resolver یک Workspace پیش‌فرض را انتخاب می‌کند؛ برای حساب‌های چند Workspace، انتخاب صریح در همه APIها و UI هنوز یکپارچه نیست.

## ۸. اصلاحات انجام‌شده در مرحله صفر

- اصلاح ثبت پاسخ legacy Telegram با sender type سازگار با constraint دیتابیس.
- اصلاح persistence شناسه پیام Telegram پس از موفقیت provider برای جلوگیری از retry تکراری.
- اصلاح مجوزهای RLS و trigger پیام legacy در Migration 0017.
- اصلاح پیش‌فرض اپراتورهای قدیمی به حالت read-only در Migration 0018.
- لغو دسترسی Runtime به جدول تاریخچه Migration در Migration 0019.
- اصلاح خواندن `fallback_behavior` و `confidence_threshold` در webhookهای کانال و Instagram.
- گسترش تست‌های owner/operator برای APIهای مدیریتی و نوشتن.
- به‌روزرسانی اسناد معماری و Migration.

## ۹. معیار پذیرش مرحله صفر

| معیار نقشه راه | نتیجه |
|---|---|
| branch و HEAD دقیق مشخص | انجام شد |
| Preview Worker و URL از منبع معتبر بررسی | انجام شد |
| اتصال Neon Preview بررسی | انجام شد |
| CI، Build، dry-run و Smoke Test | موفق |
| تست‌های احراز هویت‌شده مالک/اپراتور | موفق |
| جداسازی Workspace و RLS بررسی | انجام شد؛ دامنه exhaustive نیست |
| Migrationها و وضعیت Preview بررسی | انجام شد |
| قابلیت موجود از قابلیت تست‌شده تفکیک شد | انجام شد |
| ایرادها با شدت، مسیر کد و شواهد ثبت شدند | انجام شد |
| تصمیم‌های باز برای مراحل بعد ثبت شدند | انجام شد |

## ۱۰. تصمیم نهایی

**مرحله صفر تکمیل و بسته شد.** خروجی این مرحله، baseline فنی و امنیتی Preview، اصلاحات تثبیت‌کننده، وضعیت تست قابل ردیابی و فهرست اولویت‌دار ریسک‌های باقی‌مانده است.

بستن مرحله صفر به معنی Production-ready بودن نیست. مهم‌ترین مانع قبل از تجاری‌سازی، P1 یکپارچگی و enforcement پلن‌ها و سهمیه‌هاست. موارد P2 نیز باید در مراحل مرتبط نقشه راه پیگیری شوند.

تا تأیید صریح مالک، Production، Neon Main و ادغام PRهای ۱۰ و ۱۱ خارج از محدوده باقی می‌مانند.
