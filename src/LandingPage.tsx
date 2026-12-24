import {useEffect,useRef,useState} from "react";
import {ArrowLeft,ArrowUpLeft,Bot,Check,ChevronLeft,MessageCircle,ShieldCheck,Sparkles,Users,Menu,X,Workflow,BarChart3,CalendarDays,Store} from "lucide-react";
import "./LandingPage.css";

function HeroWorkspaceVisual(){
 return <div className="hira-workspace-art" aria-hidden="true">
  <div className="hira-art-grid"/>
  <div className="hira-art-ribbon ribbon-one"/>
  <div className="hira-art-ribbon ribbon-two"/>
  <div className="hira-art-window">
   <div className="hira-art-topbar"><span className="hira-art-brand"><Bot size={15}/> هیرا همراه</span><span className="hira-art-search">جستجو در فضای کاری</span><span className="hira-art-profile">ه</span></div>
   <div className="hira-art-body">
    <aside className="hira-art-rail"><i className="active"><MessageCircle size={15}/></i><i><Users size={15}/></i><i><CalendarDays size={15}/></i><i><BarChart3 size={15}/></i></aside>
    <div className="hira-art-dashboard">
     <div className="hira-art-greeting"><div><small>نمای کلی کسب‌وکار</small><b>سلام، روزت پرانرژی ✨</b></div><span>امروز</span></div>
     <div className="hira-art-stats"><div><small>گفتگوهای فعال</small><b>۱۲۸</b><em>↑ ۱۸٪</em></div><div><small>درخواست‌های امروز</small><b>۳۶</b><em>↑ ۱۲٪</em></div><div><small>پاسخ خودکار</small><b>۹۴٪</b><em>+۶٪</em></div></div>
     <div className="hira-art-lower">
      <div className="hira-art-chart"><div className="hira-art-card-title"><b>روند ارتباط با مشتری</b><small>۷ روز اخیر</small></div><div className="hira-art-chart-lines"><i/><i/><i/></div><div className="hira-art-bars">{[32,48,39,68,54,83,62,94,72,86,58,77].map((h,i)=><span key={i} style={{height:h+"%"}}/>)}</div></div>
      <div className="hira-art-inbox"><div className="hira-art-card-title"><b>گفتگوهای اخیر</b><small>همه</small></div><div><i className="aqua">م</i><span><b>مریم احمدی</b><small>پیام جدید دریافت شد</small></span><em/></div><div><i className="violet">ع</i><span><b>علی رضایی</b><small>پاسخ دستیار ارسال شد</small></span><em/></div><div><i className="gold">س</i><span><b>سارا محمدی</b><small>درخواست ثبت شد</small></span><em/></div></div>
     </div>
    </div>
   </div>
  </div>
  <div className="hira-art-float art-float-ai"><span><Sparkles size={16}/></span><div><b>دستیار هوشمند</b><small>در حال پاسخ‌گویی</small></div><i/></div>
  <div className="hira-art-float art-float-booking"><span><CalendarDays size={16}/></span><div><b>درخواست جدید</b><small>با موفقیت ثبت شد</small></div><Check size={14}/></div>
  <div className="hira-art-node node-one"/><div className="hira-art-node node-two"/><div className="hira-art-node node-three"/>
 </div>;
}
function ScrollAtmosphere(){
 const [scene,setScene]=useState("hero");
 useEffect(()=>{
  const selectors=[
   [".hira-hero","hero"],[".hira-story-step[data-story-step='0']","inbox"],
   [".hira-story-step[data-story-step='1']","assistant"],[".hira-story-step[data-story-step='2']","workflow"],
   [".hira-platform","platform"],[".hira-industries","industries"],
   [".hira-how","how"],[".hira-final-cta","final"]
  ];
  const nodes:HTMLElement[]=[];
  selectors.forEach(([selector,name])=>{
   document.querySelectorAll<HTMLElement>(selector).forEach(node=>{node.dataset.atmosphere=name;nodes.push(node);});
  });
  const observer=new IntersectionObserver(entries=>{
   entries.forEach(entry=>{if(entry.isIntersecting)setScene((entry.target as HTMLElement).dataset.atmosphere||"hero");});
  },{rootMargin:"-43% 0px -43% 0px",threshold:0});
  nodes.forEach(node=>observer.observe(node));
  return()=>observer.disconnect();
 },[]);
 return <div className="hira-atmosphere" data-scene={scene} aria-hidden="true">
  <span className="atmosphere-wash wash-a"/><span className="atmosphere-wash wash-b"/><span className="atmosphere-wash wash-c"/>
  <span className="atmosphere-grid"/><span className="atmosphere-beam"/>
 </div>;
}

