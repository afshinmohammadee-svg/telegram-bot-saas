import {useEffect,useState} from "react";
import {ArrowLeft,CalendarClock,Clock3,Inbox,MessageCircle,PlugZap,RefreshCw,ShoppingBag,UserRound} from "lucide-react";

type Props={overview:any;loading:boolean;error:boolean;onRetry:()=>void;onNavigate:(page:string)=>void};
function dateLabel(value:any){
  if(!value)return "";
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))return "";
  return new Intl.DateTimeFormat("fa-IR",{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"}).format(date);
}
const orderStatusLabel:Record<string,string>={new:"جدید",confirmed:"تأییدشده",processing:"در حال آماده‌سازی",ready:"آماده تحویل",completed:"تکمیل‌شده",cancelled:"لغوشده"};
const channelLabel:Record<string,string>={telegram:"تلگرام",bale:"بله",rubika:"روبیکا",instagram:"اینستاگرام"};
export default function DashboardActionCenter({overview,loading,error,onRetry,onNavigate}:Props){
  const [orders,setOrders]=useState<any[]>([]);
  const [reservations,setReservations]=useState<any[]>([]);
  const [integrations,setIntegrations]=useState<any[]>([]);
  const [leads,setLeads]=useState<any[]>([]);
  const [crmVisible,setCrmVisible]=useState(false);
  const [ordersVisible,setOrdersVisible]=useState(false);
  const [reservationsVisible,setReservationsVisible]=useState(false);
  const [integrationsVisible,setIntegrationsVisible]=useState(false);
  const [resourceErrors,setResourceErrors]=useState({orders:false,reservations:false,integrations:false,crm:false});
  const [extraLoading,setExtraLoading]=useState(true);

  async function loadExtra(isActive:()=>boolean=()=>true){
    setExtraLoading(true);
    setResourceErrors({orders:false,reservations:false,integrations:false,crm:false});
    const read=async(path:string)=>{
      try{
        const response=await fetch(path,{credentials:"same-origin"});
        if(!response.ok)return {ok:false,status:response.status,data:null};
        return {ok:true,status:response.status,data:await response.json()};
      }catch{return {ok:false,status:0,data:null};}
    };
    try{
      const [orderResult,reservationResult,integrationResult,crmResult]=await Promise.all([
        read("/api/business-orders"),
        read("/api/business-reservations"),
        read("/api/integrations"),
        read("/api/crm/leads")
      ]);
      if(!isActive())return;
      const available=(result:{ok:boolean;status:number})=>result.ok||![403,404].includes(result.status);
      setOrdersVisible(available(orderResult));
      setReservationsVisible(available(reservationResult));
      setIntegrationsVisible(available(integrationResult));
      setCrmVisible(available(crmResult));
      setResourceErrors({
        orders:!orderResult.ok&&available(orderResult),
        reservations:!reservationResult.ok&&available(reservationResult),
        integrations:!integrationResult.ok&&available(integrationResult),
        crm:!crmResult.ok&&available(crmResult)
      });
      if(orderResult.ok)setOrders(Array.isArray(orderResult.data?.orders)?orderResult.data.orders:[]);
      if(reservationResult.ok)setReservations(Array.isArray(reservationResult.data?.reservations)?reservationResult.data.reservations:[]);
      if(integrationResult.ok)setIntegrations(Array.isArray(integrationResult.data?.integrations)?integrationResult.data.integrations:[]);
      if(crmResult.ok)setLeads(Array.isArray(crmResult.data?.leads)?crmResult.data.leads:[]);
    }finally{if(isActive())setExtraLoading(false);}
  }

  useEffect(()=>{
    let active=true;
    void loadExtra(()=>active);
    return()=>{active=false};
  },[]);

  const requests=Array.isArray(overview?.requests)?overview.requests:[];
  const conversations=(Array.isArray(overview?.conversations)?overview.conversations:[]).filter((item:any)=>item.status==="open");
  const openOrders=orders.filter(item=>!["completed","cancelled"].includes(String(item.status||"")));
  const pendingReservations=reservations.filter(item=>item.status==="requested");
  const channelIssues=integrations.filter(item=>item.status!=="active");
  const overdueFollowups=leads.filter(item=>item.next_followup_at&&new Date(item.next_followup_at).getTime()<=Date.now()&&!["won","lost"].includes(String(item.stage)));
  const total=requests.length+conversations.length+openOrders.length+pendingReservations.length+overdueFollowups.length+channelIssues.length;
  const dashboardLoading=loading||extraLoading;

  return <section className="portal-action-center" dir="rtl">
    <div className="portal-action-head">
      <div><span className="portal-action-kicker"><Clock3 size={14}/> نمای عملیاتی</span><h2>کارهای نیازمند رسیدگی</h2><p>مواردی که بهتر است همین حالا بررسی کنی.</p></div>
      <button type="button" className="portal-action-all" onClick={()=>onNavigate("messages")}>رفتن به گفت‌وگوها <ArrowLeft size={15}/></button>
    </div>
    {dashboardLoading?<div className="portal-action-loading" role="status">در حال بررسی کارهای باز…</div>:<div className="portal-action-grid">
      <article className="portal-action-card">
        <div className="portal-action-card-head"><span className="portal-action-icon action-orange"><UserRound size={18}/></span><div><b>درخواست‌های ارجاع‌شده</b><small>منتظر رسیدگی اپراتور</small></div><strong>{error?"—":requests.length.toLocaleString("fa-IR")}</strong></div>
        {error?<div className="portal-action-resource-error" role="alert"><b>درخواست‌ها دریافت نشدند.</b><span>اطلاعات داشبورد در دسترس نیست.</span><button type="button" onClick={onRetry}><RefreshCw size={13}/> تلاش دوباره</button></div>:requests.length?<div className="portal-action-list">{requests.slice(0,4).map((item:any)=><button type="button" className="portal-action-row" key={item.id} onClick={()=>onNavigate("requests")}><span><b>{item.customer||"مشتری"}</b><small>{item.handoff_reason||"درخواست ارتباط با پشتیبان"}</small></span><em>{dateLabel(item.handoff_requested_at||item.last_message_at)}</em><ArrowLeft size={14}/></button>)}</div>:<div className="portal-action-card-empty">درخواست ارجاع‌شده‌ای در انتظار نیست.</div>}
        {requests.length>4&&<button type="button" className="portal-action-more" onClick={()=>onNavigate("requests")}>مشاهده همه درخواست‌ها <ArrowLeft size={14}/></button>}
      </article>
      <article className="portal-action-card">
        <div className="portal-action-card-head"><span className="portal-action-icon action-blue"><MessageCircle size={18}/></span><div><b>گفت‌وگوهای باز</b><small>گفت‌وگوهایی که هنوز بسته نشده‌اند</small></div><strong>{error?"—":Number(overview?.counts?.open_conversations??conversations.length).toLocaleString("fa-IR")}</strong></div>
        {error?<div className="portal-action-resource-error" role="alert"><b>گفت‌وگوها دریافت نشدند.</b><span>اطلاعات داشبورد در دسترس نیست.</span><button type="button" onClick={onRetry}><RefreshCw size={13}/> تلاش دوباره</button></div>:conversations.length?<div className="portal-action-list">{conversations.slice(0,4).map((item:any)=><button type="button" className="portal-action-row" key={item.id} onClick={()=>onNavigate("messages")}><span><b>{item.customer||"مشتری"}</b><small>{item.last_message||"گفت‌وگوی باز"}</small></span><em>{dateLabel(item.last_message_at)}</em><ArrowLeft size={14}/></button>)}</div>:<div className="portal-action-card-empty">گفت‌وگوی بازی برای نمایش وجود ندارد.</div>}
        <button type="button" className="portal-action-more" onClick={()=>onNavigate("messages")}>مشاهده صندوق گفتگوها <ArrowLeft size={14}/></button>
      </article>
      {crmVisible&&<article className="portal-action-card">
        <div className="portal-action-card-head"><span className="portal-action-icon action-orange"><CalendarClock size={18}/></span><div><b>پیگیری‌های سررسیدشده</b><small>اقدام‌هایی که موعدشان گذشته</small></div><strong>{resourceErrors.crm?"—":overdueFollowups.length.toLocaleString("fa-IR")}</strong></div>
        {resourceErrors.crm?<div className="portal-action-resource-error" role="alert"><b>پیگیری‌های مشتریان دریافت نشد.</b><span>اطلاعات در دسترس نیست؛ دوباره تلاش کن.</span><button type="button" onClick={()=>void loadExtra()}><RefreshCw size={13}/> تلاش دوباره</button></div>:overdueFollowups.length?<div className="portal-action-list">{overdueFollowups.slice(0,4).map((item:any)=><button type="button" className="portal-action-row" key={item.id} onClick={()=>onNavigate("customers")}><span><b>{item.display_name||"مشتری"}</b><small>{item.notes||"پیگیری مشتری"}</small></span><em>{dateLabel(item.next_followup_at)}</em><ArrowLeft size={14}/></button>)}</div>:<div className="portal-action-card-empty">پیگیری سررسیدگذشته‌ای ثبت نشده است.</div>}
        <button type="button" className="portal-action-more" onClick={()=>onNavigate("customers")}>مدیریت پیگیری‌های مشتریان <ArrowLeft size={14}/></button>
      </article>}
      {ordersVisible&&<article className="portal-action-card">
        <div className="portal-action-card-head"><span className="portal-action-icon action-blue"><ShoppingBag size={18}/></span><div><b>سفارش‌های باز</b><small>نیازمند پیگیری تا تکمیل</small></div><strong>{resourceErrors.orders?"—":openOrders.length.toLocaleString("fa-IR")}</strong></div>
        {resourceErrors.orders?<div className="portal-action-resource-error" role="alert"><b>سفارش‌ها دریافت نشدند.</b><span>اتصال به اطلاعات سفارش‌ها با مشکل روبه‌رو شد.</span><button type="button" onClick={()=>void loadExtra()}><RefreshCw size={13}/> تلاش دوباره</button></div>:openOrders.length?<div className="portal-action-list">{openOrders.slice(0,4).map((item:any)=><button type="button" className="portal-action-row" key={item.id} onClick={()=>onNavigate("orders")}><span><b>{item.order_number||item.customer_name||"سفارش"}</b><small>{item.customer_name||"مشتری"} · {orderStatusLabel[item.status]||item.status}</small></span><em>{dateLabel(item.created_at)}</em><ArrowLeft size={14}/></button>)}</div>:<div className="portal-action-card-empty">سفارش بازی برای پیگیری وجود ندارد.</div>}
        <button type="button" className="portal-action-more" onClick={()=>onNavigate("orders")}>مشاهده سفارش‌ها <ArrowLeft size={14}/></button>
      </article>}
      {reservationsVisible&&<article className="portal-action-card">
        <div className="portal-action-card-head"><span className="portal-action-icon action-orange"><CalendarClock size={18}/></span><div><b>رزروهای در انتظار تأیید</b><small>نیازمند بررسی و پاسخ</small></div><strong>{resourceErrors.reservations?"—":pendingReservations.length.toLocaleString("fa-IR")}</strong></div>
        {resourceErrors.reservations?<div className="portal-action-resource-error" role="alert"><b>رزروها دریافت نشدند.</b><span>اتصال به اطلاعات رزروها با مشکل روبه‌رو شد.</span><button type="button" onClick={()=>void loadExtra()}><RefreshCw size={13}/> تلاش دوباره</button></div>:pendingReservations.length?<div className="portal-action-list">{pendingReservations.slice(0,4).map((item:any)=><button type="button" className="portal-action-row" key={item.id} onClick={()=>onNavigate("orders")}><span><b>{item.customer_name||"مشتری"}</b><small>{item.service_name||"درخواست رزرو"}</small></span><em>{dateLabel(item.starts_at)}</em><ArrowLeft size={14}/></button>)}</div>:<div className="portal-action-card-empty">رزرو در انتظار تأییدی وجود ندارد.</div>}
        <button type="button" className="portal-action-more" onClick={()=>onNavigate("orders")}>مشاهده رزروها <ArrowLeft size={14}/></button>
      </article>}
      {integrationsVisible&&<article className="portal-action-card">
        <div className="portal-action-card-head"><span className="portal-action-icon action-blue"><PlugZap size={18}/></span><div><b>وضعیت کانال‌ها</b><small>{channelIssues.length? "اتصال نیازمند بررسی":"وضعیت اتصال‌های ثبت‌شده"}</small></div><strong>{resourceErrors.integrations?"—":integrations.length.toLocaleString("fa-IR")}</strong></div>
        {resourceErrors.integrations?<div className="portal-action-resource-error" role="alert"><b>وضعیت کانال‌ها دریافت نشد.</b><span>امکان بررسی اتصال‌ها وجود ندارد.</span><button type="button" onClick={()=>void loadExtra()}><RefreshCw size={13}/> تلاش دوباره</button></div>:integrations.length?<div className="portal-action-list">{integrations.slice(0,4).map((item:any)=><button type="button" className="portal-action-row" key={item.id} onClick={()=>onNavigate("integrations")}><span><b>{channelLabel[item.channel]||item.channel||"کانال"}</b><small>{item.status==="active"?"متصل و فعال":"اتصال نیازمند بررسی"}</small></span><em>{item.status==="active"?"فعال":"بررسی"}</em><ArrowLeft size={14}/></button>)}</div>:<div className="portal-action-card-empty">هنوز کانالی متصل نشده است.</div>}
        <button type="button" className="portal-action-more" onClick={()=>onNavigate("integrations")}>مدیریت اتصال‌ها <ArrowLeft size={14}/></button>
      </article>}
    </div>}
    {!dashboardLoading&&!error&&!Object.values(resourceErrors).some(Boolean)&&<div className={total? "portal-action-foot":"portal-action-foot is-clear"}><Inbox size={15}/>{total?<>در مجموع <b>{total.toLocaleString("fa-IR")}</b> مورد برای بررسی در بخش‌های عملیاتی وجود دارد.</>: "فعلاً مورد فوری برای رسیدگی ثبت نشده است."}{channelIssues.length>0&&<> · <b>{channelIssues.length.toLocaleString("fa-IR")}</b> اتصال نیازمند بررسی است.</>}</div>}
  </section>;
}
