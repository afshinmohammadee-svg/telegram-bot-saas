import {useEffect,useMemo,useState} from "react";
import TimePicker from "./components/TimePicker";
import AsyncButton from "./components/AsyncButton";
import {Users,Search,RefreshCw,Save,CalendarClock,MessageCircle,Filter,Mail,Phone,Building2,UserRound,Link2,ClipboardList,ShoppingBag,CalendarDays,History,StickyNote,Merge} from "lucide-react";
import {PanelEmpty,PanelError,PanelLoading} from "./PanelStates";
import {CRMReminderQueuePanel} from "./CRMReminderQueuePanel";
import {CRMReminderSettingsPanel} from "./CRMReminderSettingsPanel";
import JalaliDatePicker from "./components/JalaliDatePicker";

type Lead={
 id:string;display_name:string;display_name_override?:string|null;username:string|null;channel:string;last_seen_at:string|null;
 conversations:number;identity_count:number;orders_count:number;reservations_count:number;requests_count:number;stage:string;notes:string;
 phone:string;email:string;company_name:string;source_label:string;assigned_to_user_id:string|null;assigned_to_name:string|null;
 next_action:string;next_followup_at:string|null;estimated_value:string|null;updated_at:string;
};
type Assignee={id:string;name:string;role:string};
type Detail={
 lead:Lead;identities:any[];conversations:any[];orders:any[];reservations:any[];requests:any[];activities:any[];
 assignees:Assignee[];canManage:boolean;canMerge:boolean;
};
const stages=[{value:"new",label:"جدید"},{value:"contacted",label:"تماس گرفته‌شده"},{value:"qualified",label:"واجد شرایط"},{value:"proposal",label:"پیشنهاد ارائه‌شده"},{value:"won",label:"تبدیل‌شده"},{value:"lost",label:"ازدست‌رفته"}];
const channelNames:Record<string,string>={telegram:"تلگرام",instagram:"اینستاگرام",bale:"بله",rubika:"روبیکا",web:"وب‌سایت",manual:"ثبت دستی"};
const orderNames:Record<string,string>={new:"جدید",confirmed:"تأییدشده",processing:"در حال آماده‌سازی",ready:"آماده تحویل",completed:"تکمیل‌شده",cancelled:"لغوشده"};
const reservationNames:Record<string,string>={requested:"درخواست‌شده",confirmed:"تأییدشده",cancelled:"لغوشده",completed:"انجام‌شده",no_show:"عدم مراجعه"};
const localDate=(value:string|null)=>{if(!value)return "";const d=new Date(value),p=(n:number)=>String(n).padStart(2,"0");return Number.isNaN(d.getTime())?"":`${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`};
const dateLabel=(value:string|null)=>value?new Date(value).toLocaleString("fa-IR"):"ثبت نشده";

