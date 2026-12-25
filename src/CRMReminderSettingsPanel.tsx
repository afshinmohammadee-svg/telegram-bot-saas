import {useEffect,useState} from "react";
import {CalendarClock,Check,Clock3,PauseCircle,PlayCircle,Save,ShieldCheck} from "lucide-react";
import {PanelError,PanelLoading} from "./PanelStates";

type ReminderSettings={
 enabled:boolean;timezone:string;window_start:string|null;window_end:string|null;
 allowed_weekdays:number[];daily_limit:number;pending_limit:number;per_minute_limit:number;
 updated_at:string|null;updated_by:string|null;
};
const dayOptions=[{value:6,label:"شنبه"},{value:7,label:"یکشنبه"},{value:1,label:"دوشنبه"},{value:2,label:"سه‌شنبه"},{value:3,label:"چهارشنبه"},{value:4,label:"پنجشنبه"},{value:5,label:"جمعه"}];
// PostgreSQL ISO weekdays use Monday=1; map Persian Saturday-first labels to ISO weekday numbers.
const toTime=(value:string|null)=>value?value.slice(0,5):"";

export function CRMReminderSettingsPanel(){
 const [settings,setSettings]=useState<ReminderSettings|null>(null);
 const [canManage,setCanManage]=useState(false);
 const [migrationPending,setMigrationPending]=useState(false);
 const [loading,setLoading]=useState(true);
 const [saving,setSaving]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [draft,setDraft]=useState({
  enabled:true,timezone:"Asia/Tehran",windowStart:"",windowEnd:"",allDay:true,
  allowedWeekdays:[1,2,3,4,5,6,7],dailyLimit:100,pendingLimit:250,perMinuteLimit:5
 });

 async function load(){
  setLoading(true);setError("");
  try{
   const response=await fetch("/api/crm/followup-settings",{credentials:"same-origin",cache:"no-store"});
   const data=await response.json();
   if(response.status===503&&data.pendingMigration===true){setMigrationPending(true);setSettings(null);return;}
   if(!response.ok)throw new Error(data.error||"دریافت سیاست یادآوری‌ها ناموفق بود.");
   setMigrationPending(false);
   const s=data.settings as ReminderSettings|null;
   if(!s)throw new Error("تنظیمات Workspace هنوز آماده نیست؛ یک‌بار صفحه را تازه‌سازی کن.");
   setSettings(s);setCanManage(data.canManage===true);
   setDraft({
    enabled:s.enabled,timezone:s.timezone||"Asia/Tehran",
    windowStart:toTime(s.window_start),windowEnd:toTime(s.window_end),
    allDay:!s.window_start&&!s.window_end,
    allowedWeekdays:Array.isArray(s.allowed_weekdays)?s.allowed_weekdays.map(Number):[1,2,3,4,5,6,7],
    dailyLimit:Number(s.daily_limit),pendingLimit:Number(s.pending_limit),perMinuteLimit:Number(s.per_minute_limit)
   });
  }catch(e){setError(e instanceof Error?e.message:"دریافت تنظیمات انجام نشد.")}
  finally{setLoading(false)}
 }
 useEffect(()=>{void load()},[]);

 async function save(){
  if(!canManage||saving)return;
  if(!draft.allDay&&(!draft.windowStart||!draft.windowEnd||draft.windowStart>=draft.windowEnd)){
   setError("برای پنجره زمانی، ساعت شروع و پایان معتبر با شروع زودتر از پایان وارد کن.");
   return;
  }
  if(!draft.allowedWeekdays.length){setError("حداقل یک روز برای اجرای یادآوری انتخاب کن.");return;}
  setSaving(true);setError("");setNotice("");
  try{
   const response=await fetch("/api/crm/followup-settings",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({
     enabled:draft.enabled,timezone:draft.timezone.trim(),
     windowStart:draft.allDay?null:draft.windowStart,windowEnd:draft.allDay?null:draft.windowEnd,
     allowedWeekdays:draft.allowedWeekdays,dailyLimit:draft.dailyLimit,
     pendingLimit:draft.pendingLimit,perMinuteLimit:draft.perMinuteLimit
    })});
   const data=await response.json();
   if(!response.ok)throw new Error(data.error||"ذخیره تنظیمات انجام نشد.");
   setSettings(data.settings as ReminderSettings);
   setNotice("سیاست یادآوری‌های این فضای کاری ذخیره شد.");
  }catch(e){setError(e instanceof Error?e.message:"ذخیره تنظیمات انجام نشد.")}
  finally{setSaving(false)}
 }

 const toggleDay=(day:number)=>{
  setDraft(current=>{
   const selected=current.allowedWeekdays.includes(day)
    ?current.allowedWeekdays.filter(value=>value!==day)
    :[...current.allowedWeekdays,day].sort((a,b)=>a-b);
   return {...current,allowedWeekdays:selected};
  });
 };

 return <section className="crm-reminder-settings" aria-labelledby="crm-reminder-settings-title">
  <div className="crm-reminder-settings-head">
   <div><h4 id="crm-reminder-settings-title"><CalendarClock size={17}/> سیاست و زمان‌بندی یادآوری‌ها</h4>
    <p>زمان اجرا، سقف پردازش و توقف موقت یادآوری‌های داخلی این فضای کاری را کنترل کن.</p></div>
   <span className={"crm-reminder-settings-state "+(draft.enabled?"is-active":"is-paused")}>
    {draft.enabled?<PlayCircle size={14}/>:<PauseCircle size={14}/>}
    {draft.enabled?"فعال":"متوقف"}
   </span>
  </div>
  {loading?<PanelLoading label="در حال دریافت سیاست زمان‌بندی…" rows={2}/>:<>
   {migrationPending&&<div className="crm-reminder-migration-pending"><Clock3 size={16}/><div><b>کنترل‌های پیشرفته در حال آماده‌سازی‌اند</b><small>پس از اعمال مهاجرت ایمن پایگاه داده، تنظیم منطقه زمانی، پنجره اجرا، سهمیه و توقف موقت از همین‌جا فعال می‌شود.</small></div></div>}
   {error&&<PanelError message={error} onRetry={()=>void load()}/>}
   {notice&&<div className="portal-notice">{notice}</div>}
   {settings&&<>
    <div className="crm-reminder-enable-row">
     <div><b>{draft.enabled?"یادآوری‌ها فعال هستند":"یادآوری‌ها موقتاً متوقف‌اند"}</b>
      <small>در حالت توقف، کار جدیدی از صف برای اجرا برداشته نمی‌شود؛ اجرای درحال‌پردازش ممکن است تمام شود.</small></div>
     <button type="button" className={"crm-reminder-toggle "+(draft.enabled?"is-enabled":"")} disabled={!canManage}
      onClick={()=>setDraft(current=>({...current,enabled:!current.enabled}))}>
      {draft.enabled?<PauseCircle size={15}/>:<PlayCircle size={15}/>}
      {draft.enabled?"توقف موقت":"فعال‌سازی مجدد"}
     </button>
    </div>
    <div className="crm-reminder-settings-grid">
     <label className="crm-reminder-field crm-reminder-field-wide">
      <span>منطقه زمانی (IANA)</span>
      <input value={draft.timezone} disabled={!canManage} onChange={e=>setDraft(s=>({...s,timezone:e.target.value}))}
       placeholder="Asia/Tehran" autoComplete="off"/>
      <small>مثال: Asia/Tehran، Europe/Berlin یا Asia/Dubai</small>
     </label>
     <div className="crm-reminder-field crm-reminder-field-wide">
      <span>روزهای مجاز اجرا</span>
      <div className="crm-reminder-days">{dayOptions.map(day=><label key={day.value} className={draft.allowedWeekdays.includes(day.value)?"selected":""}>
       <input type="checkbox" checked={draft.allowedWeekdays.includes(day.value)} disabled={!canManage}
        onChange={()=>toggleDay(day.value)}/>{day.label}
      </label>)}</div>
     </div>
     <div className="crm-reminder-field crm-reminder-field-wide">
      <span>پنجره زمانی مجاز</span>
      <label className="crm-reminder-allday"><input type="checkbox" checked={draft.allDay} disabled={!canManage}
       onChange={e=>setDraft(s=>({...s,allDay:e.target.checked}))}/> تمام ساعات روز</label>
      {!draft.allDay&&<div className="crm-reminder-time-range">
       <label>از <input type="time" value={draft.windowStart} disabled={!canManage} onChange={e=>setDraft(s=>({...s,windowStart:e.target.value}))}/></label>
       <label>تا <input type="time" value={draft.windowEnd} disabled={!canManage} onChange={e=>setDraft(s=>({...s,windowEnd:e.target.value}))}/></label>
      </div>}
      <small>ساعت‌ها بر اساس منطقه زمانی انتخاب‌شده تفسیر می‌شوند؛ بازه باید در همان روز و با شروع زودتر از پایان باشد.</small>
     </div>
     <label className="crm-reminder-field"><span>سقف روزانه هر Workspace</span>
      <input type="number" min="1" max="1000" value={draft.dailyLimit} disabled={!canManage}
       onChange={e=>setDraft(s=>({...s,dailyLimit:Number(e.target.value)}))}/>
      <small>تعداد دفعات برداشتن کار برای اجرا در روز</small>
     </label>
     <label className="crm-reminder-field"><span>حداکثر صف فعال</span>
      <input type="number" min="10" max="5000" value={draft.pendingLimit} disabled={!canManage}
       onChange={e=>setDraft(s=>({...s,pendingLimit:Number(e.target.value)}))}/>
      <small>مجموع کارهای در انتظار و در حال اجرا</small>
     </label>
     <label className="crm-reminder-field"><span>سقف اجرا در هر دقیقه</span>
      <input type="number" min="1" max="20" value={draft.perMinuteLimit} disabled={!canManage}
       onChange={e=>setDraft(s=>({...s,perMinuteLimit:Number(e.target.value)}))}/>
      <small>برای جلوگیری از جهش ناگهانی پردازش</small>
     </label>
    </div>
    <div className="crm-reminder-settings-footer">
     <span><ShieldCheck size={14}/> کنترل‌ها در دیتابیس اعمال می‌شوند، نه فقط در رابط کاربری.</span>
     {canManage?<button type="button" className="crm-reminder-save" disabled={saving||draft.allowedWeekdays.length===0}
      onClick={()=>void save()}><Save size={14}/>{saving?"در حال ذخیره…":"ذخیره سیاست‌ها"}</button>:
      <small>برای تغییر این تنظیمات، مجوز مدیریت CRM لازم است.</small>}
    </div>
   </>}
  </>}
 </section>;
}
