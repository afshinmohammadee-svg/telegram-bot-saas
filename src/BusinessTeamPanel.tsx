import {useCallback,useEffect,useState} from "react";
import {createPortal} from "react-dom";
import {UserPlus,Users,Trash2,RefreshCw,ShieldCheck,Mail,Eye,LockKeyhole} from "lucide-react";
import * as Switch from "@radix-ui/react-switch";
import {PanelError,PanelLoading} from "./PanelStates";

type Operator={id:string;name:string;email:string;is_active:boolean;created_at?:string;permissions:Record<string,boolean>};
const READ_ONLY_OPERATOR_PERMISSIONS:Record<string,boolean>={
  "inbox.read":true,"customers.read":true,"crm.read":true,"crm.write":false,
  "orders.read":true,"orders.create":false,"orders.manage":false,
  "reservations.read":true,"reservations.manage":false,
  "storefront_requests.read":true,"storefront_requests.manage":false
};
const permissionDescriptions:Record<string,string>={
  "inbox.read":"دیدن پیام‌ها و تاریخچه گفت‌وگوها",
  "customers.read":"دسترسی به اطلاعات و سوابق مشتریان",
  "crm.read":"دیدن پرونده‌ها و پیگیری‌های ثبت‌شده",
  "crm.write":"ویرایش اطلاعات و پیگیری‌های مشتری",
  "orders.read":"دیدن فهرست و جزئیات سفارش‌ها",
  "orders.create":"ثبت سفارش تازه برای مشتری",
  "orders.manage":"تغییر وضعیت و مدیریت سفارش‌ها",
  "reservations.read":"دیدن درخواست‌ها و جزئیات رزرو",
  "reservations.manage":"تأیید، لغو یا تکمیل رزرو",
  "storefront_requests.read":"دیدن درخواست‌های ثبت‌شده از صفحه عمومی",
  "storefront_requests.manage":"رسیدگی و تغییر وضعیت درخواست‌ها"
};
const permissionGroups=[
  {title:"گفت‌وگوها",items:[["inbox.read","مشاهده گفت‌وگوها"]]},
  {title:"مشتریان و CRM",items:[["customers.read","مشاهده اطلاعات مشتریان"],["crm.read","مشاهده پرونده‌های CRM"],["crm.write","ویرایش پرونده و پیگیری مشتری"]]},
  {title:"فروش و رزرو",items:[["orders.read","مشاهده سفارش‌ها"],["orders.create","ثبت سفارش جدید"],["orders.manage","تغییر وضعیت سفارش‌ها"],["reservations.read","مشاهده رزروها"],["reservations.manage","تأیید، لغو و تکمیل رزرو"]]},
  {title:"صفحه عمومی",items:[["storefront_requests.read","مشاهده درخواست‌های صفحه عمومی"],["storefront_requests.manage","مدیریت درخواست‌های صفحه عمومی"]]},
] as const;
type Props={openWizard?:boolean;onWizardClose?:()=>void};
export function BusinessTeamPanel({openWizard=false,onWizardClose}:Props){
  const [operators,setOperators]=useState<Operator[]>([]);
  const [canManage,setCanManage]=useState(false);
  const [name,setName]=useState("");
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const [wizardOpen,setWizardOpen]=useState(false);
  const [wizardStep,setWizardStep]=useState(0);
  useEffect(()=>{if(openWizard){setWizardOpen(true);setWizardStep(0);setError("");}},[openWizard]);
  function closeWizard(){if(saving)return;setWizardOpen(false);setWizardStep(0);setError("");onWizardClose?.();}
  const load=useCallback(async()=>{setLoading(true);setError("");try{const r=await fetch("/api/business-team",{credentials:"same-origin"});const d=await r.json();if(!r.ok)throw new Error(d.error||"دریافت فهرست اپراتورها ناموفق بود.");setOperators(d.operators||[]);setCanManage(d.canManage===true)}catch(e){setError(e instanceof Error?e.message:"خطا در دریافت اطلاعات")}finally{setLoading(false)}},[]);
  useEffect(()=>{void load()},[load]);
  async function add(){if(saving)return;if(name.trim().length<2){setError("نام اپراتور باید حداقل ۲ نویسه باشد.");return}if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())){setError("ایمیل معتبر وارد کن.");return}if(password.length<8||password.length>72){setError("رمز عبور باید بین ۸ تا ۷۲ نویسه باشد.");return}setSaving(true);setError("");setNotice("");try{const r=await fetch("/api/business-team",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,email,password})});const d=await r.json();if(!r.ok)throw new Error(d.error||"ثبت اپراتور انجام نشد.");setName("");setEmail("");setPassword("");setNotice("حساب اپراتور ساخته و به فضای کاری اضافه شد.");setWizardOpen(false);setWizardStep(0);onWizardClose?.();await load()}catch(e){setError(e instanceof Error?e.message:"ثبت اپراتور انجام نشد.")}finally{setSaving(false)}}
  async function savePermissions(operator:Operator){if(saving)return;setSaving(true);setError("");setNotice("");try{const r=await fetch("/api/business-team",{method:"PUT",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:operator.id,permissions:operator.permissions})});const d=await r.json();if(!r.ok)throw new Error(d.error||"ذخیره مجوزها انجام نشد.");setNotice("مجوزهای اپراتور ذخیره شد.");await load()}catch(e){setError(e instanceof Error?e.message:"ذخیره مجوزها انجام نشد.")}finally{setSaving(false)}}
  function togglePermission(id:string,key:string,checked:boolean){setOperators(rows=>rows.map(o=>o.id===id?{...o,permissions:{...o.permissions,[key]:checked}}:o))}
  async function remove(id:string){if(!window.confirm("دسترسی این اپراتور به فضای کاری غیرفعال شود؟"))return;setError("");try{const r=await fetch("/api/business-team",{method:"DELETE",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({id})});const d=await r.json();if(!r.ok)throw new Error(d.error||"حذف دسترسی انجام نشد.");setNotice("دسترسی اپراتور غیرفعال شد.");await load()}catch(e){setError(e instanceof Error?e.message:"حذف دسترسی انجام نشد.")}}
  return <section className="portal-panel business-team" dir="rtl">
    <div className="portal-panel-head"><div><h3>مدیریت اپراتورها</h3><p>برای پاسخ‌گویی به گفت‌وگوها، اعضای مورداعتماد را به فضای کاری اضافه کن.</p></div><button className="business-edit" onClick={()=>void load()}><RefreshCw size={14}/> تازه‌سازی</button></div>
    {wizardOpen&&canManage&&createPortal(<div className="portal-modal-bg business-team-wizard-backdrop" onClick={closeWizard}><section className="portal-modal business-team-wizard" dir="rtl" onClick={e=>e.stopPropagation()}><header><div><span>افزودن همکار · {wizardStep+1} از ۲</span><h2>دعوت از اپراتور</h2><p>{wizardStep===0?"اطلاعات ورود همکارت را وارد کن.":"اطلاعات را بررسی کن و حساب اپراتور را بساز."}</p></div><button type="button" onClick={closeWizard}>×</button></header><div className="portal-wizard-progress"><i style={{width:((wizardStep+1)/2*100)+"%"}}/></div><div className="portal-wizard-content">{wizardStep===0?<div className="portal-fields"><label>نام و نام خانوادگی<input value={name} onChange={e=>setName(e.target.value)} placeholder="مثلاً علی رضایی" maxLength={100}/></label><label>ایمیل ورود<input type="email" dir="ltr" value={email} onChange={e=>setEmail(e.target.value)} placeholder="operator@example.com" maxLength={254}/></label><label>رمز عبور اولیه<input type="password" dir="ltr" value={password} onChange={e=>setPassword(e.target.value)} placeholder="حداقل ۸ نویسه" minLength={8} maxLength={72}/></label></div>:<div className="portal-wizard-section"><h3>{name.trim()}</h3><p dir="ltr">{email.trim()}</p><p>برای ورود، اپراتور از ایمیل و رمز عبوری که تعیین کردی استفاده می‌کند. پس از ساخت، می‌توانی مجوز هر بخش را جداگانه تنظیم کنی.</p><div className="portal-includes"><ShieldCheck size={18}/><span><b>دسترسی اولیه</b><small>دسترسی اولیه فقط برای مشاهده؛ مدیر می‌تواند مجوز ثبت و تغییر را جداگانه فعال کند</small></span></div></div>}</div>{error&&<div className="portal-wizard-error-backdrop" role="presentation"><section className="portal-wizard-error" role="alertdialog" aria-modal="true"><span className="portal-wizard-error-icon">!</span><h3>امکان ادامه نیست</h3><p>{error}</p><button type="button" onClick={()=>setError("")}>متوجه شدم</button></section></div>}<div className="portal-modal-actions"><button type="button" onClick={()=>wizardStep===0?closeWizard():setWizardStep(0)}>{wizardStep===0?"انصراف":"مرحله قبل"}</button><button type="button" disabled={saving||(wizardStep===0&&(name.trim().length<2||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())||password.length<8||password.length>72))} onClick={()=>wizardStep===0?setWizardStep(1):void add()}>{saving?"در حال ساخت…":wizardStep===0?"بررسی اطلاعات":"ساخت حساب و افزودن اپراتور"}</button></div></section></div>,document.body)}
    {notice&&<div className="portal-notice">{notice}</div>}{error&&<PanelError message={error} onRetry={()=>void load()}/>}
    {canManage&&<div className="business-item-title"><b><UserPlus size={17}/> افزودن همکار</b><button className="business-team-submit" onClick={()=>{setWizardOpen(true);setWizardStep(0);setError("");}}>شروع ویزارد افزودن اپراتور</button></div>}
    {!canManage&&<div className="portal-empty-inline"><ShieldCheck size={25}/><b>دسترسی اپراتور</b><small>مدیریت اعضا و تغییر مجوزها فقط برای مدیر اصلی فضای کاری فعال است.</small></div>}
    <div className="business-item-title"><b><Users size={17}/> اعضای فضای کاری</b><span>{operators.length.toLocaleString("fa-IR")} اپراتور</span></div>
    {loading?<PanelLoading label="در حال دریافت فهرست اپراتورها…" rows={2}/>:error?null:operators.length===0?<div className="portal-empty-inline"><Users size={26}/><b>هنوز اپراتوری اضافه نشده</b><small>با فرم بالا اولین اپراتور را ثبت کن.</small></div>:<div className="business-team-list">{operators.map(o=><article className="business-team-row" key={o.id}><span className="business-team-avatar"><Users size={18}/></span><div className="business-team-info"><b>{o.name}</b><small dir="ltr"><Mail size={12}/> {o.email}</small></div><span className={o.is_active?"business-status-on":"business-status-off"}>{o.is_active?"فعال":"غیرفعال"}</span>{canManage&&o.is_active&&Object.keys(READ_ONLY_OPERATOR_PERMISSIONS).some(key=>READ_ONLY_OPERATOR_PERMISSIONS[key]===false&&o.permissions?.[key]===true)&&<div className="portal-notice">برای این اپراتور مجوزهای ثبت یا تغییر فعال است؛ در صورت نیاز از «بازنشانی به فقط مشاهده» استفاده کن.</div>}{canManage&&o.is_active&&<div className="business-team-actions"><button onClick={()=>void remove(o.id)}><Trash2 size={13}/> غیرفعال‌کردن دسترسی</button></div>}{canManage&&o.is_active&&<div className="operator-permissions"><b>دسترسی‌های این اپراتور</b><div className="operator-permission-groups">{permissionGroups.map(group=><div className="operator-permission-group" key={group.title}><strong>{group.title}</strong><div>{group.items.map(([key,label])=><div className="operator-permission-item" key={key}><div className="operator-permission-copy"><span className="operator-permission-kind">{key.endsWith(".read")?"مشاهده":"عملیاتی"}</span><b>{label}</b><small>{permissionDescriptions[key]||"دسترسی این بخش برای اپراتور"}</small></div><Switch.Root className="operator-permission-switch" checked={o.permissions?.[key]===true} onCheckedChange={checked=>togglePermission(o.id,key,checked)} aria-label={label}><Switch.Thumb className="operator-permission-switch-thumb"/></Switch.Root></div>)}</div></div>)}</div><div className="business-add-group"><button className="business-edit" disabled={saving} onClick={()=>void savePermissions({...o,permissions:{...READ_ONLY_OPERATOR_PERMISSIONS}})}>بازنشانی به فقط مشاهده</button><button className="business-edit" disabled={saving} onClick={()=>void savePermissions(o)}>{saving?"در حال ذخیره…":"ذخیره مجوزها"}</button></div></div>}</article>)}</div>}
  </section>;
}
