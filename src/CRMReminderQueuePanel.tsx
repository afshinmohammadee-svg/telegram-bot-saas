import {useEffect,useState} from "react";
import {AlertCircle,CheckCircle2,ChevronDown,Clock,History,RefreshCw,RotateCcw,XCircle} from "lucide-react";
import {PanelEmpty,PanelError,PanelLoading} from "./PanelStates";

type ReminderEvent={
 id:string;event_type:string;actor_user_id:string|null;from_status:string|null;to_status:string;
 attempt:number;error_message:string|null;metadata:Record<string,unknown>;created_at:string;
};
type ReminderJob={
 job_id:string;crm_lead_id:string;lead_name:string;recipient_user_id:string;due_at:string;status:string;
 attempts:number;max_attempts:number;available_at:string;last_error:string|null;created_at:string;
 updated_at:string;completed_at:string|null;events:ReminderEvent[];
};

const statusLabels:Record<string,string>={
 pending:"در صف انتظار",processing:"در حال اجرا",completed:"تکمیل‌شده",cancelled:"لغوشده",failed:"نیازمند بررسی"
};
const eventLabels:Record<string,string>={
 enqueued:"وارد صف شد",claimed:"برای اجرا برداشته شد",retry_scheduled:"تلاش مجدد زمان‌بندی شد",
 completed:"با موفقیت انجام شد",cancelled:"لغو شد",failed:"اجرای ناموفق",manual_retry_requested:"تلاش مجدد دستی ثبت شد"
};
const dateLabel=(value:string|null)=>value?new Date(value).toLocaleString("fa-IR"):"ثبت نشده";