const storyScenes=[
 {tag:"۰۱ / ارتباط با مشتری",title:"همه گفتگوها، در یک نمای زنده",text:"پیام‌های ورودی از کانال‌های مختلف را کنار هم ببین؛ بدون جابه‌جایی بین پنل‌ها، هیچ مشتری‌ای منتظر نمی‌ماند.",metric:"۳ کانال متصل",caption:"یک صندوق ورودی واحد"},
 {tag:"۰۲ / دستیار هوشمند",title:"پاسخ دقیق؛ با نظارت و کنترل شما",text:"دستیار بر اساس اطلاعات کسب‌وکار پاسخ می‌دهد، منبع را می‌شناسد و هرجا نیاز باشد گفتگو را به اپراتور می‌سپارد.",metric:"۲۴/۷ پاسخ‌گویی",caption:"هوش مصنوعی در کنار تیم شما"},
 {tag:"۰۳ / عملیات و پیگیری",title:"از درخواست تا انجام کار، یک مسیر روشن",text:"رزروها، درخواست‌ها و پیگیری‌ها را در یک جریان منظم مدیریت کن؛ وضعیت هر کار همیشه مشخص است.",metric:"۰ مورد فراموش‌شده",caption:"پیگیری شفاف تا نتیجه"}
];
function ScrollStorySection(){
 const [activeScene,setActiveScene]=useState(0);
 useEffect(()=>{
  const steps=Array.from(document.querySelectorAll<HTMLElement>(".hira-story-step"));
  if(!steps.length)return;
  const observer=new IntersectionObserver(entries=>{
   entries.forEach(entry=>{
    if(entry.isIntersecting)setActiveScene(Number((entry.target as HTMLElement).dataset.storyStep)||0);
   });
  },{rootMargin:"-42% 0px -42% 0px",threshold:0});
  steps.forEach(step=>observer.observe(step));
  return()=>observer.disconnect();
 },[]);
 return <section className="hira-story" id="story">
  <div className="hira-story-heading"><span className="hira-section-kicker">یک مسیر، از پیام تا نتیجه</span><h2>کسب‌وکارت را <em>در حال حرکت ببین</em></h2><p>با اسکرول، قدم‌به‌قدم وارد بخش‌های مختلف تجربه هیرا شو.</p></div>
  <div className="hira-story-layout">
   <div className="hira-story-steps">
    {storyScenes.map((scene,index)=><article className={"hira-story-step"+(activeScene===index?" is-active":"")} data-story-step={index} key={scene.tag}>
     <span className="hira-story-tag">{scene.tag}</span><h3>{scene.title}</h3><p>{scene.text}</p><div className="hira-story-metric"><b>{scene.metric}</b><small>{scene.caption}</small></div>
    </article>)}
   </div>
   <div className="hira-story-sticky">
    <div className="hira-story-aura"/>
    <div className="hira-story-window">
     <div className="hira-story-windowbar"><span className="hira-story-lights"><i/><i/><i/></span><b>HIRA / WORKSPACE</b><span>فضای کاری من</span></div>
     <div className="hira-story-screen">
      <aside className="hira-story-sidebar"><span className="hira-story-logo"><Bot size={17}/></span><i className={activeScene===0?"selected":""}><MessageCircle size={16}/></i><i className={activeScene===1?"selected":""}><Sparkles size={16}/></i><i className={activeScene===2?"selected":""}><CalendarDays size={16}/></i><i><BarChart3 size={16}/></i></aside>
      <div className="hira-story-app">
       <div className="hira-story-app-head"><div><small>داشبورد هیرا</small><b>{activeScene===0?"صندوق ورودی":activeScene===1?"دستیار هوشمند":"درخواست‌ها و رزروها"}</b></div><span className="hira-story-avatar">ه</span></div>
       {activeScene===0?<div className="hira-story-inbox">
        <div className="hira-story-search">جستجو در گفتگوها...</div>
        <div className="hira-story-chat selected"><span className="chat-avatar aqua">م</span><div><b>مریم احمدی</b><small>سلام، برای تمدید بیمه راهنمایی می‌خواستم.</small></div><em>الان</em></div>
        <div className="hira-story-chat"><span className="chat-avatar purple">ع</span><div><b>علی رضایی</b><small>ممنون، اطلاعات کامل بود.</small></div><em>۲د</em></div>
        <div className="hira-story-chat"><span className="chat-avatar gold">س</span><div><b>سارا محمدی</b><small>امکان ثبت نوبت برای فردا هست؟</small></div><em>۵د</em></div>
        <div className="hira-story-channel-row"><span>تلگرام</span><span>بله</span><span>وب‌چت</span><b>۳ کانال فعال</b></div>
       </div>:activeScene===1?<div className="hira-story-ai">
        <div className="ai-status"><Sparkles size={15}/> دستیار هوشمند فعال <i/></div>
        <div className="ai-bubble user">شرایط تمدید بیمه من چیه؟</div>
        <div className="ai-bubble answer"><b>پاسخ هیرا</b><p>برای تمدید، کافیه شماره بیمه‌نامه و کد ملی رو ارسال کنید. همکاران ما شرایط و مبلغ به‌روز رو بررسی می‌کنن.</p><small><Check size={12}/> پاسخ بر اساس اطلاعات کسب‌وکار</small></div>
        <div className="ai-confidence"><span>اطمینان پاسخ</span><b>۹۶٪</b><i><em/></i></div>
        <div className="ai-handoff"><Users size={14}/> امکان ارجاع به اپراتور</div>
       </div>:<div className="hira-story-booking">
        <div className="booking-summary"><span><CalendarDays size={16}/> درخواست‌های امروز</span><b>۱۲ <small>درخواست</small></b></div>
        <div className="booking-row"><span className="booking-time">۱۰:۳۰</span><div><b>مشاوره تمدید بیمه</b><small>مریم احمدی</small></div><em>تأیید شد</em></div>
        <div className="booking-row"><span className="booking-time">۱۲:۰۰</span><div><b>پیگیری درخواست</b><small>علی رضایی</small></div><em className="pending">در انتظار</em></div>
        <div className="booking-row"><span className="booking-time">۱۴:۱۵</span><div><b>ثبت سفارش جدید</b><small>سارا محمدی</small></div><em>تکمیل شد</em></div>
        <div className="booking-footer"><span>وضعیت همه کارها به‌روز است</span><Check size={14}/></div>
       </div>}
      </div>
     </div>
    </div>
    <div className="hira-story-float"><span><ShieldCheck size={16}/></span><div><b>همه‌چیز تحت کنترل</b><small>به‌روزرسانی لحظه‌ای</small></div></div>
   </div>
  </div>
 </section>;
}

