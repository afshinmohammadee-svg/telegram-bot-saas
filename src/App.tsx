import { useEffect, useMemo, useState } from 'react'
import {
  Bot, Building2, CalendarDays, Check, ChevronLeft, ChevronRight,
  CircleHelp, ClipboardList, GraduationCap, HeartPulse, Home, MessageCircle,
  Palette, Plus, Search, Send, ShieldCheck, ShoppingBag, Sparkles, Store,
  Users, WandSparkles, X, Zap
} from 'lucide-react'

type Template = {
  id: string; title: string; category: string; description: string; icon: typeof Bot;
  color: string; greeting: string; capabilities: string[]; faqs: string[]
}
const templates: Template[] = [
  { id:'insurance', title:'نمایندگی بیمه', category:'خدمات مالی', description:'استعلام، تمدید و پیگیری بیمه‌نامه', icon:ShieldCheck, color:'violet', greeting:'سلام! 👋 به نمایندگی ما خوش اومدی. برای چه خدمتی می‌تونم راهنماییت کنم؟', capabilities:['استعلام انواع بیمه','یادآوری تمدید بیمه‌نامه','ثبت درخواست مشاوره','پیگیری خسارت'], faqs:['چه مدارکی برای صدور بیمه لازم است؟','چطور بیمه‌نامه‌ام را تمدید کنم؟','شرایط پرداخت اقساطی چیست؟'] },
  { id:'realestate', title:'مشاور املاک', category:'املاک', description:'معرفی ملک و ثبت درخواست خرید و اجاره', icon:Home, color:'orange', greeting:'سلام، به مشاور املاک ما خوش اومدی 🏡 دنبال خریدی یا اجاره؟', capabilities:['جستجوی ملک','ثبت فایل جدید','رزرو بازدید','ارتباط با مشاور'], faqs:['چطور برای بازدید وقت بگیرم؟','شرایط رهن و اجاره چیه؟','ملک‌های جدید رو از کجا ببینم؟'] },
  { id:'beauty', title:'سالن زیبایی', category:'زیبایی و سلامت', description:'رزرو نوبت، معرفی خدمات و اعلام قیمت', icon:Palette, color:'pink', greeting:'سلام خوشگلم 🌸 برای رزرو نوبت یا آشنایی با خدمات سالن در خدمتم.', capabilities:['رزرو و جابه‌جایی نوبت','معرفی خدمات و قیمت‌ها','ارسال نمونه‌کار','یادآوری نوبت'], faqs:['چه خدماتی ارائه می‌دید؟','چطور نوبتم رو تغییر بدم؟','آدرس و ساعت کاری سالن کجاست؟'] },
  { id:'shop', title:'فروشگاه آنلاین', category:'فروش و خرده‌فروشی', description:'پاسخ به سوالات محصول و پیگیری سفارش', icon:ShoppingBag, color:'blue', greeting:'سلام! به فروشگاه ما خوش اومدی 🛍️ دنبال چه محصولی هستی؟', capabilities:['معرفی محصولات','راهنمای خرید','پیگیری سفارش','پشتیبانی و مرجوعی'], faqs:['هزینه و زمان ارسال چقدره؟','چطور سفارشم رو پیگیری کنم؟','شرایط تعویض کالا چیه؟'] },
  { id:'clinic', title:'کلینیک و مطب', category:'پزشکی', description:'نوبت‌دهی و پاسخ به سوالات مراجعه‌کنندگان', icon:HeartPulse, color:'green', greeting:'سلام، به مرکز ما خوش اومدید. برای دریافت نوبت یا اطلاعات خدمات در خدمتم.', capabilities:['درخواست نوبت','معرفی پزشکان و خدمات','اطلاع‌رسانی ساعات کاری','یادآوری مراجعه'], faqs:['چطور نوبت رزرو کنم؟','چه مدارکی همراه داشته باشم؟','ساعات کاری مرکز چطوره؟'] },
  { id:'education', title:'آموزشگاه', category:'آموزش', description:'معرفی دوره‌ها، ثبت‌نام و پاسخ‌گویی', icon:GraduationCap, color:'amber', greeting:'سلام! 🎓 برای انتخاب دوره یا ثبت‌نام راهنماییت می‌کنم.', capabilities:['معرفی دوره‌ها','مشاوره انتخاب دوره','ثبت درخواست ثبت‌نام','اطلاع‌رسانی کلاس‌ها'], faqs:['دوره‌ها چه زمانی شروع می‌شن؟','شهریه رو چطور پرداخت کنم؟','آیا مدرک پایان دوره ارائه می‌شه؟'] },
  { id:'restaurant', title:'کافه و رستوران', category:'غذا و نوشیدنی', description:'نمایش منو، ثبت سفارش و رزرو میز', icon:Store, color:'red', greeting:'سلام و خوش اومدی 🍽️ برای دیدن منو یا رزرو میز چه کمکی از دستم برمیاد؟', capabilities:['نمایش منو و قیمت‌ها','ثبت سفارش','رزرو میز','اطلاع از ساعت کاری'], faqs:['سفارش بیرون‌بر دارید؟','چطور میز رزرو کنم؟','آدرس و ساعت کاری کجاست؟'] },
  { id:'general', title:'کسب‌وکار من', category:'قالب عمومی', description:'یک دستیار ساده برای هر نوع کسب‌وکار', icon:Building2, color:'slate', greeting:'سلام! خوش اومدی. چطور می‌تونم کمکت کنم؟', capabilities:['معرفی کسب‌وکار','پاسخ به سوالات متداول','ثبت درخواست مشتری','ارتباط با پشتیبانی'], faqs:['ساعت کاری شما چطوره؟','چطور با پشتیبانی تماس بگیرم؟','چه خدماتی ارائه می‌دید؟'] },
]

