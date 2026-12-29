# فایل وضعیت فعلی تلگرام‌یار
## تاریخ: ۲۹ دسامبر ۲۰۲۶

این فایل snapshot اجرایی است و باید با هر تغییر معنادار در CI، Preview یا وضعیت قابلیت‌ها به‌روزرسانی شود. «کدنویسی شده»، «Build شده»، «Deploy شده» و «در سناریوی واقعی تأیید شده» وضعیت‌های متفاوت‌اند.

## خلاصه مدیریتی

**لینک عمومی Hirapp Preview:** https://hirapp.loc.cc/s/preview-beauty-qa-69332542  
مسیر عمومی الزامی `/s/{business-slug}` است؛ ریشه دامنه لینک رزرو سالن نیست. Vercel برای این پروژه استفاده نمی‌شود. جزئیات و قواعد دائمی: [docs/operating-rules-fa.md](operating-rules-fa.md).

**وضعیت کل بسته رزرو: هنوز آماده تست واقعی مشتری نیست.**

- Build و Deploy روی Cloudflare Preview موفق.
- Smoke Test پایه موفق.
- تست پذیرش رزرو عمومی در آخرین CI ناموفق.
- آخرین شکست در ذخیره/بازگشت روش تأیید بیعانه رخ داده است: مقدار مورد انتظار `deposit` بوده ولی پاسخ واقعی `manual` برگشته است.
- تقویم شمسی، چندانتخابی بودن خدمات در UI، تم‌های صنفی و مسیر زنده ربات هنوز تأیید نهایی نشده‌اند.

## مخزن و محیط

| مورد | مقدار |
|---|---|
| Repository | `afshinmohammadee-svg/telegram-bot-saas` |
| Branch | `redesign/role-separated-panels` |
| HEAD مبنای گزارش | `ace9cbe721c3eb9c8b432b223b662385e51ffe26` |
| PR | #10، باز، Draft، Merge نشده |
| Preview Worker | `telegram-bot-saas-cloudflare-preview` |
| Preview URL قابل ارائه | https://hirapp.loc.cc |
| Neon Preview project | `purple-tooth-24886188` |
| Neon Preview branch | `br-twilight-field-bhaplln6` |
| Database | `telegram_saas` |

## آخرین CI بررسی‌شده

- Workflow run: `52079007901`
- Build: موفق
- Migration runner validation: موفق
- Wrangler dry-run: موفق
- Cloudflare Preview deploy: موفق
- Smoke Test: موفق
- Public salon booking acceptance: ناموفق
- خطا: `scripts/test-preview-booking.mjs:267`
- Expected: `confirmation_mode = deposit`
- Actual: `confirmation_mode = manual`

نتیجه: مسیر OTP و ایجاد رزرو به مرحله‌ای رسیده که درخواست بیعانه‌دار ساخته می‌شود، اما روش تأیید در پاسخ با سیاستی که آزمون تنظیم کرده همخوان نیست. آزمون ثبت رسید، تأیید مالک و تبدیل رزرو به `confirmed` در این اجرا تأیید نشده است.

## قابلیت‌ها

| قابلیت | وضعیت |
|---|---|
| Build و Deploy Preview | موفق |
| Smoke Test پایه | موفق |
| OTP آزمایشی Preview بدون SMS بیرونی | از مرحله آن عبور کرده |
| رزرو تک‌خدمتی | در QA ثبت شده؛ پذیرش کامل سبز نیست |
| API رزرو چندخدمتی | در QA تا بررسی دو خدمت و snapshot پیش رفته |
| انتخاب چند خدمت در رابط عمومی | تأییدنشده |
| زمان‌های آزاد | در سناریوی QA پاسخ داده؛ پوشش کامل تأییدنشده |
| موتور ظرفیت تقویم مدیریتی | در CI مدیریتی قبلی پذیرفته شده |
| جلوگیری از رزرو هم‌زمان در مسیر عمومی | نیازمند اجرای سبز کامل |
| بیعانه و تأیید دستی مالک | ناموفق/تأییدنشده |
| تقویم شمسی عمومی | کد تغییر کرده؛ پذیرش بصری/E2E تأییدنشده |
| تم صنفی | اتصال `templateKey` در کد؛ تأیید بصری نشده |
| هدایت intent رزرو از ربات به storefront | کدنویسی شده؛ تست کنترل‌شده کانال انجام نشده |
| جریان کامل مالک و مشتری | تأییدنشده |