const features=[
 {icon:MessageCircle,title:"صندوق ورودی یکپارچه",text:"گفتگوهای کانال‌های مختلف را یک‌جا ببین، پاسخ بده و پیگیری کن."},
 {icon:Sparkles,title:"دستیار هوشمند کسب‌وکار",text:"پاسخ‌گویی بر پایه اطلاعات واقعی مجموعه؛ با ارجاع امن به اپراتور."},
 {icon:Users,title:"مدیریت مشتریان",text:"تاریخچه ارتباط، یادداشت‌ها و درخواست‌های هر مشتری در یک پرونده."},
 {icon:CalendarDays,title:"رزرو و زمان‌بندی",text:"خدمات، ساعات کاری، ظرفیت و درخواست‌های رزرو را مدیریت کن."},
 {icon:Workflow,title:"اتوماسیون کارها",text:"پیگیری‌ها و کارهای تکراری را منظم کن تا هیچ درخواستی جا نماند."},
 {icon:BarChart3,title:"نمای مدیریتی",text:"وضعیت گفتگوها، مشتریان و عملکرد کسب‌وکار را شفاف ببین."}
];
const industries=[{icon:ShieldCheck,name:"نمایندگی بیمه",desc:"استعلام، تمدید و پیگیری"},{icon:Store,name:"فروشگاه",desc:"محصول، سفارش و پشتیبانی"},{icon:CalendarDays,name:"سالن و کلینیک",desc:"خدمات و نوبت‌دهی"},{icon:Users,name:"خدمات و آموزش",desc:"مشاوره و ثبت درخواست"}];

