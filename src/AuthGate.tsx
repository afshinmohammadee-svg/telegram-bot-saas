import { lazy, Suspense, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { authClient } from "./lib/auth-client";
import { Bot, LogIn, ShieldCheck, UserPlus, Sparkles, Eye, EyeOff } from "lucide-react";
const App=lazy(async()=>{const[m]=await Promise.all([import("./App"),import("./portal.css")]);return m});
const SuperAdminPanel=lazy(async()=>{const[m]=await Promise.all([import("./SuperAdminPanel"),import("./portal.css")]);return m});
const CustomerPortalPage=lazy(async()=>{const[m]=await Promise.all([import("./CustomerPortalPage"),import("./portal.css")]);return m});
const PublicStorefrontPage=lazy(async()=>{const[m]=await Promise.all([import("./PublicStorefrontPage"),import("./portal.css")]);return m});
const LandingPage=lazy(()=>import("./LandingPage"));
const themedLoading=<div className="auth-screen" dir="rtl" style={{background:"var(--portal-bg)",color:"var(--portal-text)"}}><div className="auth-card auth-card-vivid auth-role-loading"><Bot/><p>در حال ورود به فضای کاری…</p><span className="auth-loading-bar"/></div></div>;
type AuthUser={id:string;name:string;email:string;role?:string};
export default function AuthGate(){
 const {data:session,isPending,refetch}=authClient.useSession();
 const [mode,setMode]=useState<"login"|"signup">(()=>new URLSearchParams(window.location.search).get("mode")==="signup"?"signup":"login");
 const [name,setName]=useState("");const [email,setEmail]=useState("");const [password,setPassword]=useState("");
 const [error,setError]=useState("");const [success,setSuccess]=useState("");const [busy,setBusy]=useState(false);const [showPassword,setShowPassword]=useState(false);
 const user=session?.user as AuthUser|undefined;
 const [databaseRole,setDatabaseRole]=useState<string|undefined>(undefined);const [roleLoading,setRoleLoading]=useState(false);
 useEffect(()=>{let alive=true;if(!user){setDatabaseRole(undefined);setRoleLoading(false);return()=>{alive=false}}setRoleLoading(true);fetch("/api/account",{credentials:"same-origin",cache:"no-store"}).then(r=>r.ok?r.json():null).then(d=>{if(alive&&d?.role)setDatabaseRole(d.role)}).catch(()=>{}).finally(()=>{if(alive)setRoleLoading(false)});return()=>{alive=false}},[user?.id]);
 async function submit(e:FormEvent){e.preventDefault();setBusy(true);setError("");setSuccess("");
  try{
   if(mode==="signup"){
    const result=await authClient.signUp.email({name:name.trim(),email:email.trim(),password});
    if(result.error)throw new Error(result.error.message||"ثبت‌نام انجام نشد.");
   }else{
    const result=await authClient.signIn.email({email:email.trim(),password});
    if(result.error){const status=Number((result.error as any).status||0);const code=String((result.error as any).code||"");if(status===401||code==="INVALID_EMAIL_OR_PASSWORD")throw new Error("ایمیل یا رمز عبور درست نیست. دوباره بررسی کن.");throw new Error("سرویس ورود موقتاً پاسخ‌گو نیست؛ چند لحظه بعد دوباره تلاش کن.");}
   }
   // Refresh the session first so the bootstrap request always carries the newly
   // issued cookie, including on mobile browsers with stricter cookie timing.
   await refetch();
   // Retry the idempotent workspace bootstrap after signup and login. This repairs
   // accounts whose initial trial provisioning did not complete on the first attempt.
   try{
    const bootstrap=await fetch("/api/account/bootstrap",{method:"POST",credentials:"same-origin",cache:"no-store"});
    const data=await bootstrap.json().catch(()=>({}));
    if(!bootstrap.ok)throw new Error(data.error||"فعال‌سازی پلن کامل نشد.");
    if(!["trialing","active"].includes(String(data.subscription?.status||"")))throw new Error("پلن فعالی برای فضای کاری پیدا نشد.");
    if(mode==="signup")setSuccess("حساب ساخته شد؛ پلن آزمایشی سه‌روزه فعال است.");
   }catch{
    if(mode==="signup")setSuccess("حساب ساخته شد؛ فعال‌سازی پلن کامل نشد. پس از ورود، راه‌اندازی دوباره تلاش می‌کند.");
   }
  }catch(cause){const message=cause instanceof Error?cause.message:"";setError(message.includes("already")||message.includes("unique")?"این ایمیل قبلاً ثبت شده است.":message.includes("password")?"رمز عبور باید حداقل ۱۲ نویسه باشد.":message||"ارتباط با سامانه برقرار نشد؛ دوباره تلاش کن.");}
  finally{setBusy(false)}
 }
 async function signOut(){try{const result=await authClient.signOut();if(result?.error)throw new Error(result.error.message||"خروج از حساب انجام نشد.");}catch(error){console.error("Sign out failed",error);setError("خروج از حساب انجام نشد؛ اتصال را بررسی کن و دوباره بزن.");return;}try{await refetch()}catch(error){console.error("Session refresh after sign out failed",error)}window.location.replace("/") }
 if(window.location.pathname==="/customer")return <Suspense fallback={null}><CustomerPortalPage/></Suspense>;
 if(window.location.pathname.startsWith("/s/"))return <Suspense fallback={null}><PublicStorefrontPage/></Suspense>;
 if(isPending)return <div className="auth-screen auth-screen-animated" dir="rtl"><div className="auth-card"><Bot/><p>در حال بررسی نشست امن…</p></div></div>;
 if(!user&&window.location.pathname==="/")return <Suspense fallback={null}><LandingPage/></Suspense>;
 if(!user)return <div className="auth-screen auth-screen-animated" dir="rtl"><form className="auth-card auth-card-vivid auth-card-enter" onSubmit={submit}>
  <div className="auth-brand"><span><Bot size={25}/></span><div><b>هیرا همراه</b><small>دستیار هوشمند کسب‌وکار</small></div></div>
  <div className="auth-welcome-icon">{mode==="signup"?<UserPlus size={24}/>:<Sparkles size={24}/>}</div>
  <h1>{mode==="signup"?"شروع رایگان سه‌روزه":"خوش برگشتی"}</h1>
  <p className="auth-subtitle">{mode==="signup"?"حساب بساز و بدون پرداخت، سه روز امکانات آزمایشی را امتحان کن.":"برای ورود، اطلاعات حساب خودت را وارد کن."}</p>
  {mode==="signup"&&<><label htmlFor="signup-name">نام و نام خانوادگی</label><input id="signup-name" autoComplete="name" value={name} onChange={e=>setName(e.target.value)} placeholder="مثلاً علی رضایی" required maxLength={80}/></>}
  <label htmlFor="login-email">ایمیل</label><input id="login-email" type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com" required/>
  <label htmlFor="login-password">رمز عبور</label><div className="auth-password-wrap"><input id="login-password" type={showPassword?"text":"password"} autoComplete={mode==="signup"?"new-password":"current-password"} value={password} onChange={e=>setPassword(e.target.value)} minLength={mode==="signup"?12:8} maxLength={72} placeholder={mode==="signup"?"حداقل ۱۲ نویسه":"رمز عبور"} required/><button type="button" onClick={()=>setShowPassword(!showPassword)} aria-label={showPassword?"پنهان کردن رمز":"نمایش رمز"}>{showPassword?<EyeOff size={17}/>:<Eye size={17}/>}</button></div>
  {error&&<div className="auth-error" role="alert">{error}</div>}{success&&<div className="auth-success" role="status">{success}</div>}
  <button className="auth-submit" disabled={busy}>{mode==="signup"?<UserPlus size={17}/>:<LogIn size={17}/>}{busy?"لطفاً صبر کن…":mode==="signup"?"ساخت حساب رایگان":"ورود به پنل"}</button>
  <div className="auth-secure"><ShieldCheck size={16}/>{mode==="signup"?"سه روز رایگان · بدون نیاز به کارت بانکی":"ورود امن به فضای کاری"}</div>
  <button type="button" className="auth-mode-toggle" onClick={()=>{setMode(mode==="signup"?"login":"signup");setError("");setSuccess("")}}>{mode==="signup"?"قبلاً حساب ساختی؟ ورود":"حساب نداری؟ ثبت‌نام رایگان"}</button>
 </form></div>;
 if(busy||(roleLoading&&!databaseRole&&!user.role))return themedLoading;
 if((databaseRole??user.role)==="super_admin")return <Suspense fallback={null}><SuperAdminPanel user={{...user,role:"super_admin"}} onSignOut={signOut}/></Suspense>;
 return <Suspense fallback={themedLoading}><App user={user} onSignOut={signOut}/></Suspense>;
}