export function CRMReminderQueuePanel(){
 const [jobs,setJobs]=useState<ReminderJob[]>([]);
 const [canRetry,setCanRetry]=useState(false);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState("");
 const [expanded,setExpanded]=useState("");
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");

 async function load(){
  setLoading(true);setError("");
  try{
   const response=await fetch("/api/crm/followup-jobs",{credentials:"same-origin",cache:"no-store"});
   const data=await response.json();
   if(!response.ok)throw new Error(data.error||"دریافت تاریخچه اجرای یادآوری‌ها ناموفق بود.");
   setJobs(Array.isArray(data.jobs)?data.jobs:[]);
   setCanRetry(data.canRetry===true);
  }catch(e){setError(e instanceof Error?e.message:"دریافت تاریخچه انجام نشد.")}
  finally{setLoading(false)}
 }
 useEffect(()=>{void load()},[]);

 async function retry(job:ReminderJob){
  if(!canRetry||busy)return;
  if(!window.confirm("این اجرای ناموفق دوباره به صف برمی‌گردد و از ابتدا تا سقف مجاز تلاش می‌شود. فقط اگر موعد و مسئول پیگیری هنوز معتبر باشند اجرا خواهد شد. ادامه می‌دهی؟"))return;
  setBusy(job.job_id);setError("");setNotice("");
  try{
   const response=await fetch("/api/crm/followup-jobs",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:job.job_id})});
   const data=await response.json();
   if(!response.ok)throw new Error(data.error||"ثبت تلاش مجدد انجام نشد.");
   setNotice("درخواست تلاش مجدد ثبت شد؛ وضعیت صف به‌روزرسانی شد.");
   await load();
  }catch(e){setError(e instanceof Error?e.message:"ثبت تلاش مجدد انجام نشد.")}
  finally{setBusy("")}
 }

 const failedCount=jobs.filter(job=>job.status==="failed").length;
 const activeCount=jobs.filter(job=>["pending","processing"].includes(job.status)).length;
 return <section className="crm-reminder-queue" aria-labelledby="crm-reminder-queue-title">
  <div className="crm-reminder-queue-head">
   <div><h4 id="crm-reminder-queue-title"><History size={17}/> اجرای یادآوری‌های پیگیری</h4>
    <p>وضعیت صف، سابقه تلاش‌ها و خطاهای یادآوری داخلی CRM را ببین.</p></div>
   <button type="button" className="business-edit" onClick={()=>void load()} disabled={loading}><RefreshCw size={14}/> تازه‌سازی</button>
  </div>
  <div className="crm-reminder-stats">
   <span><Clock size={14}/> {activeCount.toLocaleString("fa-IR")} در جریان</span>
   <span className={failedCount?"is-warning":""}><AlertCircle size={14}/> {failedCount.toLocaleString("fa-IR")} ناموفق</span>
   <span><CheckCircle2 size={14}/> {jobs.filter(job=>job.status==="completed").length.toLocaleString("fa-IR")} تکمیل‌شده</span>
  </div>
  {notice&&<div className="portal-notice">{notice}</div>}
  {error&&<PanelError message={error} onRetry={()=>void load()}/>}
  {loading?<PanelLoading label="در حال دریافت تاریخچه اجرا…" rows={2}/>:!error&&jobs.length===0?
   <PanelEmpty icon={<History size={24}/>} title="هنوز اجرایی در صف ثبت نشده" description="وقتی موعد پیگیری مشتری برسد، وضعیت اجرای آن در این قسمت قابل مشاهده می‌شود."/>:
   !error&&<div className="crm-reminder-job-list">{jobs.map(job=>{
    const isExpanded=expanded===job.job_id;
    const jobEvents=Array.isArray(job.events)?job.events:[];
    return <article className="crm-reminder-job" key={job.job_id}>
     <div className="crm-reminder-job-main">
      <div className="crm-reminder-job-title"><b>{job.lead_name||"مشتری"}</b><small>موعد پیگیری: {dateLabel(job.due_at)}</small></div>
      <span className={"crm-reminder-status status-"+job.status}>{statusLabels[job.status]||job.status}</span>
     </div>
     <div className="crm-reminder-job-meta">
      <span>تلاش {Number(job.attempts||0).toLocaleString("fa-IR")} از {Number(job.max_attempts||0).toLocaleString("fa-IR")}</span>
      {job.status==="pending"&&<span>زمان تلاش بعدی: {dateLabel(job.available_at)}</span>}
      {job.completed_at&&<span>پایان: {dateLabel(job.completed_at)}</span>}
     </div>
     {job.last_error&&<div className="crm-reminder-job-error"><XCircle size={14}/><span>{String(job.last_error).slice(0,280)}</span></div>}
     <div className="crm-reminder-job-actions">
      <button type="button" className="crm-reminder-history-toggle" onClick={()=>setExpanded(isExpanded?"":job.job_id)} aria-expanded={isExpanded}>
       {isExpanded?"بستن سوابق":"مشاهده سوابق اجرا"} <ChevronDown size={14}/>
      </button>
      {job.status==="failed"&&canRetry&&<button type="button" className="crm-reminder-retry" disabled={Boolean(busy)} onClick={()=>void retry(job)}>
       <RotateCcw size={14}/>{busy===job.job_id?"در حال ثبت…":"تلاش مجدد"}
      </button>}
     </div>
     {isExpanded&&<ol className="crm-reminder-event-list">{jobEvents.length?jobEvents.map(event=><li key={event.id}>
      <span className={"crm-reminder-event-dot event-"+event.event_type}/><div><b>{eventLabels[event.event_type]||event.event_type}</b>
       <small>{dateLabel(event.created_at)} · تلاش {Number(event.attempt||0).toLocaleString("fa-IR")}</small>
       {event.error_message&&<p>{String(event.error_message).slice(0,280)}</p>}
      </div>
     </li>):<li className="crm-muted">برای این اجرا رویدادی ثبت نشده است.</li>}</ol>}
    </article>
   })}</div>}
  {canRetry&&<p className="crm-reminder-queue-hint">تلاش مجدد فقط برای شکست نهایی فعال است؛ اگر موعد، مسئول یا وضعیت پرونده تغییر کرده باشد، درخواست به‌صورت امن رد می‌شود.</p>}
 </section>;
}
