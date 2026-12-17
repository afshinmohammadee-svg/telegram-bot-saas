import {useEffect,useState} from "react";
import {ArrowLeft,ArrowUpLeft,CheckCircle2,Circle,ClipboardList,Package,Plug,Brain,Users,Building2,Sparkles,Clock3} from "lucide-react";

type Props={
  bot:any;
  businessData:any;
  integrations:any[];
  workspaceRole:string;
  setupProgress:any;
  onWizard:()=>void;
  onNavigate:(page:string)=>void;
  onBusinessTab:(tab:string)=>void;
  onAddOperator:()=>void;
};
export default function SetupGuide({bot,businessData,integrations,workspaceRole,setupProgress,onWizard,onNavigate,onBusinessTab,onAddOperator}:Props){
  const [aiEnabled,setAiEnabled]=useState(false);
  const [operatorCount,setOperatorCount]=useState(0);
  useEffect(()=>{
    // This guide is owner-only. Avoid calling the owner-only team endpoint
    // while the role is still unknown or belongs to an operator.
    if(workspaceRole!=="owner")return;
    let active=true;
    Promise.all([
      fetch("/api/ai/settings",{credentials:"same-origin"}).then(r=>r.ok?r.json():null).catch(()=>null),
      fetch("/api/business-team",{credentials:"same-origin"}).then(r=>r.ok?r.json():null).catch(()=>null)
    ]).then(([ai,team])=>{
      if(!active)return;
      setAiEnabled(ai?.settings?.enabled===true);
      setOperatorCount(Array.isArray(team?.operators)?team.operators.length:0);
    });
    return()=>{active=false};
  },[workspaceRole]);
  const info=businessData?.businessInfo||{};
  const profileDone=Boolean(bot&&String(info.name||bot.business_name||"").trim());
  const hoursDone=Array.isArray(businessData?.hours)&&businessData.hours.some((day:any)=>day.enabled===true&&day.open&&day.close);
  const catalogDone=Array.isArray(businessData?.catalogItems)&&businessData.catalogItems.length>0;
  const channelDone=integrations.some((item:any)=>item.status==="active");
  const isOwner=workspaceRole==="owner";
  const tasks:{id:string;title:string;description:string;done:boolean;icon:any;page?:string;tab?:string;action?:()=>void;actionLabel:string;optional?:boolean}[]=[
    {id:"profile",title:bot?"اطلاعات تکمیلی کسب‌وکار (اختیاری)":"دستیار کسب‌وکارت را بساز",description:bot?"در صورت نیاز، راه تماس، نشانی و معرفی مجموعه را اضافه کن؛ نام کسب‌وکار از قبل ثبت شده است.":"نوع فعالیت و نام کسب‌وکار را یک‌بار وارد کن؛ نام دستیار خودکار تنظیم می‌شود و بقیه اطلاعات اختیاری‌اند.",done:profileDone,icon:Building2,action:onWizard,actionLabel:bot?"تکمیل مشخصات":"شروع راه‌اندازی"},
    {id:"hours",title:"ساعات کاری را مشخص کن",description:"روزها و ساعت‌هایی را که مشتری می‌تواند با کسب‌وکارت در ارتباط باشد تنظیم کن.",done:hoursDone,icon:Clock3,tab:"hours",actionLabel:"تنظیم ساعات کاری"},
    {id:"catalog",title:"محصولات و خدماتت را معرفی کن",description:"هر محصول یا خدمت را با نرخ، تصویر و توضیحات ثبت کن تا دستیار اطلاعات دقیق‌تری بدهد.",done:catalogDone,icon:Package,tab:"catalog",actionLabel:"افزودن محصول یا خدمت"},
    {id:"ai",title:"هوش مصنوعی را انتخاب و آزمایش کن",description:"پاسخ نمونه بگیر، دستورالعمل را تنظیم کن و در صورت نیاز پاسخ‌گویی هوشمند را فعال کن.",done:aiEnabled,icon:Brain,page:"ai",actionLabel:"انتخاب و آزمایش مدل"},
    {id:"channels",title:"ربات کسب‌وکارت را متصل کن",description:"این مرحله اختیاری است؛ با اتصال پیام‌رسان، مشتری‌ها می‌توانند با دستیار گفتگو کنند.",done:channelDone,icon:Plug,page:"integrations",actionLabel:"اتصال پیام‌رسان",optional:true},
  ];
  const requiredTasks=tasks.filter(task=>!task.optional);
  const completed=requiredTasks.filter(task=>task.done).length;
  const next=requiredTasks.find(task=>!task.done);
  const hasDraft=!bot&&setupProgress?.draft&&Object.keys(setupProgress.draft).length>0;
  const percent=Math.round(completed/requiredTasks.length*100);
  if(!isOwner)return null;
  return <section className="portal-setup-guide" dir="rtl">
    <div className="portal-setup-head">
      <div><span className="portal-setup-kicker"><Sparkles size={14}/> راهنمای هوشمند راه‌اندازی</span><h3>قدم بعدی شما</h3><p>هر مرحله را انجام بده؛ تنظیمات بعداً هم از بخش مربوط به خودش قابل ویرایش است.</p></div>
      <div className="portal-setup-progress"><b>{completed.toLocaleString("fa-IR")} از {requiredTasks.length.toLocaleString("fa-IR")}</b><small>مرحله تکمیل‌شده</small><span><i style={{width:percent+"%"}}/></span></div>
    </div>
    {hasDraft&&<div className="portal-setup-resume"><span><ClipboardList size={18}/></span><div><b>راه‌اندازی ناتمام ذخیره شده</b><small>از همان مرحله‌ای که متوقف شدی ادامه بده؛ اطلاعات قبلی حفظ شده‌اند.</small></div><button onClick={onWizard}>ادامه راه‌اندازی <ArrowLeft size={15}/></button></div>}
    {!hasDraft&&next?<div className="portal-setup-next"><div className="portal-setup-next-icon"><next.icon size={22}/></div><div className="portal-setup-next-copy"><small>پیشنهاد بعدی</small><b>{next.title}</b><p>{next.description}</p></div><button onClick={next.action||(()=>onNavigate(next.page||"home"))}>{next.actionLabel} <ArrowUpLeft size={16}/></button></div> :!hasDraft?<div className="portal-setup-complete"><CheckCircle2 size={22}/><div><b>آفرین! راه‌اندازی پایه کامل شد.</b><small>حالا می‌توانی گفت‌وگوها را بررسی کنی و عملکرد دستیار را در عمل بسنجی.</small></div><button onClick={()=>onNavigate("messages")}>رفتن به گفت‌وگوها <ArrowLeft size={15}/></button></div>:null}
    <div className="portal-setup-tasks">{tasks.map(task=><button key={task.id} className={task.done?"is-done":""} onClick={task.action||(task.tab?()=>onBusinessTab(task.tab!):()=>onNavigate(task.page||"home"))}><span className="portal-setup-task-status">{task.done?<CheckCircle2 size={17}/>:<Circle size={17}/>}</span><task.icon size={17}/><span>{task.title}</span><small>{task.done?"تکمیل شده":task.optional?"اختیاری":task.actionLabel}</small><ArrowLeft size={14}/></button>)}</div>
    <div className="portal-setup-resume"><span><Users size={18}/></span><div><b>دعوت همکار (اختیاری)</b><small>اگر چند نفر در مدیریت کسب‌وکار همکاری می‌کنند، می‌توانی برایشان دسترسی اپراتور بسازی.</small></div><button type="button" onClick={onAddOperator}>{operatorCount>0?"مدیریت اپراتورها":"افزودن اپراتور"} <ArrowLeft size={15}/></button></div>
  </section>;
}
