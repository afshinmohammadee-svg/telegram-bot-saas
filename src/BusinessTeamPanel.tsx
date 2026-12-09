import {useCallback,useEffect,useState} from "react";
import {UserPlus,Users,Trash2,RefreshCw,ShieldCheck,Mail} from "lucide-react";
import {PanelError,PanelLoading} from "./PanelStates";

type Operator={id:string;name:string;email:string;is_active:boolean;created_at?:string;permissions:Record<string,boolean>};
const permissionGroups=[
  {title:"گفت‌وگوها",items:[["inbox.read","مشاهده گفت‌وگوها"],["inbox.reply","پاسخ‌دادن به پیام‌ها"]]},
  {title:"مشتریان و CRM",items:[["customers.read","مشاهده اطلاعات مشتریان"],["crm.read","مشاهده پرونده‌های CRM"],["crm.write","ویرایش پرونده و پیگیری مشتری"]]},
  {title:"فروش و رزرو",items:[["orders.read","مشاهده سفارش‌ها"],["orders.create","ثبت سفارش جدید"],["orders.manage","تغییر وضعیت سفارش‌ها"],["reservations.read","مشاهده رزروها"],["reservations.manage","تأیید، لغو و تکمیل رزرو"]]},
  {title:"صفحه عمومی",items:[["storefront_requests.read","مشاهده درخواست‌های صفحه عمومی"],["storefront_requests.manage","مدیریت درخواست‌های صفحه عمومی"]]},
  {title:"کاتالوگ",items:[["catalog.read","مشاهده محصولات و خدمات"]]}
] as const;
export function BusinessTeamPanel(){
  const [operators,setOperators]=useState<Operator[]>([]);
  const [canManage,setCanManage]=useState(false);
  const [name,setName]=useState("");
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const load=useCallback(async()=>{setLoading(true);setError("");try{const r=await fetch("/api/business-team",{credentials:"same-origin"});const d=await r.json();if(!r.ok)throw new Error(d.error||"دریافت فهرست اپراتورها ناموفق بود.");setOperators(d.operators||[]);setCanManage(d.canManage===true)}catch(e){setError(e instanceof Error?e.message:"خطا در دریافت اطلاعات")}finally{setLoading(false)}},[]);
  useEffect(()=>{void load()},[load]);
  async function add(){if(saving)return;if(name.trim().length<2){setError("نام اپراتور باید حداقل ۲ نویسه باشد.");return}if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email.trim())){setError("ایمیل معتبر وارد کن.");return}if(password.length<8||password.length>72){setError("رمز عبور باید بین ۸ تا ۷۲ نویسه باشد.");return}setSaving(true);setError("");setNotice("");try{const r=await fetch("/api/business-team",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({name,email,password})});const d=await r.json();if(!r.ok)throw new Error(d.error||"ثبت اپراتور انجام نشد.");setName("");setEmail("");setPassword("");setNotice("حساب اپراتور ساخته و به فضای کاری اضافه شد.");await load()}catch(e){setError(e instanceof Error?e.message:"ثبت اپراتور انجام نشد.")}finally{setSaving(false)}}
  async function savePermissions(operator:Operator){if(saving)return;setSaving(true);setError("");setNotice("");try{const r=await fetch("/api/business-team",{method:"PUT",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:operator.id,permissions:operator.permissions})});const d=await r.json();if(!r.ok)throw new Error(d.error||"ذخیره مجوزها انجام نشد.");setNotice("مجوزهای اپراتور ذخیره شد.");await load()}catch(e){setError(e instanceof Error?e.message:"ذخیره مجوزها انجام نشد.")}finally{setSaving(false)}}
  function togglePermission(id:string,key:string,checked:boolean){setOperators(rows=>rows.map(o=>o.id===id?{...o,permissions:{...o.permissions,[key]:checked}}:o))}
  async function remove(id:string){if(!window.confirm("دسترسی این اپراتور به فضای کاری غیرفعال شود؟"))return;setError("");try{const r=await fetch("/api/business-team",{method:"DELETE",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({id})});const d=await r.json();if(!r.ok)throw new Error(d.error||"حذف دسترسی انجام نشد.");setNotice("دسترسی اپراتور غیرفعال شد.");await load()}catch(e){setError(e instanceof Error?e.message:"حذف دسترسی انجام نشد.")}}
  return <section className="portal-panel business-team" dir="rtl">
    <div className="portal-panel-head"><div><h3>مدیریت اپراتورها</h3><p>برای پاسخ‌گویی به گفت‌وگوها، اعضای مورداعتماد را به فضای کاری اضافه کن.</p></div><button className="business-edit" onClick={()=>void load()}><RefreshCw size={14}/> تازه‌سازی</button></div>
    {notice&&<div className="portal-notice">{notice}</div>}{error&&<PanelError message={error} onRetry={()=>void load()}/>}
    {canManage&&<div><div className="business-item-title"><b><UserPlus size={17}/> افزودن اپراتور جدید</b></div><div className="business-team-form">
      <label>نام و نام خانوادگی<input value={name} onChange={e=>setName(e.target.value)} placeholder="مثلاً علی رضایی" maxLength={100}/></label>
      <label>ایمیل ورود<input type="email" dir="ltr" value={email} onChange={e=>setEmail(e.target.value)} placeholder="operator@example.com" maxLength={254}/></label>
      <label>رمز عبور اولیه<input type="password" dir="ltr" value={password} onChange={e=>setPassword(e.target.value)} placeholder="حداقل ۸ نویسه" minLength={8} maxLength={72}/></label>
      <button className="business-team-submit" disabled={saving||name.trim().length<2||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())||password.length<8||password.length>72} onClick={()=>void add()}>{saving?"در حال ثبت…":"ساخت حساب و افزودن اپراتور"}</button>
    </div><p className="business-editor-footer"><span>اپراتور تازه به‌صورت پیش‌فرض به کارهای روزمره دسترسی دارد؛ پس از ساخت، مجوز هر بخش را جداگانه تنظیم کن. مدیریت اعضا و تنظیمات اصلی فقط برای مدیر اصلی است.</span></p></div>}
    {!canManage&&<div className="portal-empty-inline"><ShieldCheck size={25}/><b>دسترسی اپراتور</b><small>مدیریت اعضا و تغییر مجوزها فقط برای مدیر اصلی فضای کاری فعال است.</small></div>}
    <div className="business-item-title"><b><Users size={17}/> اعضای فضای کاری</b><span>{operators.length.toLocaleString("fa-IR")} اپراتور</span></div>
    {loading?<PanelLoading label="در حال دریافت فهرست اپراتورها…" rows={2}/>:error?null:operators.length===0?<div className="portal-empty-inline"><Users size={26}/><b>هنوز اپراتوری اضافه نشده</b><small>با فرم بالا اولین اپراتور را ثبت کن.</small></div>:<div className="business-team-list">{operators.map(o=><article className="business-team-row" key={o.id}><span className="business-team-avatar"><Users size={18}/></span><div className="business-team-info"><b>{o.name}</b><small dir="ltr"><Mail size={12}/> {o.email}</small></div><span className={o.is_active?"business-status-on":"business-status-off"}>{o.is_active?"فعال":"غیرفعال"}</span>{canManage&&o.is_active&&<div className="business-team-actions"><button onClick={()=>void remove(o.id)}><Trash2 size={13}/> غیرفعال‌کردن دسترسی</button></div>}{canManage&&o.is_active&&<div className="operator-permissions"><b>دسترسی‌های این اپراتور</b><div className="operator-permission-groups">{permissionGroups.map(group=><div className="operator-permission-group" key={group.title}><strong>{group.title}</strong><div>{group.items.map(([key,label])=><label key={key}><input type="checkbox" checked={o.permissions?.[key]===true} onChange={e=>togglePermission(o.id,key,e.target.checked)}/><span>{label}</span></label>)}</div></div>)}</div><button className="business-edit" disabled={saving} onClick={()=>void savePermissions(o)}>{saving?"در حال ذخیره…":"ذخیره مجوزها"}</button></div>}</article>)}</div>}
  </section>;
}
