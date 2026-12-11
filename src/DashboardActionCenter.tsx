import {ArrowLeft,Clock3,MessageCircle,RefreshCw,UserRound,Inbox} from "lucide-react";

type Props={overview:any;loading:boolean;error:boolean;onRetry:()=>void;onNavigate:(page:string)=>void};
function dateLabel(value:any){
  if(!value)return "";
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))return "";
  return new Intl.DateTimeFormat("fa-IR",{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"}).format(date);
}
export default function DashboardActionCenter({overview,loading,error,onRetry,onNavigate}:Props){
  const requests=Array.isArray(overview?.requests)?overview.requests:[];
  const conversations=(Array.isArray(overview?.conversations)?overview.conversations:[]).filter((item:any)=>item.status==="open");
  const total=requests.length+conversations.length;
  return <section className="portal-action-center" dir="rtl">
    <div className="portal-action-head">
      <div><span className="portal-action-kicker"><Clock3 size={14}/> نمای عملیاتی</span><h2>کارهای نیازمند رسیدگی</h2><p>مواردی که بهتر است همین حالا بررسی کنی.</p></div>
      <button type="button" className="portal-action-all" onClick={()=>onNavigate("messages")}>رفتن به گفت‌وگوها <ArrowLeft size={15}/></button>
    </div>
    {loading?<div className="portal-action-loading" role="status">در حال بررسی کارهای باز…</div>:error?<div className="portal-action-empty"><b>اطلاعات داشبورد دریافت نشد.</b><span>اتصال را بررسی کن و دوباره تلاش کن.</span><button type="button" onClick={onRetry}><RefreshCw size={14}/> تلاش دوباره</button></div>:<div className="portal-action-grid">
      <article className="portal-action-card">
        <div className="portal-action-card-head"><span className="portal-action-icon action-orange"><UserRound size={18}/></span><div><b>درخواست‌های ارجاع‌شده</b><small>منتظر رسیدگی اپراتور</small></div><strong>{requests.length.toLocaleString("fa-IR")}</strong></div>
        {requests.length? <div className="portal-action-list">{requests.slice(0,4).map((item:any)=><button type="button" className="portal-action-row" key={item.id} onClick={()=>onNavigate("requests")}><span><b>{item.customer||"مشتری"}</b><small>{item.handoff_reason||"درخواست ارتباط با پشتیبان"}</small></span><em>{dateLabel(item.handoff_requested_at||item.last_message_at)}</em><ArrowLeft size={14}/></button>)}</div>:<div className="portal-action-card-empty">درخواست ارجاع‌شده‌ای در انتظار نیست.</div>}
        {requests.length>4&&<button type="button" className="portal-action-more" onClick={()=>onNavigate("requests")}>مشاهده همه درخواست‌ها <ArrowLeft size={14}/></button>}
      </article>
      <article className="portal-action-card">
        <div className="portal-action-card-head"><span className="portal-action-icon action-blue"><MessageCircle size={18}/></span><div><b>گفت‌وگوهای باز</b><small>در انتظار ادامه یا پاسخ</small></div><strong>{Number(overview?.counts?.open_conversations??conversations.length).toLocaleString("fa-IR")}</strong></div>
        {conversations.length?<div className="portal-action-list">{conversations.slice(0,4).map((item:any)=><button type="button" className="portal-action-row" key={item.id} onClick={()=>onNavigate("messages")}><span><b>{item.customer||"مشتری"}</b><small>{item.last_message||"گفت‌وگوی باز"}</small></span><em>{dateLabel(item.last_message_at)}</em><ArrowLeft size={14}/></button>)}</div>:<div className="portal-action-card-empty">گفت‌وگوی بازی برای نمایش وجود ندارد.</div>}
        <button type="button" className="portal-action-more" onClick={()=>onNavigate("messages")}>مشاهده صندوق گفتگوها <ArrowLeft size={14}/></button>
      </article>
    </div>}
    {!loading&&!error&&<div className={total?"portal-action-foot":"portal-action-foot is-clear"}><Inbox size={15}/>{total?<>در مجموع <b>{total.toLocaleString("fa-IR")}</b> مورد برای بررسی در این دو بخش وجود دارد.</>: "فعلاً مورد فوری برای رسیدگی ثبت نشده است."}</div>}
  </section>;
}
