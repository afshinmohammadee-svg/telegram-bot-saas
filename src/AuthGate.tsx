import { lazy, Suspense, useEffect, useState } from "react";
import AsyncButton from "./components/AsyncButton";
import type { FormEvent } from "react";
import { authClient } from "./lib/auth-client";
import { Bot, LogIn, ShieldCheck, UserPlus, Sparkles, Eye, EyeOff } from "lucide-react";
const App=lazy(async()=>{const[m]=await Promise.all([import("./App"),import("./portal.css")]);return m});
const SuperAdminPanel=lazy(async()=>{const[m]=await Promise.all([import("./SuperAdminPanel"),import("./portal.css")]);return m});
const CustomerPortalPage=lazy(async()=>{const[m]=await Promise.all([import("./CustomerPortalPage"),import("./portal.css")]);return m});
const PublicStorefrontPage=lazy(async()=>{const[m]=await Promise.all([import("./PublicStorefrontPage"),import("./portal.css")]);return m});
const LandingPage=lazy(()=>import("./LandingPage"));
const themedLoading=<div className="auth-screen" dir="rtl" style={{background:"var(--portal-bg)",color:"var(--portal-text)"}}><div className="auth-card auth-card-vivid auth-role-loading"><Bot/><p>در حال ورود به فضای کاری…</p><span className="auth-loading-bar"/></div></div>;
type AuthUser={id:string;name:string;email:string;role?:string;emailVerified?:boolean};
// Accept Persian/Arabic digits in the code input and keep only 0-9.
const normalizeCodeInput=(value:string)=>value.replace(/[۰-۹]/g,d=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g,d=>String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/\D/g,"").slice(0,6);
const codeErrorMessage=(data:any,fallback:string)=>{const key=[data?.status,data?.code,data?.error].find(v=>typeof v==="string"&&v in CODE_ERROR_MESSAGES);if(key)return CODE_ERROR_MESSAGES[key as string];if(typeof data?.error==="string"&&/[^\x00-\x7F]/.test(data.error))return data.error;return fallback};
const CODE_ERROR_MESSAGES:Record<string,string>={invalid:"کد واردشده درست نیست. دوباره بررسی کن.",expired:"این کد منقضی شده است. کد جدید بگیر.",too_many_attempts:"تعداد تلاش‌ها تمام شد. کد جدید بگیر و دوباره امتحان کن.",none:"کد فعالی برای این ایمیل نیست. کد جدید بگیر.",cooldown:"برای گرفتن کد جدید کمی صبر کن.",not_configured:"ارسال ایمیل فعلاً تنظیم نشده است؛ کمی بعد دوباره تلاش کن یا با پشتیبانی در تماس باش.",send_failed:"ارسال کد انجام نشد؛ چند لحظه بعد دوباره تلاش کن.",email_mismatch:"این کد برای ایمیل دیگری صادر شده است.",user_not_found:"حسابی با این ایمیل پیدا نشد."};
export default function AuthGate(){
 const {data:session,isPending,refetch}=authClient.useSession();
 const [mode,setMode]=useState<"login"|"signup">(()=>new URLSearchParams(window.location.search).get("mode")==="signup"?"signup":"login");
 const [name,setName]=useState("");const [email,setEmail]=useState("");const [password,setPassword]=useState("");
 const [error,setError]=useState("");const [success,setSuccess]=useState("");const [busy,setBusy]=useState(false);const [showPassword,setShowPassword]=useState(false);
 const user=session?.user as AuthUser|undefined;
 // Email verification step: shown after signup/login when the account is
 // unverified, including a signup that returned no session (pendingVerifyEmail
 // then carries the address; the verify/resend endpoints accept {email,...}
 // and use the session instead when one exists).
 const [pendingVerifyEmail,setPendingVerifyEmail]=useState<string|null>(null);
 const [verifiedLocally,setVerifiedLocally]=useState(false);
 const [code,setCode]=useState("");const [codeBusy,setCodeBusy]=useState(false);const [resendBusy,setResendBusy]=useState(false);
 const [codeError,setCodeError]=useState("");const [codeSuccess,setCodeSuccess]=useState("");const [resendIn,setResendIn]=useState(0);
 const verifyEmail=user?.email||pendingVerifyEmail||email.trim();
 const needsVerification=!verifiedLocally&&user?.emailVerified!==true&&(pendingVerifyEmail!==null||user?.emailVerified===false);
 useEffect(()=>{if(resendIn<=0)return;const timer=setTimeout(()=>setResendIn(seconds=>Math.max(0,seconds-1)),1000);return()=>clearTimeout(timer)},[resendIn]);
 function startVerificationStep(address:string){setPendingVerifyEmail(address.trim());setCode("");setCodeError("");setCodeSuccess("");setResendIn(60)}
 const [databaseRole,setDatabaseRole]=useState<string|undefined>(undefined);const [roleLoading,setRoleLoading]=useState(false);
 useEffect(()=>{let alive=true;if(!user){setDatabaseRole(undefined);setRoleLoading(false);return()=>{alive=false}}setRoleLoading(true);fetch("/api/account",{credentials:"same-origin",cache:"no-store"}).then(r=>r.ok?r.json():null).then(d=>{if(alive&&d?.role)setDatabaseRole(d.role)}).catch(()=>{}).finally(()=>{if(alive)setRoleLoading(false)});return()=>{alive=false}},[user?.id]);
 async function bootstrapWorkspace(){
   const bootstrap=await fetch("/api/account/bootstrap",{method:"POST",credentials:"same-origin",cache:"no-store"});
   const data=await bootstrap.json().catch(()=>({}));
   if(!bootstrap.ok)throw new Error(data.error||"فعال‌سازی پلن کامل نشد.");
   if(!["trialing","active"].includes(String(data.subscription?.status||"")))throw new Error("پلن فعالی برای فضای کاری پیدا نشد.");
 }
 async function submit(e:FormEvent){e.preventDefault();setBusy(true);setError("");setSuccess("");setVerifiedLocally(false);
  try{
   let verificationRequired=false;
   if(mode==="signup"){
    const result=await authClient.signUp.email({name:name.trim(),email:email.trim(),password});
    if(result.error)throw new Error(result.error.message||"ثبت‌نام انجام نشد.");
    // Better Auth returns {token,user}; with email verification required the
    // token/session may be absent and user.emailVerified is false.
    const data=result.data as any;
    verificationRequired=data?.user?.emailVerified===false||data?.emailVerified===false||data?.verificationRequired===true||data?.requiresEmailVerification===true||(!data?.token&&!!data?.user);
   }else{
    const result=await authClient.signIn.email({email:email.trim(),password});
    if(result.error){const status=Number((result.error as any).status||0);const code=String((result.error as any).code||"");if(status===401||code==="INVALID_EMAIL_OR_PASSWORD")throw new Error("ایمیل یا رمز عبور درست نیست. دوباره بررسی کن.");throw new Error("سرویس ورود موقتاً پاسخ‌گو نیست؛ چند لحظه بعد دوباره تلاش کن.");}
    const data=result.data as any;
    verificationRequired=data?.user?.emailVerified===false||data?.emailVerified===false||data?.verificationRequired===true||data?.requiresEmailVerification===true;
   }
   if(verificationRequired){
    // A code was issued by the server on signup/login; show the code step
    // instead of the panel and defer workspace bootstrap until verified.
    startVerificationStep(email);
    await refetch().catch(()=>{});
    return;
   }
   // Refresh the session first so the bootstrap request always carries the newly
   // issued cookie, including on mobile browsers with stricter cookie timing.
   await refetch();
   // Retry the idempotent workspace bootstrap after signup and login. This repairs
   // accounts whose initial trial provisioning did not complete on the first attempt.
   try{
    await bootstrapWorkspace();
    if(mode==="signup")setSuccess("حساب ساخته شد؛ پلن آزمایشی سه‌روزه فعال است.");
   }catch{
    if(mode==="signup")setSuccess("حساب ساخته شد؛ فعال‌سازی پلن کامل نشد. پس از ورود، راه‌اندازی دوباره تلاش می‌کند.");
   }
  }catch(cause){const message=cause instanceof Error?cause.message:"";setError(message.includes("already")||message.includes("unique")?"این ایمیل قبلاً ثبت شده است.":message.includes("password")?"رمز عبور باید حداقل ۸ نویسه باشد.":message||"ارتباط با سامانه برقرار نشد؛ دوباره تلاش کن.");}
  finally{setBusy(false)}
 }
 async function verifyCode(e:FormEvent){e.preventDefault();if(code.length!==6||codeBusy)return;setCodeBusy(true);setCodeError("");setCodeSuccess("");
  const hadSession=!!user;
  try{
   const response=await fetch("/api/auth/email-code/verify",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:verifyEmail,code})});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data?.emailVerified===false)throw new Error(codeErrorMessage(data,"تأیید کد انجام نشد؛ دوباره تلاش کن."));
   setCodeSuccess("ایمیل تأیید شد؛ در حال ورود به فضای کاری…");
   await refetch().catch(()=>{});
   // With a session (or one the verify endpoint just set) go straight to the
   // panel; bootstrap now that the account is verified. Without any session
   // the user signs in with the password they just chose.
   let hasSession=hadSession;
   if(!hasSession){const account=await fetch("/api/account",{credentials:"same-origin",cache:"no-store"}).catch(()=>null);hasSession=!!account?.ok;if(hasSession)await refetch().catch(()=>{})}
   if(hasSession){
    setVerifiedLocally(true);setPendingVerifyEmail(null);
    try{await bootstrapWorkspace()}catch{/* panel entry retries provisioning */}
   }else{
    setPendingVerifyEmail(null);setCode("");setMode("login");setPassword("");
    setSuccess("ایمیل تأیید شد؛ حالا با همان ایمیل و رمز عبور وارد شو.");
   }
  }catch(cause){setCodeError(cause instanceof Error&&cause.message?cause.message:"ارتباط با سامانه برقرار نشد؛ دوباره تلاش کن.")}
  finally{setCodeBusy(false)}
 }
 async function resendCode(){if(resendBusy||resendIn>0)return;setResendBusy(true);setCodeError("");setCodeSuccess("");
  try{
   const response=await fetch("/api/auth/email-code/resend",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:verifyEmail})});
   const data=await response.json().catch(()=>({}));
   const retryAfter=Number(data?.retryAfterSeconds??data?.retry_after_seconds??0);
   if(!response.ok){
    if(retryAfter>0)setResendIn(Math.ceil(retryAfter));
    throw new Error(codeErrorMessage(data,"ارسال کد انجام نشد؛ چند لحظه بعد دوباره تلاش کن."));
   }
   setResendIn(retryAfter>0?Math.ceil(retryAfter):60);
   setCodeSuccess("کد جدید به ایمیلت فرستاده شد.");
  }catch(cause){setCodeError(cause instanceof Error&&cause.message?cause.message:"ارتباط با سامانه برقرار نشد؛ دوباره تلاش کن.")}
  finally{setResendBusy(false)}
 }
 async function leaveVerification(){setPendingVerifyEmail(null);setCode("");setCodeError("");setCodeSuccess("");if(user)await signOut();else setMode("login")}
 async function signOut(){try{const result=await authClient.signOut();if(result?.error)throw new Error(result.error.message||"خروج از حساب انجام نشد.");}catch(error){console.error("Sign out failed",error);setError("خروج از حساب انجام نشد؛ اتصال را بررسی کن و دوباره بزن.");return;}try{await refetch()}catch(error){console.error("Session refresh after sign out failed",error)}window.location.replace("/") }
 if(window.location.pathname==="/customer")return <Suspense fallback={null}><CustomerPortalPage/></Suspense>;
 if(window.location.pathname.startsWith("/s/"))return <Suspense fallback={null}><PublicStorefrontPage/></Suspense>;
 if(isPending)return <div className="auth-screen auth-screen-animated" dir="rtl"><div className="auth-card"><Bot/><p>در حال بررسی نشست امن…</p></div></div>;
 if(needsVerification)return <div className="auth-screen auth-screen-animated" dir="rtl"><form className="auth-card auth-card-vivid auth-card-enter" onSubmit={verifyCode}>
  <div className="auth-brand"><span><Bot size={25}/></span><div><b>هیرا همراه</b><small>دستیار هوشمند کسب‌وکار</small></div></div>
  <div className="auth-welcome-icon"><ShieldCheck size={24}/></div>
  <h1>تأیید ایمیل</h1>
  <p className="auth-subtitle">کد شش‌رقمی را که به <span dir="ltr">{verifyEmail}</span> فرستادیم وارد کن تا حسابت فعال شود.</p>
  <label htmlFor="email-code">کد تأیید</label><input id="email-code" dir="ltr" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e=>setCode(normalizeCodeInput(e.target.value))} placeholder="------" required autoFocus style={{textAlign:"center",letterSpacing:"8px",fontSize:"20px"}}/>
  {codeError&&<div className="auth-error" role="alert">{codeError}</div>}{codeSuccess&&<div className="auth-success" role="status">{codeSuccess}</div>}
  <AsyncButton className="auth-submit" disabled={codeBusy||code.length!==6}><ShieldCheck size={17}/>{codeBusy?"در حال بررسی…":"تأیید ایمیل"}</AsyncButton>
  <div className="auth-secure"><ShieldCheck size={16}/>کد تا ۱۰ دقیقه معتبر است</div>
  <AsyncButton type="button" className="auth-mode-toggle" onClick={resendCode} disabled={resendBusy||resendIn>0}>{resendBusy?"در حال ارسال…":resendIn>0?`ارسال دوبارهٔ کد تا ${resendIn.toLocaleString("fa-IR")} ثانیهٔ دیگر`:"کد را نگرفتی؟ ارسال دوباره"}</AsyncButton>
  <AsyncButton type="button" className="auth-mode-toggle" onClick={leaveVerification}>{user?"خروج از حساب":"بازگشت به ورود"}</AsyncButton>
 </form></div>;
 if(!user&&window.location.pathname==="/")return <Suspense fallback={null}><LandingPage/></Suspense>;
 if(!user)return <div className="auth-screen auth-screen-animated" dir="rtl"><form className="auth-card auth-card-vivid auth-card-enter" onSubmit={submit}>
  <div className="auth-brand"><span><Bot size={25}/></span><div><b>هیرا همراه</b><small>دستیار هوشمند کسب‌وکار</small></div></div>
  <div className="auth-welcome-icon">{mode==="signup"?<UserPlus size={24}/>:<Sparkles size={24}/>}</div>
  <h1>{mode==="signup"?"شروع رایگان سه‌روزه":"خوش برگشتی"}</h1>
  <p className="auth-subtitle">{mode==="signup"?"حساب بساز و بدون پرداخت، سه روز امکانات آزمایشی را امتحان کن.":"برای ورود، اطلاعات حساب خودت را وارد کن."}</p>
  {mode==="signup"&&<><label htmlFor="signup-name">نام و نام خانوادگی</label><input id="signup-name" autoComplete="name" value={name} onChange={e=>setName(e.target.value)} placeholder="مثلاً علی رضایی" required maxLength={80}/></>}
  <label htmlFor="login-email">ایمیل</label><input id="login-email" type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com" required/>
  <label htmlFor="login-password">رمز عبور</label><div className="auth-password-wrap"><input id="login-password" type={showPassword?"text":"password"} autoComplete={mode==="signup"?"new-password":"current-password"} value={password} onChange={e=>setPassword(e.target.value)} minLength={8} maxLength={72} placeholder={mode==="signup"?"حداقل ۸ نویسه":"رمز عبور"} required/><AsyncButton type="button" onClick={()=>setShowPassword(!showPassword)} aria-label={showPassword?"پنهان کردن رمز":"نمایش رمز"}>{showPassword?<EyeOff size={17}/>:<Eye size={17}/>}</AsyncButton></div>
  {error&&<div className="auth-error" role="alert">{error}</div>}{success&&<div className="auth-success" role="status">{success}</div>}
  <AsyncButton className="auth-submit" disabled={busy}>{mode==="signup"?<UserPlus size={17}/>:<LogIn size={17}/>}{busy?"لطفاً صبر کن…":mode==="signup"?"ساخت حساب رایگان":"ورود به پنل"}</AsyncButton>
  <div className="auth-secure"><ShieldCheck size={16}/>{mode==="signup"?"سه روز رایگان · بدون نیاز به کارت بانکی":"ورود امن به فضای کاری"}</div>
  <AsyncButton type="button" className="auth-mode-toggle" onClick={()=>{setMode(mode==="signup"?"login":"signup");setError("");setSuccess("")}}>{mode==="signup"?"قبلاً حساب ساختی؟ ورود":"حساب نداری؟ ثبت‌نام رایگان"}</AsyncButton>
 </form></div>;
 if(busy||(roleLoading&&!databaseRole&&!user.role))return themedLoading;
 if((databaseRole??user.role)==="super_admin")return <Suspense fallback={null}><SuperAdminPanel user={{...user,role:"super_admin"}} onSignOut={signOut}/></Suspense>;
 return <Suspense fallback={themedLoading}><App user={user} onSignOut={signOut}/></Suspense>;
}
