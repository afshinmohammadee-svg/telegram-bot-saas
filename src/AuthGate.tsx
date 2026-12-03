import { useState } from "react";
import type { FormEvent } from "react";
import { authClient } from "./lib/auth-client";
import { Bot, LogIn, ShieldCheck } from "lucide-react";
import App from "./App";
import SuperAdminPanel from "./SuperAdminPanel";

type AuthUser={id:string;name:string;email:string;role?:string};
export default function AuthGate(){
 const {data:session,isPending,refetch}=authClient.useSession();
 const [email,setEmail]=useState("");const [password,setPassword]=useState("");const [error,setError]=useState("");const [busy,setBusy]=useState(false);
 const user=session?.user as AuthUser|undefined;
 async function signIn(e:FormEvent){e.preventDefault();setBusy(true);setError("");try{const result=await authClient.signIn.email({email:email.trim(),password});if(result.error)throw new Error("ایمیل یا رمز عبور درست نیست. دوباره بررسی کن.");await refetch()}catch(cause){setError("ورود انجام نشد. اتصال اینترنت و اطلاعات حساب را بررسی کن.")}finally{setBusy(false)}}
 async function signOut(){await authClient.signOut();await refetch()}
 if(isPending)return <div className="auth-screen" dir="rtl"><div className="auth-card"><Bot/><p>در حال بررسی نشست امن…</p></div></div>;
 if(!user)return <div className="auth-screen" dir="rtl"><form className="auth-card" onSubmit={signIn}><div className="auth-brand"><span><Bot size={25}/></span><div><b>تلگرام‌یار</b><small>ورود به فضای کاری</small></div></div><h1>خوش برگشتی</h1><p className="auth-subtitle">برای ورود، اطلاعات حساب خودت رو وارد کن.</p><label htmlFor="login-email">ایمیل</label><input id="login-email" type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required/><label htmlFor="login-password">رمز عبور</label><input id="login-password" type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/>{error&&<div className="auth-error" role="alert">{error}</div>}<button className="auth-submit" disabled={busy}><LogIn size={17}/>{busy?"در حال ورود…":"ورود امن"}</button><div className="auth-secure"><ShieldCheck size={16}/> ثبت‌نام عمومی غیرفعال است.</div></form></div>;
 if(user.role==="super_admin")return <SuperAdminPanel user={user} onSignOut={signOut}/>;
 return <App user={user} onSignOut={signOut}/>;
}
