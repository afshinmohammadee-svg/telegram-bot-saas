import { useEffect, useMemo, useState } from "react";
import { Bot, Plus, ArrowUpLeft, MessageCircle, Settings2, LogOut, Search, Sparkles, Check, X, ShieldCheck, ChevronDown } from "lucide-react";

type Template = { id:string; title:string; subtitle:string; emoji:string; greeting:string; capabilities:string[]; faqs:string[] };
const templates:Template[] = [
 {id:"insurance",title:"نمایندگی بیمه",subtitle:"استعلام، تمدید و پیگیری",emoji:"🛡️",greeting:"سلام! برای انتخاب یا پیگیری بیمه در خدمتم.",capabilities:["معرفی انواع بیمه","یادآوری تمدید","ثبت درخواست مشاوره"],faqs:["چه مدارکی لازم است؟","چطور بیمه‌نامه را تمدید کنم؟"]},
 {id:"realestate",title:"مشاور املاک",subtitle:"معرفی ملک و رزرو بازدید",emoji:"🏡",greeting:"سلام! دنبال خرید هستی یا اجاره؟",capabilities:["معرفی فایل‌ها","رزرو بازدید","ارتباط با مشاور"],faqs:["چطور بازدید رزرو کنم؟","شرایط اجاره چیست؟"]},
 {id:"beauty",title:"سالن زیبایی",subtitle:"نوبت‌دهی و معرفی خدمات",emoji:"✳️",greeting:"سلام، برای رزرو نوبت یا خدمات سالن کمکت می‌کنم.",capabilities:["رزرو نوبت","معرفی خدمات","یادآوری مراجعه"],faqs:["چه خدماتی دارید؟","چطور نوبتم را تغییر بدهم؟"]},
 {id:"shop",title:"فروشگاه",subtitle:"محصول، سفارش و پشتیبانی",emoji:"🛍️",greeting:"سلام! دنبال چه محصولی هستی؟",capabilities:["معرفی محصولات","پیگیری سفارش","پشتیبانی خرید"],faqs:["هزینه ارسال چقدر است؟","چطور سفارشم را پیگیری کنم؟"]},
 {id:"clinic",title:"کلینیک و مطب",subtitle:"نوبت و اطلاعات مراجعه",emoji:"🩺",greeting:"سلام، برای دریافت نوبت در خدمتم.",capabilities:["درخواست نوبت","معرفی خدمات","یادآوری مراجعه"],faqs:["چطور نوبت بگیرم؟","ساعات کاری چیست؟"]},
 {id:"education",title:"آموزشگاه",subtitle:"معرفی دوره و ثبت‌نام",emoji:"🎓",greeting:"سلام! برای انتخاب دوره راهنماییت می‌کنم.",capabilities:["معرفی دوره‌ها","مشاوره انتخاب","ثبت درخواست"],faqs:["دوره‌ها چه زمانی شروع می‌شوند؟","شهریه چقدر است؟"]},
 {id:"restaurant",title:"کافه و رستوران",subtitle:"منو، سفارش و رزرو میز",emoji:"🍽️",greeting:"سلام و خوش اومدی! برای دیدن منو در خدمتم.",capabilities:["نمایش منو","ثبت سفارش","رزرو میز"],faqs:["سفارش بیرون‌بر دارید؟","چطور میز رزرو کنم؟"]},
 {id:"general",title:"کسب‌وکار دیگر",subtitle:"قالب ساده و قابل شخصی‌سازی",emoji:"✨",greeting:"سلام! چطور می‌تونم کمکت کنم؟",capabilities:["معرفی کسب‌وکار","پاسخ به سوالات","ثبت درخواست"],faqs:["ساعت کاری شما چیست؟","چطور تماس بگیرم؟"]}
];