## تغییرات ثبت‌شده در کد تا HEAD مبنا

1. مسیر intent رزرو در ربات به storefront همان Workspace هدایت می‌شود تا مشتری خدمات، زمان آزاد و درخواست رزرو را در صفحه رزرو انتخاب کند.
2. OTP آزمایشی Preview برای تست بدون اتصال سرویس پیامک بیرونی فعال شده است؛ این bypass فقط برای Preview در نظر گرفته شده است.
3. parser اسکریپت تست curl اصلاح شده است.
4. اجرای تست تغییردهنده رزرو به push شاخه مجاز محدود شده تا دو اجرای هم‌زمان روی یک Workspace تستی رخ ندهد.
5. پاک‌سازی رزروهای synthetic و بازیابی داده اولیه در اسکریپت تقویت شده است.
6. کلاس تم صنفی با `templateKey` به صفحه عمومی storefront متصل شده است.

## موارد باز با اولویت

### P0
- رفع mismatch بین `confirmationMode` تنظیم‌شده و `confirmation_mode` برگشتی از API.
- تست کامل بیعانه ثابت: رزرو، کد پیگیری، ثبت رسید، تأیید مالک، ثبت reviewer و timestamp و تبدیل به `confirmed`.
- بررسی پاک‌سازی QA؛ آخرین بررسی دیتابیس چند رزرو synthetic با وضعیت `requested` را نشان داده بود. قبل از تست بعدی وضعیت داده‌ها دوباره بررسی شود.
- تست UI چندانتخابی خدمات و ارسال `itemIds`.
- تأیید تقویم شمسی و تبدیل تاریخ/timezone.
- آزمون زمان‌های آزاد، ظرفیت و جلوگیری از تداخل.

### P1
- تست بصری تم‌های چند صنف.
- تست جریان مالک از پنل و مشاهده رزرو در تقویم/CRM.
- تست کنترل‌شده مسیر رزرو از پیام‌رسان؛ بدون ارسال پیام واقعی ناخواسته.
- رفع پیام خطای عمومی و تبدیل آن به خطای دقیق متناسب با علت API.

## معیار آمادگی تست واقعی

- [ ] CI رزرو عمومی سبز شود.
- [ ] OTP Preview بدون SMS بیرونی موفق باشد.
- [ ] مشتری بتواند چند خدمت انتخاب کند.
- [ ] تقویم شمسی و تاریخ انتخاب‌شده درست باشند.
- [ ] زمان‌های آزاد درست و قابل انتخاب باشند.
- [ ] ثبت رزرو و جلوگیری از رزرو تکراری موفق باشد.
- [ ] بیعانه و تأیید مالک end-to-end موفق باشد.
- [ ] مالک و مشتری هر دو وضعیت یکسان و درست ببینند.
- [ ] داده و تنظیمات QA پس از تست بازیابی شوند.
- [ ] مسیر ربات در Preview کنترل‌شده تأیید شود.

## Guardrails

- فقط `redesign/role-separated-panels`.
- فقط Cloudflare Preview و Neon Preview.
- Production، `main` و Neon Main دست‌نخورده بمانند.
- PR #10 باز و Merge نشده بماند مگر با دستور صریح.
- هیچ پیام واقعی به مشتری ارسال نشود.
- داده واقعی حذف نشود؛ فقط داده مصنوعی QA با تشخیص قطعی و پس از بررسی پاک‌سازی شود.

## پیوندهای مرجع

