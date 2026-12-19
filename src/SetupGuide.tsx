import {useEffect,useState} from "react";
import {ArrowLeft,ArrowUpLeft,CheckCircle2,ChevronDown,ChevronUp,Circle,Clock3,Package,Plug,Sparkles,Brain,Building2,Users} from "lucide-react";

type Props={bot:any;businessData:any;integrations:any[];workspaceRole:string;setupProgress:any;onWizard:()=>void;onNavigate:(page:string)=>void;onBusinessTab:(tab:string)=>void;onAddOperator:()=>void};
export default function SetupGuide({bot,businessData,integrations,workspaceRole,setupProgress,onWizard,onNavigate,onBusinessTab,onAddOperator}:Props){
  const [aiEnabled,setAiEnabled]=useState(false);
  const [expanded,setExpanded]=useState(false);
  useEffect(()=>{
    if(workspaceRole!=="owner")return;
    let active=true;
    fetch("/api/ai/settings",{credentials:"same-origin"}).then(r=>r.ok?r.json():null).then(d=>{if(active)setAiEnabled(d?.settings?.enabled===true)}).catch(()=>{});
    return()=>{active=false};
  },[workspaceRole]);
  const info=businessData?.businessInfo||{};
  const profileDone=Boolean(bot&&String(info.name||bot.business_name||"").trim());
  const hoursDone=Array.isArray(businessData?.hours)&&businessData.hours.some((day:any)=>day.enabled===true&&day.open&&day.close);
  const catalogDone=Array.isArray(businessData?.catalogItems)&&businessData.catalogItems.length>0;
  const channelDone=integrations.some((item:any)=>item.status==="active");
  const tasks:{id:string;title:string;description:string;done:boolean;icon:any;action?:()=>void;tab?:string;page?:string;label:string;optional?:boolean}[]=[
    {id:"profile",title:bot?"مشخصات کسب‌وکار":"ساخت دستیار",description:bot?"اطلاعات تماس و معرفی مجموعه را تکمیل کن.":"نوع فعالیت و نام کسب‌وکار را ثبت کن.",done:profileDone,icon:Building2,action:onWizard,label:bot?"ویرایش مشخصات":"شروع راه‌اندازی"},
    {id:"hours",title:"ساعات کاری",description:"زمان پاسخ‌گویی یا پذیرش مشتری را مشخص کن.",done:hoursDone,icon:Clock3,tab:"hours",label:"تنظیم ساعات"},
    {id:"catalog",title:"محصولات و خدمات",description:"موارد قابل ارائه و قیمت‌ها را ثبت کن.",done:catalogDone,icon:Package,tab:"catalog",label:"مدیریت فهرست"},
    {id:"ai",title:"پاسخ‌گویی هوشمند",description:"مدل و دستورالعمل پاسخ‌گویی را تنظیم کن.",done:aiEnabled,icon:Brain,page:"ai",label:"تنظیم دستیار"},
    {id:"channels",title:"اتصال پیام‌رسان",description:"برای ارتباط مشتری‌ها، یک کانال متصل کن.",done:channelDone,icon:Plug,page:"integrations",label:"اتصال کانال",optional:true}
  ];
  const required=tasks.filter(x=>!x.optional);
  const completed=required.filter(x=>x.done).length;
  const next=required.find(x=>!x.done);
  const hasDraft=!bot&&setupProgress?.draft&&Object.keys(setupProgress.draft).length>0;
  const percent=Math.round(completed/required.length*100);
  if(workspaceRole!=="owner")return null;
  return <section className="portal-setup-compact" dir="rtl" aria-labelledby="portal-setup-title">
    <div className="portal-setup-compact-head">
      <div><span className="portal-setup-compact-kicker"><Sparkles size={14}/> راه‌اندازی</span><h2 id="portal-setup-title">کسب‌وکارت را آماده کن</h2><p>{completed.toLocaleString("fa-IR")} از {required.length.toLocaleString("fa-IR")} مرحله اصلی انجام شده</p></div>
      <div className="portal-setup-compact-progress"><b>{percent.toLocaleString("fa-IR")}٪</b><span><i style={{width:percent+"%"}}/></span></div>
    </div>
    {hasDraft?<div className="portal-setup-compact-next"><span><Clock3 size={19}/></span><div><b>راه‌اندازی ناتمام ذخیره شده</b><small>از همان‌جا که متوقف شدی ادامه بده.</small></div><button onClick={onWizard}>ادامه <ArrowUpLeft size={15}/></button></div>:next?<div className="portal-setup-compact-next"><span><next.icon size={19}/></span><div><small>قدم پیشنهادی بعدی</small><b>{next.title}</b><small>{next.description}</small></div><button onClick={next.action||(()=>next.tab?onBusinessTab(next.tab):onNavigate(next.page||"home"))}>{next.label} <ArrowLeft size={15}/></button></div>:<div className="portal-setup-compact-done"><CheckCircle2 size={19}/><span>راه‌اندازی اصلی کامل شده؛ حالا می‌توانی روی ارتباط با مشتری‌ها تمرکز کنی.</span></div>}
    <button className="portal-setup-compact-toggle" type="button" aria-expanded={expanded} onClick={()=>setExpanded(x=>!x)}>{expanded?"بستن مراحل":"نمایش همه مراحل"} {expanded?<ChevronUp size={15}/>:<ChevronDown size={15}/>}</button>
    {expanded&&<div className="portal-setup-compact-list">{tasks.map(task=><button key={task.id} className={task.done?"is-done":""} onClick={task.action||(task.tab?()=>onBusinessTab(task.tab!):()=>onNavigate(task.page||"home"))}><span>{task.done?<CheckCircle2 size={17}/>:<Circle size={17}/>}</span><span><b>{task.title}</b><small>{task.description}</small></span><em>{task.done?"انجام شده":task.label}</em><ArrowLeft size={14}/></button>)}<button className="portal-setup-team-link" onClick={onAddOperator}><Users size={16}/> مدیریت همکاران <ArrowLeft size={14}/></button></div>}
  </section>;
}