export default function App() {
  const [active, setActive] = useState('نمای کلی')
  const [query, setQuery] = useState('')
  const [wizard, setWizard] = useState(false)
  const [step, setStep] = useState(1)
  const [selected, setSelected] = useState('insurance')
  const [botName, setBotName] = useState('')
  const [businessName, setBusinessName] = useState('')
  const [website, setWebsite] = useState('')
  const [created, setCreated] = useState<{id:string; name:string; template:Template; business:string; website:string}[]>([])
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [showConnect, setShowConnect] = useState(false)

  const [mobileNav, setMobileNav] = useState(false)
  const current = templates.find(t=>t.id===selected) || templates[0]
  const filtered = useMemo(()=>templates.filter(t=>(t.title+' '+t.category+' '+t.description).includes(query.trim())),[query])

  useEffect(()=>{
    let alive = true
    fetch('/api/bots')
      .then(async response => {
        if (!response.ok) throw new Error('دریافت اطلاعات ربات انجام نشد.')
        return response.json()
      })
      .then(data => {
        if (!alive) return
        const rows = Array.isArray(data.bots) ? data.bots : []
        setCreated(rows.map((row:any)=>({
          id: row.id,
          name: row.display_name,
          template: templates.find(t=>t.id===row.template_key) || templates[7],
          business: row.business_name || 'کسب‌وکار من',
          website: row.config?.website || '',
        })))
      })
      .catch(()=>{ if(alive) setNotice('ارتباط با سرویس ذخیره‌سازی برقرار نشد. بعداً دوباره تلاش کن.') })
    return ()=>{alive=false}
  },[])

  function startWizard(){
    setNotice('')
    if (created.length) {
      const bot = created[0]
      setSelected(bot.template.id)
      setBotName(bot.name)
      setBusinessName(bot.business)
      setWebsite(bot.website || '')
      setStep(2)
    } else {
      setStep(1)
    }
    setWizard(true)
  }
  async function finishWizard(){
    setSaving(true)
    setNotice('')
    try {
      const response = await fetch('/api/bots', {
        method: created.length ? 'PUT' : 'POST',
        headers: {'Content-Type':'application/json'},
        body: JSON.stringify({
          displayName: botName.trim() || current.title,
          businessName: businessName.trim() || 'کسب‌وکار من',
          templateKey: current.id,
          website,
          greeting: current.greeting,
          capabilities: current.capabilities,
          faqs: current.faqs,
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'ذخیره تنظیمات انجام نشد.')
      const row = data.bot
      setCreated([{id:row.id,name:row.display_name,template:current,business:row.business_name||'کسب‌وکار من',website:row.config?.website||website}])
      setWizard(false); setStep(1)
      setNotice('تنظیمات دستیار با موفقیت در حساب تو ذخیره شد.')
      setActive('ربات‌های من')
    } catch(error) {
      setNotice(error instanceof Error ? error.message : 'ذخیره تنظیمات انجام نشد.')
    } finally {
      setSaving(false)
    }
  }


  const nav = [{label:'نمای کلی',icon:Home},{label:'ربات‌های من',icon:Bot},{label:'گفتگوها',icon:MessageCircle},{label:'مشتریان',icon:Users},{label:'پاسخ‌های خودکار',icon:Zap}]
  const manage = [{label:'قالب‌های آماده',icon:ClipboardList},{label:'اشتراک و اعتبار',icon:CalendarDays},{label:'راهنما',icon:CircleHelp}]

  return <div className="app redesign" dir="rtl">
    <aside className={mobileNav?'sidebar open':'sidebar'}>
      <div className="brand"><div className="brand-mark"><Bot size={23}/></div><div><b>تلگرام‌یار</b><small>دستیار هوشمند کسب‌وکار</small></div></div>
      <div className="workspace"><div className="workspace-avatar">T</div><div><b>فضای کاری من</b><small>پلن پایه</small></div><ChevronLeft size={16}/></div>
      <div className="nav-label">فضای کاری</div>
      <nav>{nav.map(({label,icon:Icon})=><button key={label} className={active===label?'nav-item active':'nav-item'} onClick={()=>{setActive(label);setMobileNav(false)}}><Icon size={18}/><span>{label}</span>{label==='گفتگوها'&&<i className="nav-dot"/>}</button>)}</nav>
      <div className="nav-label second">ابزارها</div>
      <nav>{manage.map(({label,icon:Icon})=><button key={label} className={active===label?'nav-item active':'nav-item'} onClick={()=>{setActive(label);setMobileNav(false);if(label==='قالب‌های آماده')startWizard()}}><Icon size={18}/><span>{label}</span></button>)}</nav>
      <div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><Sparkles size={18}/></div><b>از کجا شروع کنم؟</b><p>با یک قالب آماده، در چند قدم دستیار کسب‌وکارت رو بساز.</p><button onClick={startWizard}>ساخت اولین ربات <span>←</span></button></div><div className="profile"><div className="profile-avatar">A</div><div><b>مدیر حساب</b><small>فضای کاری شخصی</small></div></div></div>
    </aside>
    <main className="main">
      <header className="topbar"><div className="top-left"><button className="mobile-menu icon-btn" onClick={()=>setMobileNav(!mobileNav)}><Bot size={19}/></button><div className="breadcrumb">فضای کاری <span>/</span><b>{active}</b></div></div><div className="top-actions"><div className="searchbox"><Search size={16}/><input placeholder="جستجو در پنل..." value={query} onChange={e=>setQuery(e.target.value)}/></div><button className="connect-mini" onClick={()=>setShowConnect(true)}>اتصال تلگرام <Send size={14}/></button><div className="top-avatar">A</div></div></header>
      <div className="content">
        <section className="hero-welcome"><div className="hero-copy"><div className="eyebrow"><span className="pulse"/> دستیار کسب‌وکار تو آماده شروعه</div><h1>سلام، امروز قراره چی بسازیم؟ <span>✳</span></h1><p>بدون دانش فنی، یک ربات هوشمند برای پاسخ‌گویی به مشتری‌هات بساز.</p><button className="primary-btn" onClick={startWizard}><WandSparkles size={18}/> ساخت ربات جدید <ChevronLeft size={16}/></button></div><div className="hero-art"><div className="hero-glow"/><div className="hero-bot"><Bot size={62}/><span className="hero-star">✦</span></div><div className="floating-chip chip-one"><MessageCircle size={15}/> پاسخ‌گویی خودکار</div><div className="floating-chip chip-two"><Zap size={15}/> راه‌اندازی سریع</div></div></section>
        {notice&&<div className="notice" role="status">{notice}<button onClick={()=>setNotice('')}><X size={16}/></button></div>}
        <section className="stats-grid">
          <div className="stat-card"><div className="stat-top"><span>ربات‌های ساخته‌شده</span><span className="stat-icon purple"><Bot size={18}/></span></div><div className="stat-value">{created.length.toLocaleString('fa-IR')} <small>ربات</small></div><div className="stat-foot">دستیارهای فضای کاری تو</div></div>
          <div className="stat-card"><div className="stat-top"><span>گفتگوهای امروز</span><span className="stat-icon blue"><MessageCircle size={18}/></span></div><div className="stat-value">۰ <small>گفتگو</small></div><div className="stat-foot">پس از اتصال نمایش داده می‌شود</div></div>
          <div className="stat-card"><div className="stat-top"><span>مشتریان</span><span className="stat-icon green"><Users size={18}/></span></div><div className="stat-value">۰ <small>نفر</small></div><div className="stat-foot">مخاطبان ربات‌های تو</div></div>
          <div className="stat-card"><div className="stat-top"><span>وضعیت اشتراک</span><span className="stat-icon amber"><ShieldCheck size={18}/></span></div><div className="stat-value status-value">آماده راه‌اندازی</div><div className="stat-foot">اتصال ربات هنوز انجام نشده</div></div>
        </section>
        <div className="section-title-row"><div><h2>شروع سریع</h2><p>یک مسیر ساده برای راه‌اندازی دستیار هوشمندت</p></div><button className="text-action" onClick={()=>{setActive('قالب‌های آماده');startWizard()}}>دیدن همه قالب‌ها <ChevronLeft size={15}/></button></div>
        <section className="template-grid">
          {templates.slice(0,4).map(t=>{const Icon=t.icon;return <button className="template-card" key={t.id} onClick={()=>{setSelected(t.id);if(created.length){setBotName(created[0].name);setBusinessName(created[0].business);setWebsite(created[0].website||'')}setWizard(true);setStep(2)}}><div className={'template-icon '+t.color}><Icon size={22}/></div><div className="template-card-copy"><b>{t.title}</b><span>{t.description}</span></div><ChevronLeft className="template-arrow" size={17}/></button>})}
        </section>
        <section className="section-title-row recent-title"><div><h2>ربات‌های من</h2><p>دستیارهایی که برای کسب‌وکارت ساختی</p></div><button className="outline-btn" onClick={startWizard}><Plus size={16}/> ساخت ربات</button></section>
        {created.length===0?<div className="empty-bots"><div className="empty-bot-icon"><Bot size={28}/></div><div><b>هنوز رباتی نساختی</b><p>از یک قالب آماده شروع کن؛ بقیه مسیر رو قدم‌به‌قدم با هم می‌ریم.</p></div><button className="outline-btn" onClick={startWizard}>انتخاب قالب <ChevronLeft size={15}/></button></div>:<div className="created-list">{created.map((item,i)=>{const Icon=item.template.icon;return <div className="created-item" key={item.id}><div className={'template-icon '+item.template.color}><Icon size={21}/></div><div className="created-copy"><b>{item.name}</b><span>{item.business} · قالب {item.template.title}</span></div><span className="draft-pill">پیکربندی‌شده</span><button className="outline-btn" onClick={()=>{setSelected(item.template.id);setBotName(item.name);setBusinessName(item.business);setWebsite(item.website||'');setWizard(true);setStep(2)}}>ویرایش</button></div>})}</div>}
        <div className="bottom-note"><ShieldCheck size={17}/><span>اطلاعات حساب و تنظیمات ربات‌ها با رعایت اصول امنیتی مدیریت می‌شوند.</span><span className="note-link">حریم خصوصی</span></div>
      </div>
    </main>

    {wizard&&<div className="wizard-backdrop" onClick={()=>setWizard(false)}><div className="wizard-shell" onClick={e=>e.stopPropagation()}>
      <div className="wizard-top"><div className="wizard-brand"><div className="brand-mark"><WandSparkles size={20}/></div><div><b>{created.length ? 'ویرایش دستیار' : 'ساخت دستیار جدید'}</b><small>ساده و سریع، بدون نیاز به دانش فنی</small></div></div><button className="wizard-close" onClick={()=>setWizard(false)}><X size={19}/></button></div>
      <div className="wizard-progress"><div className="progress-label"><span>مرحله {step} از ۳</span><b>{step===1?'انتخاب حوزه کاری':step===2?'شخصی‌سازی دستیار':'پیش‌نمایش و تأیید'}</b></div><div className="progress-track"><span style={{width:(step/3*100)+'%'}}/></div></div>
      <div className="wizard-body">
        {step===1&&<><div className="wizard-heading"><span className="mini-kicker">اول از همه</span><h2>ربات رو برای چه کاری می‌خوای؟</h2><p>یک حوزه رو انتخاب کن تا قالب و گفتگوهای مناسبش برات آماده بشه.</p></div><div className="template-picker-search"><Search size={16}/><input placeholder="مثلاً بیمه، فروشگاه، املاک..." value={query} onChange={e=>setQuery(e.target.value)}/></div><div className="picker-grid">{filtered.map(t=>{const Icon=t.icon;return <button key={t.id} className={selected===t.id?'picker-card selected':'picker-card'} onClick={()=>setSelected(t.id)}><div className={'template-icon '+t.color}><Icon size={21}/></div><div><b>{t.title}</b><span>{t.description}</span></div><span className="picker-check">{selected===t.id?<Check size={15}/>:null}</span></button>})}</div></>}
        {step===2&&<><div className="wizard-heading"><span className="mini-kicker">شخصی‌سازی</span><h2>دستیار خودت رو معرفی کن</h2><p>چند اطلاعات ساده وارد کن. بعداً هم می‌تونی همه چیز رو تغییر بدی.</p></div><div className="selected-template-banner"><div className={'template-icon '+current.color}><current.icon size={22}/></div><div><b>قالب {current.title}</b><span>{current.capabilities.length} قابلیت آماده برای شروع</span></div><button onClick={()=>setStep(1)}>تغییر قالب</button></div><label className="field-label">اسم دستیار <span>نمایش داده‌شده در پنل</span></label><input className="wizard-input" value={botName} onChange={e=>setBotName(e.target.value)} placeholder={'مثلاً دستیار '+current.title}/><label className="field-label">نام کسب‌وکار</label><input className="wizard-input" value={businessName} onChange={e=>setBusinessName(e.target.value)} placeholder="مثلاً بیمه آرامش"/><label className="field-label">وب‌سایت یا صفحه اجتماعی <span>اختیاری</span></label><input className="wizard-input" value={website} onChange={e=>setWebsite(e.target.value)} placeholder="https://example.com"/><div className="included-box"><Sparkles size={17}/><div><b>چه چیزهایی برات آماده کردیم؟</b><span>{current.capabilities.join(' · ')}</span></div></div></>}
        {step===3&&<><div className="wizard-heading"><span className="mini-kicker">همه‌چیز آماده است</span><h2>این دستیار قراره چطور جواب بده؟</h2><p>یک پیش‌نمایش از تنظیمات و پیام شروع دستیار.</p></div><div className="preview-layout"><div className="preview-summary"><div className="preview-summary-head"><div className={'template-icon '+current.color}><current.icon size={22}/></div><div><b>{botName||current.title}</b><span>{businessName||'کسب‌وکار من'}</span></div></div><div className="preview-detail-label">قابلیت‌های فعال</div>{current.capabilities.map(x=><div className="capability-row" key={x}><Check size={15}/>{x}</div>)}<div className="preview-detail-label">سوالات متداول پیشنهادی</div>{current.faqs.map(x=><div className="faq-row" key={x}>{x}</div>)}</div><div className="chat-preview"><div className="chat-head"><div className="chat-avatar"><Bot size={18}/></div><div><b>{botName||current.title}</b><span><i/> آنلاین در پیش‌نمایش</span></div></div><div className="chat-body"><div className="chat-date">امروز</div><div className="chat-bubble">{current.greeting}</div><div className="chat-options">{current.capabilities.slice(0,3).map(x=><span key={x}>{x}</span>)}</div></div><div className="chat-compose">پیامت رو بنویس... <Send size={15}/></div></div></div><div className="preview-disclaimer">این پیش‌نمایش نمونه است؛ اتصال به تلگرام در مرحله اتصال ربات انجام می‌شود.</div></>}
      </div>
      <div className="wizard-footer"><button className="wizard-back" onClick={()=>step===1?setWizard(false):setStep(step-1)}>{step===1?'انصراف':<><ChevronRight size={16}/> مرحله قبل</>}</button>{step<3?<button className="primary-btn" onClick={()=>setStep(step+1)} disabled={step===1&&!selected}>ادامه <ChevronLeft size={16}/></button>:<button className="primary-btn" onClick={finishWizard} disabled={saving}>{saving?"در حال ذخیره...":<><Check size={17}/> ذخیره دستیار من</>}</button>}</div>
    </div></div>}
    {showConnect&&<div className="modal-backdrop" onClick={()=>setShowConnect(false)}><div className="modal" onClick={e=>e.stopPropagation()}><button className="modal-close" onClick={()=>setShowConnect(false)}>×</button><div className="modal-icon"><Bot size={24}/></div><h2>اتصال ربات تلگرام</h2><p>ذخیره تنظیمات دستیار آماده است؛ اتصال واقعی تلگرام بعد از راه‌اندازی امن webhook فعال می‌شود.</p><div className="security-hint"><ShieldCheck size={16}/> فعلاً توکن ربات را در این صفحه وارد نکن. هیچ اطلاعات حساسی درخواست یا ارسال نمی‌شود.</div><button className="primary-btn full" onClick={()=>setShowConnect(false)}>متوجه شدم</button></div></div>}
  </div>
}