export default function App({onSignOut}:{onSignOut?:()=>void}) {
 const [bots,setBots]=useState<any[]>([]);
 const [loading,setLoading]=useState(true);
 const [notice,setNotice]=useState("");
 const [modal,setModal]=useState(false);
 const [saving,setSaving]=useState(false);
 const [search,setSearch]=useState("");
 const [template,setTemplate]=useState("insurance");
 const [botName,setBotName]=useState("");
 const [businessName,setBusinessName]=useState("");
 const [website,setWebsite]=useState("");
 const selected=templates.find(t=>t.id===template)||templates[0];
 const bot=bots[0];
 const visibleTemplates=useMemo(()=>templates.filter(t=>(t.title+" "+t.subtitle).includes(search.trim())),[search]);
 useEffect(()=>{let live=true;fetch("/api/bots").then(async r=>{if(!r.ok)throw new Error("دریافت اطلاعات انجام نشد");return r.json()}).then(d=>{if(live)setBots(Array.isArray(d.bots)?d.bots:[])}).catch(()=>{if(live)setNotice("فعلاً دریافت اطلاعات ربات ممکن نیست. دوباره تلاش کن.")}).finally(()=>{if(live)setLoading(false)});return()=>{live=false}},[]);
 function openEditor(){setTemplate(bot?.template_key||"insurance");setBotName(bot?.display_name||"");setBusinessName(bot?.business_name||"");setWebsite(bot?.config?.website||"");setSearch("");setModal(true)}
 async function save(){setSaving(true);setNotice("");try{const r=await fetch("/api/bots",{method:bot?"PUT":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({displayName:botName.trim()||selected.title,businessName:businessName.trim()||"کسب‌وکار من",templateKey:template,website,greeting:selected.greeting,capabilities:selected.capabilities,faqs:selected.faqs})});const d=await r.json();if(!r.ok)throw new Error(d.error||"ذخیره انجام نشد");setBots([d.bot]);setModal(false);setNotice("تغییرات ذخیره شد.")}catch(e){setNotice(e instanceof Error?e.message:"خطا در ذخیره‌سازی")}finally{setSaving(false)}}
 return <div className="customer-app" dir="rtl">
  <header className="customer-top"><a className="customer-brand" href="#"><span className="brand-symbol"><Bot size={21}/></span><span><b>تلگرام‌یار</b><small>دستیار کسب‌وکار</small></span></a><div className="customer-top-right"><span className="role-chip"><i/> فضای کاری شخصی</span><button className="customer-icon-btn" title="تنظیمات"><Settings2 size={18}/></button><button className="customer-avatar" title="خروج" onClick={onSignOut}>خروج</button></div></header>
  <main className="customer-content">
   <div className="customer-intro"><div><div className="overline"><Sparkles size={14}/> فضای کار تو</div><h1>سلام، بریم سراغ کسب‌وکارت.</h1><p>همه‌چیز برای مدیریت دستیار تلگرامت همین‌جاست؛ ساده و بی‌دردسر.</p></div><div className="intro-stamp">رباتت<br/><b>همیشه آماده</b><span>✳</span></div></div>
   {notice&&<div className="customer-notice" role="status">{notice}<button onClick={()=>setNotice("")}><X size={15}/></button></div>}
   <section className="bot-feature">
    <div className="bot-feature-copy"><div className="feature-label"><span className="feature-pulse"/> دستیار تو</div>{loading?<><h2>در حال بارگذاری…</h2><p>چند لحظه صبر کن.</p></>:bot?<><h2>{bot.display_name}</h2><p>{bot.business_name||"کسب‌وکار من"} · قالب {templates.find(t=>t.id===bot.template_key)?.title||"عمومی"}</p><div className="feature-actions"><button className="button-light" onClick={openEditor}><Settings2 size={16}/> تنظیم دستیار</button><button className="button-ghost" onClick={()=>setNotice("اتصال تلگرام پس از فعال‌سازی امن webhook در دسترس قرار می‌گیرد.")}>اتصال تلگرام <ArrowUpLeft size={15}/></button></div></>:<><h2>هنوز دستیار نساختی</h2><p>با یک قالب آماده شروع کن؛ تنظیمات اولیه را در یک صفحه انجام می‌دهی.</p><button className="button-light" onClick={openEditor}><Plus size={17}/> ساخت اولین دستیار</button></>}</div>
    <div className="feature-art"><div className="art-orbit orbit-a"/><div className="art-orbit orbit-b"/><div className="art-bot"><Bot size={56}/></div><span className="art-spark spark-a">✳</span><span className="art-spark spark-b">✦</span><div className="art-caption"><MessageCircle size={14}/> پاسخ‌گویی هوشمند</div></div>
   </section>
   <div className="customer-section-head"><div><span className="overline">شروع سریع</span><h2>قالب مناسب کارت رو انتخاب کن</h2><p>اطلاعات و پاسخ‌های اولیه متناسب با شغلت آماده می‌شن.</p></div><span className="template-count">۸ قالب آماده</span></div>
   <section className="customer-templates">{templates.map(t=><button key={t.id} className="customer-template" onClick={()=>{setTemplate(t.id);setBotName(bot?.display_name||"");setBusinessName(bot?.business_name||"");setWebsite(bot?.config?.website||"");setModal(true)}}><span className="template-emoji">{t.emoji}</span><span className="template-info"><b>{t.title}</b><small>{t.subtitle}</small></span><ArrowUpLeft size={17}/></button>)}</section>
   <section className="customer-bottom"><div><div className="bottom-icon"><ShieldCheck size={19}/></div><div><b>حریم خصوصی و امنیت</b><p>اطلاعات ورود و توکن تلگرام را در این صفحه وارد نکن.</p></div></div><button onClick={()=>setNotice("راهنمای راه‌اندازی به‌زودی در همین بخش قرار می‌گیرد.")}>راهنمای شروع <ArrowUpLeft size={15}/></button></section>
  </main>
  {modal&&<div className="customer-modal-backdrop" onClick={()=>setModal(false)}><section className="customer-modal" onClick={e=>e.stopPropagation()}><div className="customer-modal-head"><div><span className="overline">راه‌اندازی آسان</span><h2>{bot?"تنظیم دستیار":"ساخت دستیار جدید"}</h2><p>قالب رو انتخاب کن و فقط اسم کسب‌وکارت رو بنویس.</p></div><button onClick={()=>setModal(false)}><X size={19}/></button></div><label className="customer-field-label">قالب کسب‌وکار</label><div className="modal-template-grid">{templates.map(t=><button key={t.id} className={template===t.id?"modal-template active":"modal-template"} onClick={()=>setTemplate(t.id)}><span>{t.emoji}</span><b>{t.title}</b>{template===t.id&&<Check size={15}/>}</button>)}</div><div className="customer-form-grid"><label>نام دستیار<input value={botName} onChange={e=>setBotName(e.target.value)} placeholder={selected.title}/></label><label>نام کسب‌وکار<input value={businessName} onChange={e=>setBusinessName(e.target.value)} placeholder="مثلاً بیمه آرامش"/></label><label className="wide-field">وب‌سایت یا صفحه اجتماعی <small>اختیاری</small><input value={website} onChange={e=>setWebsite(e.target.value)} placeholder="https://example.com"/></label></div><div className="customer-included"><Sparkles size={17}/><span><b>آماده برات می‌چینیم</b><small>{selected.capabilities.join(" · ")}</small></span></div><div className="customer-modal-actions"><button className="cancel-action" onClick={()=>setModal(false)}>انصراف</button><button className="save-action" onClick={save} disabled={saving}>{saving?"در حال ذخیره…":"ذخیره و ادامه"} <ArrowUpLeft size={16}/></button></div></section></div>}
 </div>
}