export function CRMPanel({initialLeadId}:{initialLeadId?:string|null}={}){
 const [leads,setLeads]=useState<Lead[]>([]),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[notice,setNotice]=useState(""),[error,setError]=useState(""),[query,setQuery]=useState(""),[stageFilter,setStageFilter]=useState("all"),[attentionFilter,setAttentionFilter]=useState("all"),[selected,setSelected]=useState("");
 const [canManage,setCanManage]=useState(false),[canCreatePortalLink,setCanCreatePortalLink]=useState(false),[canMerge,setCanMerge]=useState(false),[assignees,setAssignees]=useState<Assignee[]>([]);
 const [detail,setDetail]=useState<Detail|null>(null),[detailLoading,setDetailLoading]=useState(false);
 const [draft,setDraft]=useState({displayName:"",phone:"",email:"",companyName:"",stage:"new",assignedToUserId:"",nextAction:"",notes:"",nextFollowupAt:"",estimatedValue:""});
 const [portalLink,setPortalLink]=useState(""),[portalBusy,setPortalBusy]=useState(false),[note,setNote]=useState(""),[noteBusy,setNoteBusy]=useState(false);
 const [mergeSource,setMergeSource]=useState(""),[mergeMethod,setMergeMethod]=useState("customer_confirmed"),[mergeReason,setMergeReason]=useState(""),[mergeBusy,setMergeBusy]=useState(false);

 const load=async()=>{
  setLoading(true);setError("");
  try{
   const r=await fetch("/api/crm/leads",{credentials:"same-origin"}),d=await r.json();
   if(!r.ok)throw new Error(d.error||"دریافت مشتریان ناموفق بود.");
   const rows=Array.isArray(d.leads)?d.leads:[];
   setCanManage(d.canManage===true);setCanCreatePortalLink(d.canCreatePortalLink===true);setCanMerge(d.canMerge===true);
   setAssignees(Array.isArray(d.assignees)?d.assignees:[]);setLeads(rows);
   setSelected(old=>initialLeadId&&rows.some((x:Lead)=>x.id===initialLeadId)?initialLeadId:rows.some((x:Lead)=>x.id===old)?old:rows[0]?.id||"");
  }catch(e){setError(e instanceof Error?e.message:"خطا در دریافت اطلاعات")}
  finally{setLoading(false)}
 };
 useEffect(()=>{void load()},[]);
 useEffect(()=>{if(initialLeadId&&leads.some(x=>x.id===initialLeadId))setSelected(initialLeadId)},[initialLeadId,leads]);
 useEffect(()=>{
  if(!selected){setDetail(null);return}
  let active=true;setDetailLoading(true);setDetail(null);setPortalLink("");
  fetch("/api/crm/leads/"+encodeURIComponent(selected),{credentials:"same-origin"})
   .then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||"دریافت پرونده مشتری ناموفق بود.");return d})
   .then(d=>{if(active){setDetail(d);setCanManage(d.canManage===true);setCanMerge(d.canMerge===true);if(Array.isArray(d.assignees))setAssignees(d.assignees)}})
   .catch(e=>{if(active)setError(e instanceof Error?e.message:"دریافت جزئیات ناموفق بود.")})
   .finally(()=>{if(active)setDetailLoading(false)});
  return()=>{active=false};
 },[selected]);
 useEffect(()=>{
  const lead=detail?.lead;if(!lead)return;
  setDraft({displayName:lead.display_name_override||lead.display_name||"",phone:lead.phone||"",email:lead.email||"",companyName:lead.company_name||"",
   stage:lead.stage||"new",assignedToUserId:lead.assigned_to_user_id||"",nextAction:lead.next_action||"",notes:lead.notes||"",
   nextFollowupAt:localDate(lead.next_followup_at),estimatedValue:lead.estimated_value||""});
 },[detail?.lead?.id,detail?.lead?.updated_at]);
 const isOpenLead=(x:Lead)=>!["won","lost"].includes(x.stage);
 const isOverdue=(x:Lead)=>Boolean(x.next_followup_at&&Number.isFinite(new Date(x.next_followup_at).getTime())&&new Date(x.next_followup_at).getTime()<Date.now()&&isOpenLead(x));
 const overdueCount=useMemo(()=>leads.filter(isOverdue).length,[leads]);
 const unassignedCount=useMemo(()=>leads.filter(x=>!x.assigned_to_user_id&&isOpenLead(x)).length,[leads]);
 const filtered=useMemo(()=>leads.filter(x=>(stageFilter==="all"||x.stage===stageFilter)&&
  (attentionFilter==="all"||(attentionFilter==="overdue"?isOverdue(x):!x.assigned_to_user_id&&isOpenLead(x)))&&
  ((x.display_name||"").toLowerCase().includes(query.toLowerCase())||(x.username||"").toLowerCase().includes(query.toLowerCase())||
   (x.phone||"").includes(query)||(x.email||"").toLowerCase().includes(query.toLowerCase())||
   (x.next_action||"").toLowerCase().includes(query.toLowerCase())||(x.assigned_to_name||"").toLowerCase().includes(query.toLowerCase())||
   (channelNames[x.channel]||x.channel).includes(query))),[leads,query,stageFilter,attentionFilter]);

 async function createPortalLink(){
  if(!detail)return;setPortalBusy(true);setError("");setPortalLink("");
  try{const r=await fetch("/api/customer-portal",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({leadId:detail.lead.id})}),d=await r.json();if(!r.ok)throw new Error(d.error||"ساخت لینک پنل مشتری انجام نشد.");setPortalLink(d.url);setNotice("لینک اختصاصی مشتری ساخته شد؛ اعتبار آن ۹۰ روز است.")}
  catch(e){setError(e instanceof Error?e.message:"ساخت لینک انجام نشد.")}finally{setPortalBusy(false)}
 }
 async function save(){
  if(!detail||saving)return;
  if(draft.estimatedValue.trim()&&(!/^\d+(?:\.\d{1,2})?$/.test(draft.estimatedValue.trim())||Number(draft.estimatedValue)<0)){setError("مبلغ برآوردی را به‌صورت عدد معتبر وارد کن.");return}
  if(draft.nextFollowupAt&&Number.isNaN(new Date(draft.nextFollowupAt).getTime())){setError("تاریخ پیگیری معتبر نیست.");return}
  setSaving(true);setNotice("");setError("");
  try{
   const r=await fetch("/api/crm/leads",{method:"PUT",credentials:"same-origin",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({id:detail.lead.id,...draft,assignedToUserId:draft.assignedToUserId||null,
     nextFollowupAt:draft.nextFollowupAt?new Date(draft.nextFollowupAt).toISOString():null,estimatedValue:draft.estimatedValue||null})});
   const d=await r.json();if(!r.ok)throw new Error(d.error||"ذخیره پرونده انجام نشد.");
   setLeads(rows=>rows.map(x=>x.id===detail.lead.id?{...x,...d.lead,display_name:d.lead.display_name_override||x.display_name}:x));
   setDetail(old=>old?{...old,lead:{...old.lead,...d.lead,display_name:d.lead.display_name_override||old.lead.display_name}}:old);
   setNotice("پرونده مشتری به‌روزرسانی شد.");
  }catch(e){setError(e instanceof Error?e.message:"ذخیره انجام نشد.")}finally{setSaving(false)}
 }
 async function addNote(){
  if(!detail||!note.trim()||noteBusy)return;setNoteBusy(true);setError("");
  try{const r=await fetch("/api/crm/leads/"+encodeURIComponent(detail.lead.id),{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"note",text:note})}),d=await r.json();if(!r.ok)throw new Error(d.error||"ثبت یادداشت انجام نشد.");setNote("");setDetail(old=>old?{...old,activities:[d.activity,...old.activities]}:old);setNotice("یادداشت داخلی ثبت شد.")}
  catch(e){setError(e instanceof Error?e.message:"ثبت یادداشت انجام نشد.")}finally{setNoteBusy(false)}
 }
 async function mergeProfiles(){
  if(!detail||!mergeSource||mergeBusy)return;
  if(mergeReason.trim().length<10){setError("مبنای تطبیق را دقیق توضیح بده؛ حداقل ۱۰ نویسه لازم است.");return}
  const source=leads.find(x=>x.id===mergeSource);if(!source)return;
  if(!window.confirm("پرونده «"+source.display_name+"» و تمام گفتگوها، سفارش‌ها، رزروها و سوابق آن به پرونده فعلی منتقل می‌شود. فقط در صورت تأیید هویت مشتری ادامه بده. مطمئنی؟"))return;
  setMergeBusy(true);setError("");setNotice("");
  try{
   const r=await fetch("/api/crm/leads/"+encodeURIComponent(detail.lead.id),{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({action:"merge",sourceLeadId:mergeSource,verificationMethod:mergeMethod,reason:mergeReason,confirmed:true})});
   const d=await r.json();if(!r.ok)throw new Error(d.error||"ادغام پرونده انجام نشد.");
   setMergeSource("");setMergeReason("");setNotice("پرونده‌ها با ثبت دلیل تطبیق ادغام شدند.");await load();const refreshed=await fetch("/api/crm/leads/"+encodeURIComponent(detail.lead.id),{credentials:"same-origin"});const fresh=await refreshed.json();if(refreshed.ok)setDetail(fresh);
  }catch(e){setError(e instanceof Error?e.message:"ادغام انجام نشد.")}finally{setMergeBusy(false)}
 }

 return <section className="portal-panel crm-panel" dir="rtl">
  <div className="portal-panel-head"><div><h3>مشتریان</h3><p>پرونده مشتری، شناسه کانال‌ها، گفتگوها، سفارش‌ها و پیگیری فروش را یکجا مدیریت کن.</p></div>
   <span className="portal-data-count"><Users size={15}/>{leads.length.toLocaleString("fa-IR")} مشتری</span>
   <AsyncButton className="business-edit" onClick={()=>load()} disabled={loading}><RefreshCw size={14}/> تازه‌سازی</AsyncButton></div>
  {notice&&<div className="portal-notice">{notice}</div>}{error&&<PanelError message={error} onRetry={()=>void load()}/>}
  <CRMReminderSettingsPanel/>
  <CRMReminderQueuePanel/>
  <div className="crm-workspace">
   <div className="crm-list">
    <div className="crm-filters"><label><Search size={15}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="جست‌وجوی مشتری…"/></label>
     <select value={stageFilter} onChange={e=>setStageFilter(e.target.value)}><option value="all">همه مراحل</option>{stages.map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select></div>
    <div className="crm-quick-filters" aria-label="فیلترهای پیگیری">
     <AsyncButton type="button" className={attentionFilter==="overdue"?"active":""} onClick={()=>setAttentionFilter(x=>x==="overdue"?"all":"overdue")}><CalendarClock size={13}/> پیگیری معوق <b>{overdueCount.toLocaleString("fa-IR")}</b></AsyncButton>
     <AsyncButton type="button" className={attentionFilter==="unassigned"?"active":""} onClick={()=>setAttentionFilter(x=>x==="unassigned"?"all":"unassigned")}><UserRound size={13}/> بدون مسئول <b>{unassignedCount.toLocaleString("fa-IR")}</b></AsyncButton>
     {attentionFilter!=="all"&&<AsyncButton type="button" className="crm-quick-reset" onClick={()=>setAttentionFilter("all")}>پاک‌کردن فیلتر</AsyncButton>}
    </div>
    {loading?<PanelLoading label="در حال دریافت مشتریان…" rows={4}/>:error?null:filtered.length?filtered.map(x=>
     <AsyncButton type="button" className={selected===x.id?"crm-lead active":"crm-lead"} key={x.id} onClick={()=>setSelected(x.id)}>
      <span className="portal-data-avatar tone-blue"><Users size={17}/></span>
      <span className="crm-lead-main"><b>{x.display_name||"مشتری"}</b><small>{channelNames[x.channel]||x.channel} · {Number(x.conversations||0).toLocaleString("fa-IR")} گفتگو · {Number(x.orders_count||0).toLocaleString("fa-IR")} سفارش · {Number(x.requests_count||0).toLocaleString("fa-IR")} درخواست</small><small>{x.assigned_to_name?"مسئول: "+x.assigned_to_name:"بدون مسئول"}{x.next_action?" · اقدام بعدی: "+x.next_action:""}{x.next_followup_at?" · "+(new Date(x.next_followup_at).getTime()<Date.now()?"پیگیری معوق: ":"موعد پیگیری: ")+dateLabel(x.next_followup_at):""}</small></span>
      <em>{stages.find(s=>s.value===x.stage)?.label||"جدید"}</em></AsyncButton>
    ):<PanelEmpty icon={<Users size={25}/>} title={leads.length===0?"هنوز مشتری‌ای ثبت نشده است":"مشتری‌ای با این فیلتر پیدا نشد"} description={leads.length===0?"پس از دریافت پیام در کانال‌های متصل، مشتری به‌صورت خودکار اینجا ثبت می‌شود.":"فیلتر مرحله یا عبارت جست‌وجو را تغییر بده تا نتایج بیشتری ببینی."}/>}
   </div>
   <div className="crm-editor">
    {detailLoading?<PanelLoading label="در حال دریافت پرونده مشتری…" rows={5}/>:detail?<>
     <div className="crm-profile"><span className="portal-data-avatar tone-blue"><UserRound size={20}/></span><div><b>{detail.lead.display_name||"مشتری"}</b><small>منبع جذب: {channelNames[detail.lead.channel]||detail.lead.channel} · {detail.lead.source_label||"نامشخص"}{detail.lead.username?" · @"+detail.lead.username:""}</small></div></div>
     <div className="crm-summary crm-profile-stats">
      <div><b>{Number(detail.conversations.length).toLocaleString("fa-IR")}</b><span>گفتگو</span></div>
      <div><b>{Number(detail.orders.length).toLocaleString("fa-IR")}</b><span>سفارش</span></div>
      <div><b>{Number(detail.reservations.length).toLocaleString("fa-IR")}</b><span>رزرو</span></div>
      <div><b>{Number(detail.identities.length).toLocaleString("fa-IR")}</b><span>شناسه کانال</span></div>
      <div><b>{Number(detail.requests.length).toLocaleString("fa-IR")}</b><span>درخواست</span></div>
     </div>
     {canManage&&<><h4 className="crm-section-title">اطلاعات مشتری و پیگیری فروش</h4>
      <div className="business-form-grid crm-detail-fields">
       <label>نام نمایشی<input value={draft.displayName} maxLength={120} onChange={e=>setDraft(x=>({...x,displayName:e.target.value}))}/></label>
       <label><span><Phone size={13}/> شماره تماس</span><input value={draft.phone} maxLength={40} onChange={e=>setDraft(x=>({...x,phone:e.target.value}))} placeholder="شماره تماس مشتری"/></label>
       <label><span><Mail size={13}/> ایمیل</span><input type="email" value={draft.email} maxLength={254} onChange={e=>setDraft(x=>({...x,email:e.target.value}))} placeholder="name@example.com"/></label>
       <label><span><Building2 size={13}/> شرکت / سازمان</span><input value={draft.companyName} maxLength={120} onChange={e=>setDraft(x=>({...x,companyName:e.target.value}))}/></label>
       <label>مرحله فروش<select value={draft.stage} onChange={e=>setDraft(x=>({...x,stage:e.target.value}))}>{stages.map(s=><option key={s.value} value={s.value}>{s.label}</option>)}</select></label>
       <label>مسئول پرونده<select value={draft.assignedToUserId} onChange={e=>setDraft(x=>({...x,assignedToUserId:e.target.value}))}><option value="">بدون مسئول</option>{assignees.map(a=><option key={a.id} value={a.id}>{a.name} · {a.role==="owner"?"مدیر اصلی":a.role==="admin"?"مدیر":"اپراتور"}</option>)}</select></label>
       <label className="full">اقدام بعدی<input value={draft.nextAction} maxLength={500} onChange={e=>setDraft(x=>({...x,nextAction:e.target.value}))} placeholder="مثلاً تماس برای اعلام قیمت نهایی"/></label>
       <label>زمان پیگیری بعدی<div className="crm-jalali-followup"><JalaliDatePicker compact value={draft.nextFollowupAt.split("T")[0]||""} onChange={date=>setDraft(x=>({...x,nextFollowupAt:date+"T"+(x.nextFollowupAt.split("T")[1]||"09:00")}))}/><TimePicker value={draft.nextFollowupAt.split("T")[1]||"09:00"} onChange={value=>setDraft(x=>({...x,nextFollowupAt:(x.nextFollowupAt.split("T")[0]||"")+"T"+value}))} disabled={!draft.nextFollowupAt.split("T")[0]} ariaLabel="ساعت پیگیری"/></div></label>
       <label>ارزش احتمالی فروش<input type="number" min="0" step="0.01" value={draft.estimatedValue} onChange={e=>setDraft(x=>({...x,estimatedValue:e.target.value}))} placeholder="مبلغ به واحد پول کسب‌وکار"/></label>
       <label className="full">خلاصه / یادداشت پرونده<textarea rows={3} maxLength={5000} value={draft.notes} onChange={e=>setDraft(x=>({...x,notes:e.target.value}))} placeholder="خلاصه نیاز مشتری یا اطلاعاتی که باید همیشه در پرونده باشد…"/></label>
      </div>
      <div className="crm-last-seen"><CalendarClock size={14}/> آخرین فعالیت: {dateLabel(detail.lead.last_seen_at)}</div>
      <AsyncButton className="business-team-submit" disabled={saving} onClick={()=>save()}><Save size={15}/>{saving?"در حال ذخیره…":"ذخیره پرونده مشتری"}</AsyncButton>
     </>}
     <h4 className="crm-section-title"><Link2 size={15}/> شناسه‌های متصل و منبع جذب</h4>
     <div className="crm-identity-list">{detail.identities.length?detail.identities.map(identity=><div key={identity.id}><span>{channelNames[identity.channel]||identity.channel}</span><b dir="ltr">{identity.external_customer_id}</b><small>{identity.verification_method==="primary"?"شناسه اصلی":identity.verification_method==="customer_confirmed"?"تأیید مشتری":"تأیید مدیر"} · {dateLabel(identity.verified_at)}</small></div>):<p>شناسه‌ای ثبت نشده است.</p>}</div>
     {canMerge&&leads.length>1&&<div className="crm-merge-box"><b><Merge size={15}/> ادغام با پرونده دیگر</b><p>فقط وقتی مشتری هویت هر دو حساب را تأیید کرده یا مدیر با مدرک کافی تطبیق را بررسی کرده است. ادغام قابل برگشت خودکار نیست.</p>
      <div className="business-form-grid"><label>پرونده مبدأ<select value={mergeSource} onChange={e=>setMergeSource(e.target.value)}><option value="">انتخاب مشتری</option>{leads.filter(x=>x.id!==detail.lead.id).map(x=><option key={x.id} value={x.id}>{x.display_name} · {channelNames[x.channel]||x.channel}</option>)}</select></label>
       <label>مبنای احراز هویت<select value={mergeMethod} onChange={e=>setMergeMethod(e.target.value)}><option value="customer_confirmed">تأیید مستقیم مشتری</option><option value="owner_verified">بررسی و تأیید مدیر با مدرک</option></select></label>
       <label className="full">دلیل / مدرک تطبیق<textarea rows={2} maxLength={500} value={mergeReason} onChange={e=>setMergeReason(e.target.value)} placeholder="مثلاً مشتری از هر دو حساب پیام داد و مالکیت هر دو شناسه را تأیید کرد…"/></label></div>
      <AsyncButton type="button" className="business-edit" disabled={mergeBusy||!mergeSource||mergeReason.trim().length<10} onClick={()=>mergeProfiles()}>{mergeBusy?"در حال انتقال سوابق…":"تأیید و ادغام پرونده‌ها"}</AsyncButton>
     </div>}
     {canCreatePortalLink&&<div className="crm-portal-tools"><AsyncButton className="business-edit" disabled={portalBusy} onClick={()=>createPortalLink()}>{portalBusy?"در حال ساخت لینک…":"ساخت لینک پنل مشتری"}</AsyncButton>{portalLink&&<div className="crm-portal-link"><input readOnly dir="ltr" value={portalLink}/><AsyncButton type="button" onClick={()=>navigator.clipboard.writeText(portalLink).then(()=>setNotice("لینک پنل مشتری کپی شد.")).catch(()=>setError("کپی خودکار ممکن نیست؛ لینک را دستی کپی کن."))}>کپی لینک</AsyncButton></div>}</div>}
     {canManage&&<div className="crm-note-composer"><h4><StickyNote size={15}/> یادداشت داخلی جدید</h4><textarea rows={2} maxLength={3000} value={note} onChange={e=>setNote(e.target.value)} placeholder="نتیجه تماس، توافق یا نکته‌ای که باید در تاریخچه بماند…"/><AsyncButton className="business-edit" disabled={noteBusy||!note.trim()} onClick={()=>addNote()}>{noteBusy?"در حال ثبت…":"ثبت یادداشت در تاریخچه"}</AsyncButton></div>}
     <div className="crm-related-grid">
      <section><h4><MessageCircle size={15}/> گفتگوها ({detail.conversations.length})</h4>{detail.conversations.length?detail.conversations.map(x=><article key={x.kind+x.id}><b>{channelNames[x.channel]||x.channel} · {x.account_name||"کانال"}</b><small>{dateLabel(x.last_message_at)} · {x.status==="open"?"باز":x.status}</small><p>{x.last_message||"بدون متن پیام"}</p></article>):<p className="crm-muted">گفتگویی برای این پرونده ثبت نشده است.</p>}</section>
      <section><h4><ShoppingBag size={15}/> سفارش‌ها ({detail.orders.length})</h4>{detail.orders.length?detail.orders.map(x=><article key={x.id}><b>{x.order_number} · {orderNames[x.status]||x.status}</b><small>{dateLabel(x.created_at)} · {Number(x.total_amount||0).toLocaleString("fa-IR")} {x.currency==="IRR"?"ریال":x.currency}</small><p>{(x.items||[]).map((item:any)=>item.name+" × "+item.quantity).join("، ")}</p></article>):<p className="crm-muted">سفارشی به این پرونده متصل نیست.</p>}</section>
      <section><h4><CalendarDays size={15}/> رزروها ({detail.reservations.length})</h4>{detail.reservations.length?detail.reservations.map(x=><article key={x.id}><b>{x.service_name} · {reservationNames[x.status]||x.status}</b><small>{dateLabel(x.starts_at)} تا {dateLabel(x.ends_at)}</small><p>{x.customer_name||"مشتری"}{x.customer_phone?" · "+x.customer_phone:""}</p></article>):<p className="crm-muted">رزروی به این پرونده متصل نیست.</p>}</section>
      <section><h4><ClipboardList size={15}/> درخواست‌ها ({detail.requests.length})</h4>{detail.requests.length?detail.requests.map(x=><article key={x.id}><b>{x.request_number} · {x.item_name}</b><small>{x.request_type} · {x.status==="new"?"جدید":x.status==="confirmed"?"تأییدشده":x.status==="completed"?"تکمیل‌شده":"لغوشده"} · {dateLabel(x.created_at)}</small><p>{x.customer_note||"بدون توضیح"}{x.preferred_at?" · زمان پیشنهادی: "+dateLabel(x.preferred_at):""}</p></article>):<p className="crm-muted">درخواستی به این پرونده متصل نیست.</p>}</section>
     </div>
     <section className="crm-activity-section"><h4><History size={15}/> تاریخچه پرونده</h4>{detail.activities.length?detail.activities.map(x=><article key={x.id}><b>{x.title}</b><small>{dateLabel(x.created_at)}{x.actor_name?" · "+x.actor_name:""}</small>{x.body&&<p>{x.body}</p>}</article>):<p className="crm-muted">هنوز رویدادی در تاریخچه ثبت نشده است.</p>}</section>
    </>:<div className="portal-empty-inline"><Filter size={24}/><b>یک مشتری را انتخاب کن</b></div>}
   </div>
  </div>
 </section>;
}