- [ROADMAP.md](../ROADMAP.md)
- [PR #10](https://github.com/afshinmohammadee-svg/telegram-bot-saas/pull/10)
- [Preview Worker](https://telegram-bot-saas-cloudflare-preview.afshinmohammadee.workers.dev/)
- [CI run 52079007901](https://github.com/afshinmohammadee-svg/telegram-bot-saas/actions/runs/52079007901)


## الحاقیه وضعیت CI ـ ۲۷ دسامبر ۲۰۲۶، پس از اصلاح تست قیمت

- HEAD کد تست اصلاح‌شده: `e59517e9c7e9ffcf6eb739dd35c42b509f02efd1`.
- اجرای قبلی روی HEAD `cab53325b17ec49a519eeb31bdbdf4fc0b9e593c` با وجود عبور موفق آزمون رزرو عمومی، در تست قیمت از مبلغ شکست خورد.
- خطای دقیق: `The isolated Preview pricing fixture qa-haircut is missing.` در `scripts/test-preview-service-pricing.mjs:61`.
- علت: آزمون پس از انتخاب Workspace مالک واقعی، همچنان شناسه ثابت `qa-haircut` را فرض می‌کرد؛ آن Workspace لزوماً این fixture را ندارد.
- اصلاح ثبت‌شده در HEAD جدید: تست یک خدمت موجود با قیمت پایه مثبت را از همان Workspace Preview انتخاب می‌کند، شناسه واقعی آن را در کاتالوگ عمومی بررسی می‌کند و در بلوک `finally` داده اولیه را بازیابی می‌کند.
- نتیجه اجرای CI برای HEAD جدید هنوز باید بررسی شود؛ این اصلاح به‌تنهایی به معنی سبز شدن CI نیست.
- در اجرای قبلی، تست رزرو عمومی شامل چندخدمتی، جلوگیری از رزرو تکراری، persistence تنظیم بیعانه و تاریخچه مشتری موفق شد؛ `smsSent=false` و `externalNotifications=false`.
- با وجود موفقیت آن بخش، چرخه کامل ثبت رسید بیعانه تا تأیید مالک و وضعیت نهایی `confirmed` هنوز به‌طور مستقل اثبات نشده است.
- وضعیت کلی بسته رزرو همچنان «آماده تست واقعی مشتری نیست» تا CI کامل و موارد P0 تأیید شوند.

پیوندها: [Commit اصلاح تست](https://github.com/afshinmohammadee-svg/telegram-bot-saas/commit/e59517e9c7e9ffcf6eb739dd35c42b509f02efd1) · [CI قبلی](https://github.com/afshinmohammadee-svg/telegram-bot-saas/actions/runs/52141774894)


## الحاقیه دوم CI ـ اصلاح دو شکست مستقل تست‌های Preview، ۲۷ دسامبر ۲۰۲۶

- اجرای push قبلی `52143653089` روی commit `b947a19...` پس از عبور تست رزرو عمومی در تست قیمت از مبلغ شکست خورد: Workspace انتخاب‌شده هیچ خدمت قیمت‌دار نداشت و تست به وجود fixture قبلی وابسته بود.
- اجرای PR قبلی `52143659739` در تست Business Assistant شکست خورد: درخواست `/api/ai/test` با شناسه ثابت Workspace پاسخ `403` گرفت.
- اصلاح اول: تست قیمت اکنون خدمت قیمت‌دار موجود را ترجیح می‌دهد و اگر کاتالوگ خالی باشد، fixture مصنوعی `qa-price-from-acceptance` را فقط برای مدت آزمون می‌سازد؛ در `finally` داده اولیه را بازمی‌گرداند.
- اصلاح دوم: تست Business Assistant اکنون Workspace مالک دارای bot را از `/api/workspaces` resolve می‌کند و همان cookie انتخاب Workspace را در endpoint تست، خواندن تنظیمات و خواندن مجدد usage/cost به کار می‌برد؛ شناسه ثابت قبلی حذف شده است.
- آخرین commit اسکریپت‌ها: `450e7fa8f3606a1e5fb6fbc18039bebfd0656771`.
- CI push و PR برای این commit در زمان ثبت این الحاقیه در صف/انتظار اجرا هستند؛ نتیجه هنوز تأیید نشده است.
- هشدار CSS `Unexpected @media` و هشدار chunk بزرگ در لاگ build دیده شده‌اند، اما علت شکست دو اجرای بررسی‌شده نبوده‌اند؛ جداگانه باید رفع/بازبینی شوند.
- هیچ ادعایی درباره آمادگی تست واقعی مشتری مطرح نمی‌شود تا CI کامل و پذیرش‌های P0 سبز شوند.


---

## وضعیت تازه ـ ریشه‌یابی ناپایداری CRM و صف‌بندی Preview (۲۷ دسامبر ۲۰۲۶)

- شاخه: `redesign/role-separated-panels`
- Commit تشخیصی: `2a0d9cd8b1c58e8f6a82eb112b0349f9acd44509`
- PR #10 همچنان باز و Draft است.
- اجرای کامل PR روی commit تشخیصی موفق شد: [run 52150012370](https://github.com/afshinmohammadee-svg/telegram-bot-saas/actions/runs/52150012370).
- مراحل Build، migration validation، Wrangler dry-run، Deploy Preview، Smoke، CRM، OTP، Business Assistant (۹۴ بررسی)، رزروها/گزارش هفتگی/رزرو دستی و Inbox همگی موفق شدند.
- آزمون CRM در اجرای موفق، هویت مشتری و رزرو گذشته را بدون شکست اعتبارسنجی کرد؛ ولی چون تنها تغییر commit تشخیصی، افزودن متن پاسخ API به assertion بود، این موفقیت به‌تنهایی علت 404 اجرای قبلی را اثبات نمی‌کند.
- علت ساختاری رقابت شناسایی شد: concurrency group قبلی با `github.event_name` تفکیک شده بود؛ بنابراین push و pull_request می‌توانستند هم‌زمان روی Preview مشترک deploy و تست کنند.
- اصلاح workflow در commit `3de2328374d788773815e7001e393e0779447f0e`: گروه هم‌زمانی مشترک `cloudflare-preview-redesign-shared-preview` و `cancel-in-progress: false`. این کار اجرای Preview را سریالی می‌کند و مانع قطع اجرای دارای fixture در حال restore می‌شود.
- **وضعیت این اصلاح: در انتظار CI پس از commit workflow؛ هنوز تأیید نهایی نشده است.**
- اگر پس از اجرای سریالی، CRM دوباره 404 بدهد، assertion جدید متن پاسخ API را چاپ می‌کند تا بین «پرونده CRM پیدا نشد» و «خدمت فعال پیدا نشد» تمایز قطعی ایجاد شود.
- آمادگی تست واقعی مشتری هنوز اعلام نمی‌شود؛ P0های چرخه کامل بیعانه، چندخدمتی UI، تقویم شمسی و اسلات‌های آزاد هنوز پذیرش مستقل می‌خواهند.


---

## به‌روزرسانی لینک و وضعیت CI ـ ۲۹ دسامبر ۲۰۲۶

### لینک صحیح Hirapp
- دامنه اصلی Preview: https://hirapp.loc.cc
- مسیر صفحه عمومی رزرو باید همیشه `/s/{business-slug}` باشد.
- لینک صفحه QA سالن: **https://hirapp.loc.cc/s/preview-beauty-qa-69332542**
- Cloudflare API اتصال custom domain برابر `hirapp.loc.cc` را روی Worker Preview تأیید کرده است.
- URL مستقل Cloudflare برای Preview شاخه در گزارش GitHub موجود نبود؛ به همین دلیل از دامنه Hirapp استفاده می‌شود.
- این URL در زمان ثبت این یادداشت با درخواست HTTP/مرورگر مستقلاً آزمون نشده است؛ فقط اتصال دامنه در پیکربندی Cloudflare و اسلاگ QA در Workflow تأیید شده‌اند. پس نباید ادعای «تست زنده لینک» مطرح شود.
- استفاده از Vercel برای لینک یا انتشار پروژه ممنوع است. سند قوانین: [docs/operating-rules-fa.md](operating-rules-fa.md).

### وضعیت زنده CI روی HEAD
- HEAD: `a9e4a03c26ac62da23b47919acaee459bfa6a718`.
- Push run [52387426424](https://github.com/afshinmohammadee-svg/telegram-bot-saas/actions/runs/52387426424): **success**.
- PR run [52387434014](https://github.com/afshinmohammadee-svg/telegram-bot-saas/actions/runs/52387434014): در آخرین بررسی هنوز `in_progress` بود؛ مراحل رزرو عمومی، OTP، CRM و دستیار کسب‌وکار موفق شده بودند، اما تست خدمات/گزارش/رزرو دستی هنوز در حال اجرا بود و تست Inbox هنوز شروع نشده بود.
- PR #10 همچنان باز و Draft است و نباید Merge شود.


---

## اتصال OTPy برای OTP صفحه عمومی ـ ۲۹ دسامبر ۲۰۲۶

- [x] اتصال سمت Worker به REST API رسمی OTPy اضافه شد: `POST https://api.otpy.ir/v1/otp/send` و `POST https://api.otpy.ir/v1/otp/verify`.
- [x] کلید فقط از Secret محیط Worker با نام `OTPY_API_KEY` خوانده می‌شود؛ هیچ کلیدی در سورس، مرورگر، لاگ یا commit قرار نمی‌گیرد.
- [x] ارسال و تأیید کد OTP به OTPy واگذار شد؛ کد خام در دیتابیس یا لاگ ذخیره نمی‌شود. دیتابیس فقط رکورد محدودکننده/ردیابی درخواست را نگه می‌دارد.
- [x] محدودیت سه درخواست در ده دقیقه، پنج تلاش تأیید، فهرست مسدودی Workspace و انقضای محلی همچنان برقرار است.
- [x] مسیر Preview bypass فقط در صورت `DEPLOY_ENV=preview` و `PREVIEW_STOREFRONT_OTP_BYPASS=true` فعال می‌ماند و پیامک واقعی نمی‌فرستد.
- [ ] Secret با نام `OTPY_API_KEY` هنوز در Cloudflare Preview Worker وجود ندارد؛ باید در Worker `telegram-bot-saas-cloudflare-preview` از بخش Settings → Variables and Secrets به‌صورت Secret اضافه شود.
- [ ] پس از افزودن Secret، Deploy Preview و تست واقعی ارسال/تأیید OTP با شماره مجاز و رضایت‌داده‌شده انجام شود؛ این تست پیامک واقعی و احتمالاً هزینه/مصرف سهمیه ایجاد می‌کند.
- [ ] اجرای CI روی commit اتصال OTPy باید بررسی شود؛ سبز شدن build به‌تنهایی تأیید ارسال پیامک واقعی نیست.
- [ ] تا پیش از افزودن Secret و آزمون واقعی، اتصال OTPy «کدنویسی‌شده اما فعال‌سازی‌نشده» محسوب می‌شود.

مستندات رسمی: [OTPy Docs](https://otpy.ir/docs) · [SDK/API reference](https://www.npmjs.com/package/@o-t-p-y/sdk)


---

## احراز شماره داخل ربات تلگرام و نتیجه آزمون OTP واقعی ـ ۲۹ دسامبر ۲۰۲۶

### OTP صفحه عمومی
- [x] مالک پروژه دریافت پیامک OTPy و پذیرش کد در صفحه عمومی را تأیید کرد.
- [x] Secret با نام `OTPY_API_KEY` روی Worker Preview ثبت شده است؛ مقدار Secret هرگز در Git یا گزارش درج نمی‌شود.
- [x] در نسخه فعال Worker Preview، `DEPLOY_ENV=preview` و `PREVIEW_STOREFRONT_OTP_BYPASS=false` تأیید شد؛ مسیر واقعی OTPy فعال است.
- [x] Build، Wrangler dry-run، Deploy Preview و Smoke test در اجرای [CI 52588816160](https://github.com/afshinmohammadee-svg/telegram-bot-saas/actions/runs/52588816160) موفق شدند؛ اجرای کامل همان job بعداً در تست رزرو شکست خورد چون اسکریپت قدیمی به OTP bypass وابسته بود.
- [ ] تست‌های CI وابسته به bypass باید پس از طراحی fixture مناسب برای حالت OTP واقعی بازگردانده شوند؛ فعلاً در workflow مشترک Preview غیرفعال‌اند تا کلید/حالت واقعی OTPy را ناخواسته تغییر ندهند.

### دریافت شماره از دکمه native تلگرام
- [x] مسیر کد در commit `c88f897f9c45ee38f4001198af3f61c84ab0a6ad` اضافه شد: پیام‌های `contact` از وب‌هوک دیگر دور ریخته نمی‌شوند و شماره به مرحله تکمیل سفارش منتقل می‌شود.
- [x] شماره فقط در گفت‌وگوی خصوصی و وقتی `contact.user_id` دقیقاً با شناسه فرستنده تلگرام برابر باشد پذیرفته می‌شود؛ شماره ارسالی شخص دیگر یا شماره نامعتبر رد می‌شود.
- [x] دکمه `request_contact` فقط هنگام مرحله دریافت شماره در checkout و فقط برای چت خصوصی تلگرام اضافه می‌شود.
- [ ] CI روی HEAD `5ea6e2d73c914b93897ff44cf85c6de54ecca419` باید Build و Deploy را کامل کند.
- [ ] پس از Deploy، مالک باید در ربات متصل به Workspace Preview یک سفارش آزمایشی را تا مرحله شماره پیش ببرد، دکمه «ارسال شماره موبایل» را بزند و ثبت سفارش را تا انتها بررسی کند.
- [ ] این قابلیت فعلاً فقط برای Telegram است؛ پشتیبانی معادل در Bale و Rubika در این تغییر ادعا نمی‌شود.
- هیچ پیام واقعی از طرف سیستم برای مشتریان ارسال نشده است؛ تست تعاملی با اقدام خود کاربر انجام می‌شود.

پیوندها: [کد دریافت Contact](https://github.com/afshinmohammadee-svg/telegram-bot-saas/commit/c88f897f9c45ee38f4001198af3f61c84ab0a6ad) · [محدودسازی دکمه به چت خصوصی](https://github.com/afshinmohammadee-svg/telegram-bot-saas/commit/5ea6e2d73c914b93897ff44cf85c6de54ecca419) · [CI جاری](https://github.com/afshinmohammadee-svg/telegram-bot-saas/actions/runs/52590923511)


## احراز شماره بومی سفارش در بله و روبیکا ـ ۲۹ دسامبر ۲۰۲۶

- [x] مرحله دریافت شماره سفارش برای هر سه کانال Telegram، Bale و Rubika به دریافت Contact بومی محدود شد؛ واردکردن دستی شماره به‌عنوان احراز هویت پذیرفته نمی‌شود.
- [x] بله: دکمه Reply Keyboard با `request_contact=true` در چت خصوصی اضافه شد. شماره فقط وقتی پذیرفته می‌شود که شناسه مالک Contact (از `user_id` یا `user.id`) با شناسه فرستنده یکی باشد؛ اگر شناسه مالک در payload موجود نباشد، رد می‌شود.
- [x] روبیکا: دکمه بومی `AskMyPhoneNumber` به Inline Keypad اضافه شد و پاسخ Contact در ساختارهای پشتیبانی‌شده وب‌هوک خوانده می‌شود. در صورت وجود شناسه مالک در Contact، تطبیق با فرستنده اجباری است؛ در مدل ContactMessage مستندشده روبیکا شناسه مستقل مالک ارائه نشده و اتکا به پاسخ مستقیم دکمه «شماره تلفن من» در چت خصوصی است.
- [x] پیام‌های Contact بدون متن نیز وارد پردازش وب‌هوک می‌شوند؛ مقدار شماره در متن پیام/لاگ درج نمی‌شود و فقط در مسیر سفارش استفاده می‌شود.
- [x] دکمه درخواست شماره برای بله و روبیکا فقط در گفت‌وگوی خصوصی و مرحله شماره سفارش نمایش داده می‌شود.
- [ ] Build، Deploy و Smoke روی Preview پس از این تغییر باید از CI تأیید شوند.
- [ ] آزمون تعاملی با ربات واقعی بله و روبیکا باقی است؛ تا آن زمان قابلیت «کدنویسی‌شده، پذیرش زنده‌نشده» محسوب می‌شود.
- هیچ پیام واقعی از طرف سیستم برای مشتریان ارسال نشده است؛ تست باید با اقدام دستی مالک در چت آزمایشی انجام شود.

مراجع فنی: [Bale request_contact](https://docs.python-bale-bot.ir/en/stable/bale.ui.menukeyboardbutton.html) · [Bale Contact message](https://docs.python-bale-bot.ir/en/stable/bale.message.html) · [Rubika AskMyPhoneNumber و ContactMessage](https://rubika-document.vercel.app/docs/models)


## رزرو بومی داخل ربات و احراز شماره مشتری ـ ۲۹ دسامبر ۲۰۲۶

- مسیر رزرو در ربات دیگر کاربر را برای انتخاب خدمت و زمان به صفحه عمومی هدایت نمی‌کند؛ انتخاب خدمت، زمان آزاد و تأیید اولیه داخل گفت‌وگو انجام می‌شود.
- پس از انتخاب زمان و تأیید کاربر، ربات دکمه بومی «ارسال شماره موبایل» را نمایش می‌دهد. شماره تایپ‌شده به‌عنوان احراز هویت پذیرفته نمی‌شود.
- رویداد مخاطب فقط در گفت‌وگوی خصوصی و با کنترل مالکیت مخاطب نسبت به شناسه فرستنده پذیرفته می‌شود؛ شماره در ستون customer_phone و زمان تأیید در phone_verified_at رزرو ذخیره می‌شود.
- درخواست رزرو از همان مسیر منابع، ظرفیت، سهمیه ماهانه و جلوگیری از تداخل استفاده می‌کند و در فهرست رزروهای مشتری با همان شناسه کانال قابل پیگیری است.
- تغییر کد در شاخه redesign/role-separated-panels ثبت شده است؛ Build/Deploy و آزمون تعاملی نهایی پس از اجرای CI و تست دستی در ربات همچنان لازم است. هیچ پیام واقعی از طرف آزمون ارسال نشده است.