export default function LandingPage(){
 const [menuOpen,setMenuOpen]=useState(false);
 const [scrolled,setScrolled]=useState(false);
 useEffect(()=>{const onScroll=()=>setScrolled(window.scrollY>24);onScroll();window.addEventListener("scroll",onScroll,{passive:true});return()=>window.removeEventListener("scroll",onScroll)},[]);
 useEffect(()=>{
  const root=document.querySelector(".hira-landing");if(!root)return;
  const selectors=[
   ".hira-hero-copy > *",".hira-hero-visual .hira-float-card",".hira-hero-bottom > *",
   ".hira-section-heading > *",".hira-feature-card",".hira-industry",
   ".hira-how-copy > *",".hira-steps > div",".hira-final-cta > *"
  ];
  const targets=Array.from(root.querySelectorAll<HTMLElement>(selectors.join(",")));
  targets.forEach((node,index)=>{
   node.classList.add("hira-motion-item");
   node.style.setProperty("--hira-motion-delay",`${Math.min(index%6,5)*85}ms`);
  });
  const observer=new IntersectionObserver(entries=>{
   entries.forEach(entry=>{
    if(entry.isIntersecting){
     entry.target.classList.add("is-in-view");
     observer.unobserve(entry.target);
    }
   });
  },{threshold:.14,rootMargin:"0px 0px -7% 0px"});
  targets.forEach(node=>observer.observe(node));
  const heroTargets=root.querySelectorAll<HTMLElement>(".hira-hero-copy > *, .hira-hero-visual .hira-float-card, .hira-hero-bottom > *");
  heroTargets.forEach(node=>node.classList.add("is-in-view"));
  return()=>observer.disconnect();
 },[]);
 const progressRef=useRef<HTMLDivElement|null>(null);
 useEffect(()=>{
  const bar=progressRef.current;if(!bar)return;
  let frame=0;
  const update=()=>{
   cancelAnimationFrame(frame);
   frame=requestAnimationFrame(()=>{
    const max=document.documentElement.scrollHeight-window.innerHeight;
    const progress=max>0?Math.min(1,Math.max(0,window.scrollY/max)):0;
    bar.style.transform=`scaleX(${progress})`;
   });
  };
  update();window.addEventListener("scroll",update,{passive:true});window.addEventListener("resize",update);
  return()=>{cancelAnimationFrame(frame);window.removeEventListener("scroll",update);window.removeEventListener("resize",update)};
 },[]);
 const curtainRef=useRef<HTMLDivElement|null>(null);
 const curtainBusyRef=useRef(false);
 useEffect(()=>{
  const handleCurtainNavigation=(event:MouseEvent)=>{
   const target=event.target as HTMLElement|null;
   const link=target?.closest<HTMLAnchorElement>('a[href^="#"]');
   if(!link||!link.hash||link.hash==="#")return;
   const destination=document.getElementById(decodeURIComponent(link.hash.slice(1)));
   if(!destination)return;
   event.preventDefault();
   if(curtainBusyRef.current)return;\n   if(window.matchMedia("(prefers-reduced-motion: reduce)").matches){destination.scrollIntoView({behavior:"auto",block:"start"});window.history.replaceState(null,"",link.hash);return;}
   curtainBusyRef.current=true;
   setMenuOpen(false);
   const curtain=curtainRef.current;
   if(!curtain){destination.scrollIntoView({behavior:"smooth",block:"start"});curtainBusyRef.current=false;return;}
   curtain.classList.remove("is-opening");
   curtain.classList.add("is-closing");
   window.setTimeout(()=>{
    const navOffset=window.matchMedia("(max-width: 680px)").matches?76:86;
    const top=destination.getBoundingClientRect().top+window.scrollY-navOffset;
    window.scrollTo({top,behavior:"auto"});
    window.history.replaceState(null,"",link.hash);
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
     curtain.classList.remove("is-closing");
     curtain.classList.add("is-opening");
     window.setTimeout(()=>{
      curtain.classList.remove("is-opening");
      curtainBusyRef.current=false;
     },520);
    }));
   },420);
  };
  document.addEventListener("click",handleCurtainNavigation);
  return()=>document.removeEventListener("click",handleCurtainNavigation);
 },[]);
 const go=(mode:"login"|"signup"="signup")=>{window.location.href=mode==="signup"?"/login?mode=signup":"/login"};
 return <main className="hira-landing" dir="rtl">\n  <div className="hira-scroll-progress" ref={progressRef} aria-hidden="true"/><div className="hira-page-curtain" ref={curtainRef} aria-hidden="true"><span className="curtain-brand-mark"><Bot size={25}/></span><span className="curtain-brand-line"/></div>\n  <ScrollAtmosphere/>
  <header className={"hira-nav"+(scrolled?" is-scrolled":"")}><a className="hira-brand" href="/" aria-label="هیرا همراه"><span className="hira-brand-mark"><Bot size={23}/></span><span><b>هیرا همراه</b><small>مدیریت هوشمند کسب‌وکار</small></span></a>
   <nav className={menuOpen?"is-open":""}><a href="#platform" onClick={()=>setMenuOpen(false)}>امکانات</a><a href="#industries" onClick={()=>setMenuOpen(false)}>برای کسب‌وکارها</a><a href="#how" onClick={()=>setMenuOpen(false)}>نحوه کار</a></nav>
   <div className="hira-nav-actions"><button className="hira-login" onClick={()=>go("login")}>ورود</button><button className="hira-nav-cta" onClick={()=>go("signup")}>شروع رایگان <ArrowUpLeft size={16}/></button></div>
   <button className="hira-menu-toggle" onClick={()=>setMenuOpen(v=>!v)} aria-label={menuOpen?"بستن منو":"باز کردن منو"}>{menuOpen?<X/>:<Menu/>}</button>
  </header>
  <section className="hira-hero">
   <div className="hira-hero-grid"><div className="hira-hero-copy">
    <div className="hira-eyebrow"><span className="hira-live-dot"/> مرکز فرماندهی هوشمند کسب‌وکار شما</div>
    <h1>همه ارتباطات کسب‌وکارت،<br/><em>یک‌جا و هوشمند.</em></h1>
    <p className="hira-hero-lead">از اولین پیام مشتری تا فروش، رزرو و پیگیری؛ هیرا همراه کمک می‌کند ارتباط با مشتری‌ها را ساده‌تر، سریع‌تر و حرفه‌ای‌تر مدیریت کنی.</p>
    <div className="hira-hero-actions"><button className="hira-primary-cta" onClick={()=>go("signup")}>رایگان شروع کن <ArrowLeft size={18}/></button><a className="hira-secondary-cta" href="#platform">امکانات را ببین <ChevronLeft size={17}/></a></div>
    <div className="hira-trust-row"><span><Check size={15}/> راه‌اندازی بدون کدنویسی</span><span><Check size={15}/> مناسب تیم‌های کوچک و بزرگ</span></div>
   </div>
   <div className="hira-hero-visual"><HeroWorkspaceVisual/>
   </div></div>
   <div className="hira-hero-bottom"><span>یک تجربه یکپارچه برای رشد پایدار</span><div><i/><i/><i/><i/></div><span>از گفتگو تا وفاداری مشتری</span></div>
  </section>
  <ScrollStorySection/>\n  <section className="hira-platform" id="platform"><div className="hira-section-heading"><span className="hira-section-kicker">یک ابزار، چندین امکان</span><h2>مدیریت کسب‌وکار، <em>بدون پراکندگی</em></h2><p>به‌جای چند ابزار جداگانه، کارهای مهم روزانه را در یک فضای منظم انجام بده.</p></div>
   <div className="hira-feature-grid">{features.map((item,index)=><article className="hira-feature-card" key={item.title}><span className="hira-feature-icon"><item.icon size={21}/></span><small>۰{index+1}</small><h3>{item.title}</h3><p>{item.text}</p><span className="hira-feature-arrow"><ArrowLeft size={16}/></span></article>)}</div>
  </section>
  <section className="hira-industries" id="industries"><div className="hira-industries-inner"><div className="hira-section-heading align-right"><span className="hira-section-kicker">برای مدل‌های مختلف کسب‌وکار</span><h2>با روش کار <em>شما هماهنگ می‌شود</em></h2><p>از ابتدا بر اساس نوع فعالیت، تجربه و راهنمای متناسب دریافت کن.</p></div><div className="hira-industry-grid">{industries.map(item=><div className="hira-industry" key={item.name}><span><item.icon size={20}/></span><div><b>{item.name}</b><small>{item.desc}</small></div><ArrowLeft size={16}/></div>)}</div></div></section>
  <section className="hira-how" id="how"><div className="hira-how-copy"><span className="hira-section-kicker">شروعی ساده و سریع</span><h2>از راه‌اندازی تا<br/><em>مدیریت هوشمند</em></h2><p>بدون درگیری با تنظیمات پیچیده، فضای کاری خودت را بساز و قدم‌به‌قدم امکانات موردنیاز را فعال کن.</p><button className="hira-primary-cta" onClick={()=>go("signup")}>ساخت فضای کاری <ArrowLeft size={18}/></button></div><div className="hira-steps"><div><b>۰۱</b><span><strong>نوع کسب‌وکار را انتخاب کن</strong><small>قالب و امکانات متناسب با فعالیتت</small></span></div><div><b>۰۲</b><span><strong>اطلاعات و خدمات را وارد کن</strong><small>مشخصات، ساعات کاری و فهرست خدمات</small></span></div><div><b>۰۳</b><span><strong>کانال ارتباطی را متصل کن</strong><small>گفتگوها را از یک نقطه مدیریت کن</small></span></div></div></section>
  <section className="hira-final-cta"><div className="hira-cta-glow"/><span className="hira-section-kicker">قدم بعدی، ساده‌تر از چیزی است که فکر می‌کنی</span><h2>برای ارتباط بهتر با مشتری‌ها<br/><em>آماده‌ای؟</em></h2><p>فضای کاری خودت را بساز و مدیریت هوشمند را شروع کن.</p><button className="hira-primary-cta" onClick={()=>go("signup")}>شروع رایگان <ArrowLeft size={18}/></button><small>بدون نیاز به کارت بانکی برای شروع آزمایشی</small></section>
  <footer className="hira-footer"><a className="hira-brand" href="#"><span className="hira-brand-mark"><Bot size={21}/></span><span><b>هیرا همراه</b><small>همراه هوشمند کسب‌وکار شما</small></span></a><span>© هیرا همراه · همه حقوق محفوظ است</span><a href="/login">ورود به پنل <ArrowUpLeft size={14}/></a></footer>
 </main>;
}
