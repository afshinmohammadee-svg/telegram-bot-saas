import {useEffect,useRef,useState} from "react";
import {ArrowLeft,BellRing,CalendarClock,Check,CheckCircle2,Clock3,CreditCard,MessageCircle,PlugZap,RefreshCw,ShoppingBag,UserRound,X} from "lucide-react";

type Props={overview:any;loading:boolean;error:boolean;onRetry:()=>void;onNavigate:(page:string)=>void;isSalon?:boolean;timezone?:string};
function dateLabel(value:any){
  if(!value)return "";
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))return "";
  return new Intl.DateTimeFormat("fa-IR",{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"}).format(date);
}
const orderStatusLabel:Record<string,string>={new:"جدید",confirmed:"تأییدشده",processing:"در حال آماده‌سازی",ready:"آماده تحویل",completed:"تکمیل‌شده",cancelled:"لغوشده"};
const channelLabel:Record<string,string>={telegram:"تلگرام",bale:"بله",rubika:"روبیکا",instagram:"اینستاگرام"};

export default function DashboardActionCenter({overview,loading,error,onRetry,onNavigate,isSalon=false,timezone="Asia/Tehran"}:Props){
  const [orders,setOrders]=useState<any[]>([]);
  const [reservations,setReservations]=useState<any[]>([]);
  const [integrations,setIntegrations]=useState<any[]>([]);
  const [leads,setLeads]=useState<any[]>([]);
  const [notifications,setNotifications]=useState<any[]>([]);
  const [visible,setVisible]=useState({orders:false,reservations:false,integrations:false,crm:false,notifications:false});
  const [resourceErrors,setResourceErrors]=useState({orders:false,reservations:false,integrations:false,crm:false,notifications:false});
  const [extraLoading,setExtraLoading]=useState(true);
  const [notificationBusy,setNotificationBusy]=useState<string|null>(null);
  const [notificationActionError,setNotificationActionError]=useState("");
  const loadRequestRef=useRef(0);

  async function loadExtra(isActive:()=>boolean=()=>true){
    const requestId=++loadRequestRef.current;
    setExtraLoading(true);
    setResourceErrors({orders:false,reservations:false,integrations:false,crm:false,notifications:false});
    const read=async(path:string)=>{
      try{const response=await fetch(path,{credentials:"same-origin"});if(!response.ok)return {ok:false,status:response.status,data:null};return {ok:true,status:response.status,data:await response.json()};}
      catch{return {ok:false,status:0,data:null};}
    };
    try{
      const [o,r,i,c,n]=await Promise.all([read("/api/business-orders"),read("/api/business-reservations"),read("/api/integrations"),read("/api/crm/leads"),read("/api/notifications")]);
      if(!isActive()||requestId!==loadRequestRef.current)return;
      const available=(result:{ok:boolean;status:number})=>result.ok||![403,404].includes(result.status);
      setVisible({orders:available(o),reservations:available(r),integrations:available(i),crm:available(c),notifications:available(n)});
      setResourceErrors({orders:!o.ok&&available(o),reservations:!r.ok&&available(r),integrations:!i.ok&&available(i),crm:!c.ok&&available(c),notifications:!n.ok&&available(n)});
      setOrders(o.ok&&Array.isArray(o.data?.orders)?o.data.orders:[]);
      setReservations(r.ok&&Array.isArray(r.data?.reservations)?r.data.reservations:[]);
      setIntegrations(i.ok&&Array.isArray(i.data?.integrations)?i.data.integrations:[]);
      setLeads(c.ok&&Array.isArray(c.data?.leads)?c.data.leads:[]);
      setNotifications(n.ok&&Array.isArray(n.data?.notifications)?n.data.notifications:[]);
    }finally{if(isActive()&&requestId===loadRequestRef.current)setExtraLoading(false);}
  }
  useEffect(()=>{let active=true;void loadExtra(()=>active);return()=>{active=false};},[]);

  async function updateReminder(id:string,action:"read"|"done"|"cancel"){
    if(notificationBusy)return;
    if(action==="cancel"&&!window.confirm("موعد پیگیری این مشتری لغو شود؟ این کار یادآوری را می‌بندد و تاریخ پیگیری را از پرونده حذف می‌کند."))return;
    setNotificationBusy(id);setNotificationActionError("");
    try{
      const response=await fetch("/api/notifications",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify({id,action})});
      const result=await response.json().catch(()=>({}));
      if(!response.ok)throw new Error(result?.error||"ثبت تغییر یادآوری انجام نشد.");
      if(action==="read"){
        setNotifications(current=>current.map(item=>item.id===id?{...item,read_at:item.read_at||new Date().toISOString()}:item));
      }else{
        setNotifications(current=>current.filter(item=>item.id!==id));
        if(result?.leadId&&!result?.stale)setLeads(current=>current.map(item=>item.id===result.leadId?{...item,next_followup_at:null}:item));
        if(result?.stale)void loadExtra();
      }
    }catch(error){setNotificationActionError(error instanceof Error?error.message:"ثبت تغییر یادآوری انجام نشد.");}
    finally{setNotificationBusy(null);}
  }

  const requests=Array.isArray(overview?.requests)?overview.requests:[];
  const conversations=(Array.isArray(overview?.conversations)?overview.conversations:[]).filter((x:any)=>x.status==="open");
  const openOrders=orders.filter(x=>!["completed","cancelled"].includes(String(x.status||"")));
  const pendingReservations=reservations.filter(x=>x.status==="requested");
  const depositReviewReservations=reservations.filter(x=>x.deposit_status==="submitted");
  const dateKey=(value:Date|string)=>{const date=value instanceof Date?value:new Date(value);if(Number.isNaN(date.getTime()))return "";const parts=new Intl.DateTimeFormat("en-CA",{timeZone:timezone||"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);const part=(type:string)=>parts.find(x=>x.type===type)?.value||"";return part("year")+"-"+part("month")+"-"+part("day")};
  const todayKey=dateKey(new Date()),monthKey=todayKey.slice(0,7);
  const todayReservations=reservations.filter(x=>x.starts_at&&dateKey(x.starts_at)===todayKey&&x.status!=="cancelled");
  const completedThisMonth=reservations.filter(x=>x.starts_at&&dateKey(x.starts_at).startsWith(monthKey)&&x.status==="completed");
  const channelIssues=integrations.filter(x=>x.status!=="active");
  const overdue=leads.filter(x=>x.next_followup_at&&new Date(x.next_followup_at).getTime()<=Date.now()&&!["won","lost"].includes(String(x.stage)));
  const followupNotifications=notifications.filter(x=>x.kind==="crm_followup_due");
  const rows:{key:string;title:string;detail:string;time:string;page:string;icon:any;notificationId?:string;readAt?:string|null}[]=[
    ...requests.slice(0,2).map((x:any)=>({key:"request-"+x.id,title:x.customer||"مشتری",detail:x.handoff_reason||"درخواست ارجاع‌شده",time:dateLabel(x.handoff_requested_at||x.last_message_at),page:"requests",icon:UserRound})),
    ...conversations.slice(0,2).map((x:any)=>({key:"conversation-"+x.id,title:x.customer||"مشتری",detail:x.last_message||"گفت‌وگوی باز",time:dateLabel(x.last_message_at),page:"messages",icon:MessageCircle})),
    ...(visible.reservations?pendingReservations.slice(0,2).map((x:any)=>({key:"reservation-"+x.id,title:x.customer_name||"مشتری",detail:x.service_name||"رزرو در انتظار تأیید",time:dateLabel(x.starts_at),page:"orders",icon:CalendarClock})):[]),
    ...(visible.reservations?depositReviewReservations.slice(0,2).map((x:any)=>({key:"deposit-"+x.id,title:x.customer_name||"مشتری",detail:"رسید بیعانه در انتظار بررسی · "+(x.service_name||"نوبت"),time:dateLabel(x.deposit_submitted_at||x.starts_at),page:"orders",icon:CreditCard})):[]),
    ...(!isSalon&&visible.orders?openOrders.slice(0,2).map((x:any)=>({key:"order-"+x.id,title:x.order_number||x.customer_name||"سفارش",detail:(x.customer_name||"مشتری")+" · "+(orderStatusLabel[x.status]||x.status||"در انتظار"),time:dateLabel(x.created_at),page:"orders",icon:ShoppingBag})):[]),
    ...(visible.crm&&visible.notifications&&followupNotifications.length?followupNotifications.slice(0,2).map((x:any)=>({key:"followup-notification-"+x.id,title:x.title||"یادآوری پیگیری",detail:x.body||"موعد پیگیری مشتری رسیده است.",time:dateLabel(x.created_at),page:"customers",icon:BellRing,notificationId:String(x.id),readAt:x.read_at||null})):visible.crm?overdue.slice(0,2).map((x:any)=>({key:"lead-"+x.id,title:x.display_name||"مشتری",detail:x.notes||"پیگیری سررسیدشده",time:dateLabel(x.next_followup_at),page:"customers",icon:Clock3})):[]),
    ...(visible.integrations?channelIssues.slice(0,2).map((x:any)=>({key:"channel-"+x.id,title:channelLabel[x.channel]||x.channel||"کانال",detail:"اتصال نیازمند بررسی",time:"",page:"integrations",icon:PlugZap})):[])
  ];
  const visibleReservations=visible.reservations?pendingReservations.length:0;
  const visibleDepositReviews=visible.reservations?depositReviewReservations.length:0;
  const visibleOrders=visible.orders?openOrders.length:0;
  const visibleFollowups=visible.crm?Math.max(overdue.length,visible.notifications?followupNotifications.length:0):0;
  const visibleChannelIssues=visible.integrations?channelIssues.length:0;
  const total=requests.length+conversations.length+visibleReservations+visibleDepositReviews+visibleOrders+visibleFollowups+visibleChannelIssues;
  const busy=loading||extraLoading;
  const failures=error||Object.values(resourceErrors).some(Boolean);
  return <section className="portal-workbench" dir="rtl" aria-labelledby="portal-workbench-title">
    <header className="portal-workbench-head">
      <div><span className="portal-workbench-kicker">میز کار</span><h2 id="portal-workbench-title">کارهای امروز</h2><p>فقط مواردی که به رسیدگی نیاز دارند.</p></div>
      <button type="button" className="portal-workbench-link" onClick={()=>onNavigate("messages")}>صندوق گفتگوها <ArrowLeft size={15}/></button>
    </header>
    {busy?<div className="portal-workbench-loading" role="status">در حال بررسی موارد باز…</div>:error?<div className="portal-workbench-empty is-error"><span><RefreshCw size={19}/></span><b>اطلاعات داشبورد دریافت نشد.</b><button onClick={onRetry}>تلاش دوباره</button></div>:total===0&&!failures&&!isSalon?<div className="portal-workbench-empty"><span><CheckCircle2 size={22}/></span><div><b>همه‌چیز مرتب است.</b><small>در حال حاضر کار فوری برای رسیدگی نداری.</small></div></div>:<div className="portal-workbench-content">
      {isSalon?<div className="portal-workbench-salon-metrics">
        <button type="button" onClick={()=>onNavigate("orders")}><CalendarClock size={18}/><b>{visible.reservations&&!resourceErrors.reservations?todayReservations.length.toLocaleString("fa-IR"):"—"}</b><small>نوبت‌های امروز</small></button>
        <button type="button" onClick={()=>onNavigate("orders")}><Clock3 size={18}/><b>{visible.reservations&&!resourceErrors.reservations?pendingReservations.length.toLocaleString("fa-IR"):"—"}</b><small>در انتظار تأیید</small></button>
        <button type="button" onClick={()=>onNavigate("orders")}><CreditCard size={18}/><b>{visible.reservations&&!resourceErrors.reservations?depositReviewReservations.length.toLocaleString("fa-IR"):"—"}</b><small>رسید بیعانه برای بررسی</small></button>
        <button type="button" onClick={()=>onNavigate("orders")}><CheckCircle2 size={18}/><b>{visible.reservations&&!resourceErrors.reservations?completedThisMonth.length.toLocaleString("fa-IR"):"—"}</b><small>خدمت انجام‌شده در این ماه</small></button>
      </div>:<div className="portal-workbench-summary">
        <span><b>{(requests.length+conversations.length).toLocaleString("fa-IR")}</b><small>گفت‌وگو و درخواست</small></span>
        <span><b>{(visibleReservations+visibleOrders).toLocaleString("fa-IR")}</b><small>رزرو و سفارش باز</small></span>
        <span><b>{(visibleFollowups+visibleChannelIssues).toLocaleString("fa-IR")}</b><small>پیگیری، اعلان و اتصال</small></span>
      </div>}
      {rows.length>0&&<div className="portal-workbench-list">{rows.slice(0,6).map(row=>row.notificationId?<div className="portal-workbench-row-wrap" key={row.key}>
        <button type="button" className="portal-workbench-row portal-workbench-row-open" onClick={()=>onNavigate(row.page)}>
          <span className="portal-workbench-row-icon"><row.icon size={17}/></span><span className="portal-workbench-row-copy"><b>{row.title}</b><small>{row.detail}</small></span>{row.time&&<time>{row.time}</time>}<ArrowLeft size={15}/>
        </button>
        <div className="portal-workbench-row-actions" aria-label="عملیات یادآوری">
          {!row.readAt&&<button type="button" title="علامت‌گذاری به‌عنوان خوانده‌شده" aria-label="علامت‌گذاری به‌عنوان خوانده‌شده" disabled={notificationBusy===row.notificationId} onClick={()=>void updateReminder(row.notificationId!,"read")}><Check size={15}/></button>}
          <button type="button" title="ثبت انجام پیگیری" aria-label="ثبت انجام پیگیری" disabled={notificationBusy===row.notificationId} onClick={()=>void updateReminder(row.notificationId!,"done")}><CheckCircle2 size={15}/></button>
          <button type="button" title="لغو پیگیری" aria-label="لغو پیگیری" disabled={notificationBusy===row.notificationId} onClick={()=>void updateReminder(row.notificationId!,"cancel")}><X size={15}/></button>
        </div>
      </div>:<button type="button" className="portal-workbench-row" key={row.key} onClick={()=>onNavigate(row.page)}><span className="portal-workbench-row-icon"><row.icon size={17}/></span><span className="portal-workbench-row-copy"><b>{row.title}</b><small>{row.detail}</small></span>{row.time&&<time>{row.time}</time>}<ArrowLeft size={15}/></button>)}</div>}
      {notificationActionError&&<p className="portal-workbench-warning" role="alert">{notificationActionError}</p>}
      {failures&&<p className="portal-workbench-warning">بعضی اطلاعات دریافت نشدند. <button onClick={()=>void loadExtra()}>تلاش دوباره</button></p>}
      <footer className="portal-workbench-shortcuts"><button onClick={()=>onNavigate(isSalon?"salon":"orders")}>{isSalon?"مدیریت سالن":"سفارش‌ها و رزروها"}</button><button onClick={()=>onNavigate("customers")}>مشتریان</button><button onClick={()=>onNavigate("integrations")}>اتصال کانال‌ها</button></footer>
    </div>}
  </section>;
}
