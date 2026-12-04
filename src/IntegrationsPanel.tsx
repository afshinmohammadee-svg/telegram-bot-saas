import {useEffect,useState} from "react";
import {Instagram,Send,PlugZap,RefreshCw,CheckCircle2,ExternalLink,ShieldCheck,MessageCircle,MessagesSquare} from "lucide-react";
export function IntegrationsPanel(){
 const [items,setItems]=useState<any[]>([]),[telegram,setTelegram]=useState(""),[bale,setBale]=useState(""),[rubika,setRubika]=useState(""),[busy,setBusy]=useState(false),[oauthBusy,setOauthBusy]=useState(false),[notice,setNotice]=useState(""),[oauthState,setOauthState]=useState(""),[oauthOptions,setOauthOptions]=useState<any[]>([]),[selectedPage,setSelectedPage]=useState("");
 async function refresh(){try{const r=await fetch("/api/integrations",{credentials:"same-origin"});const d=await r.json();if(r.ok)setItems(d.integrations||[])}catch{}}
 useEffect(()=>{void refresh()},[]);
 useEffect(()=>{
  const params=new URLSearchParams(window.location.search),status=params.get("instagram_oauth"),state=params.get("state")||"";
  if(status==="select"&&state){
   setOauthState(state);setOauthBusy(true);
   fetch("/api/integrations/instagram/oauth/options?state="+encodeURIComponent(state),{credentials:"same-origin"})
    .then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||"دریافت حساب‌های اینستاگرام انجام نشد.");setOauthOptions(d.options||[]);setSelectedPage(d.options?.[0]?.pageId||"");})
    .catch(e=>setNotice(e instanceof Error?e.message:"دریافت حساب‌های اینستاگرام انجام نشد."))
    .finally(()=>setOauthBusy(false));
  }else if(status==="error"){
   const reason=params.get("reason");
   setNotice(reason==="no_account"?"در حساب Meta هیچ Instagram حرفه‌ای متصل به صفحه Facebook پیدا نشد. ابتدا حساب Business یا Creator را به یک صفحه متصل کن.":reason==="cancelled"?"فرایند اتصال اینستاگرام لغو شد.":reason==="expired"?"زمان درخواست اتصال تمام شد؛ دوباره تلاش کن.":"اتصال به Meta کامل نشد. تنظیمات اپلیکیشن یا مجوزهای آن را بررسی کن.");
   window.history.replaceState({},"",window.location.pathname);
  }
 },[]);
 async function connectTelegram(){setBusy(true);setNotice("");try{const r=await fetch("/api/integrations",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify({channel:"telegram",token:telegram})});const d=await r.json();if(!r.ok)throw new Error(d.error||"اتصال انجام نشد.");setNotice(d.message||"ربات تلگرام متصل شد.");setTelegram("");await refresh()}catch(e){setNotice(e instanceof Error?e.message:"اتصال انجام نشد.")}finally{setBusy(false)}}
 async function connectPlatform(channel:"bale"|"rubika",token:string){setBusy(true);setNotice("");try{const r=await fetch("/api/integrations",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify({channel,token})});const d=await r.json();if(!r.ok)throw new Error(d.error||"اتصال انجام نشد.");setNotice(d.message||"ربات متصل شد.");if(channel==="bale")setBale("");else setRubika("");await refresh()}catch(e){setNotice(e instanceof Error?e.message:"اتصال انجام نشد.")}finally{setBusy(false)}}
 async function connectInstagram(){setOauthBusy(true);setNotice("");try{const r=await fetch("/api/integrations/instagram/oauth/start",{credentials:"same-origin"});const d=await r.json();if(!r.ok)throw new Error(d.error||"شروع اتصال اینستاگرام انجام نشد.");if(typeof d.url!=="string")throw new Error("نشانی ورود Meta دریافت نشد.");window.location.assign(d.url)}catch(e){setNotice(e instanceof Error?e.message:"شروع اتصال اینستاگرام انجام نشد.");setOauthBusy(false)}}
 async function completeInstagram(){setBusy(true);setNotice("");try{const r=await fetch("/api/integrations/instagram/oauth/complete",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify({state:oauthState,pageId:selectedPage})});const d=await r.json();if(!r.ok)throw new Error(d.error||"ثبت اتصال اینستاگرام انجام نشد.");setNotice(d.message||"اینستاگرام متصل شد.");setOauthOptions([]);setOauthState("");window.history.replaceState({},"",window.location.pathname);await refresh()}catch(e){setNotice(e instanceof Error?e.message:"ثبت اتصال انجام نشد.")}finally{setBusy(false)}}
 return <div className="portal-integration-page"><section className="portal-integration-intro"><span><PlugZap size={24}/></span><div><h2>اتصال کانال‌های ارتباطی</h2><p>کانال کسب‌وکارت را با چند مرحله کوتاه متصل کن.</p></div></section>{notice&&<div className="portal-notice">{notice}</div>}
 <section className="portal-panel integration-guide"><header className="portal-panel-head"><div><h3>راهنمای اتصال تلگرام</h3><p>ساخت ربات رایگان است و فقط چند دقیقه زمان می‌برد.</p></div><span className="integration-telegram"><Send size={22}/></span></header><ol className="integration-steps">
 <li><b>وارد BotFather شو</b><p>در تلگرام حساب رسمی <a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer">@BotFather</a> را باز کن و دکمه Start را بزن.</p></li>
 <li><b>ربات جدید بساز</b><p>دستور <code>/newbot</code> را ارسال کن. ابتدا یک نام نمایشی و سپس نام کاربری یکتا وارد کن. نام کاربری باید به <code>bot</code> ختم شود؛ مثل <code>my_company_bot</code>.</p></li>
 <li><b>توکن را دریافت کن</b><p>BotFather یک پیام حاوی API Token می‌فرستد. کل توکن را کپی کن و مانند رمز عبور محرمانه نگه دار.</p></li>
 <li><b>توکن را در پنل ثبت کن</b><p>توکن را در کادر پایین وارد کن و دکمه اتصال را بزن. سامانه توکن را بررسی و وب‌هوک را خودکار تنظیم می‌کند.</p></li>
 </ol><a className="integration-help-link" href="https://core.telegram.org/bots/features" target="_blank" rel="noopener noreferrer">راهنمای رسمی ساخت ربات تلگرام <ExternalLink size={14}/></a></section>
 <section className="portal-panel integration-guide"><header className="portal-panel-head"><div><h3>اینستاگرام — در انتظار راه‌اندازی</h3><p>اتصال مرکزی Meta فعلاً به‌دلیل محدودیت دسترسی غیرفعال است.</p></div><span className="integration-instagram"><Instagram size={22}/></span></header>
 <div className="integration-notice"><ShieldCheck size={18}/><p>فعلاً نیازی به انجام تنظیمات از طرف تو نیست. زیرساخت اتصال حفظ شده و پس از فراهم شدن دسترسی Meta، این گزینه دوباره فعال می‌شود.</p></div>
 <ol className="integration-steps"><li><b>حساب حرفه‌ای داشته باش</b><p>اگر حساب شخصی است، آن را در تنظیمات Instagram به Business یا Creator تبدیل کن.</p></li><li><b>به صفحه Facebook متصل باش</b><p>حساب اینستاگرام حرفه‌ای را به Facebook Page کسب‌وکارت متصل کن و مطمئن شو دسترسی مدیریت آن صفحه را داری.</p></li><li><b>روی دکمه اتصال بزن</b><p>در پنجره رسمی Meta وارد شو، صفحه و حساب اینستاگرام موردنظر را انتخاب کن و مجوزهای لازم برای دریافت و پاسخ به پیام‌ها را تأیید کن.</p></li></ol>
 <button className="integration-connect-instagram" type="button" onClick={connectInstagram} disabled><Instagram size={18}/> اتصال موقتاً غیرفعال است</button>
 <small className="integration-muted">وقتی دسترسی فراهم شود، اتصال از همین بخش و با ورود امن انجام خواهد شد.</small>
 <a className="integration-help-link" href="https://developers.facebook.com/docs/messenger-platform/instagram/" target="_blank" rel="noopener noreferrer">مستندات رسمی پیام‌رسانی اینستاگرام <ExternalLink size={14}/></a>
 </section>
 {oauthBusy&&<section className="portal-panel"><p>در حال دریافت حساب‌های متصل از Meta…</p></section>}
 {oauthOptions.length>0&&<section className="portal-panel integration-oauth-picker"><header className="portal-panel-head"><div><h3>انتخاب حساب اینستاگرام</h3><p>حسابی را که می‌خواهی به این دستیار متصل شود انتخاب کن.</p></div><span className="integration-instagram"><Instagram size={22}/></span></header><label>حساب موردنظر<select value={selectedPage} onChange={e=>setSelectedPage(e.target.value)}>{oauthOptions.map((option:any)=><option key={option.pageId} value={option.pageId}>{option.username?"@"+option.username+" — ":""}{option.pageName}</option>)}</select></label><button disabled={busy||!selectedPage} onClick={completeInstagram}>{busy?"در حال ثبت اتصال…":"تأیید و تکمیل اتصال"}</button></section>}
 <div className="portal-integration-grid"><section className="portal-panel portal-integration-card"><div className="portal-integration-head"><span className="integration-telegram"><Send size={23}/></span><div><h3>ربات تلگرام</h3><p>اتصال مستقیم از طریق BotFather</p></div></div><label>توکن ربات<input type="password" dir="ltr" autoComplete="off" value={telegram} onChange={e=>setTelegram(e.target.value)} placeholder="123456:ABC..."/></label><small>توکن بررسی و با رمزنگاری قوی در پایگاه داده ذخیره می‌شود.</small><button disabled={busy||!telegram.trim()} onClick={connectTelegram}>{busy?"در حال اتصال…":"بررسی و اتصال تلگرام"}</button></section>
 <section className="portal-panel portal-integration-card"><div className="portal-integration-head"><span className="integration-telegram"><MessageCircle size={23}/></span><div><h3>ربات بله</h3><p>اتصال از طریق توکن بازوی بله</p></div></div><label>توکن ربات بله<input type="password" dir="ltr" autoComplete="off" value={bale} onChange={e=>setBale(e.target.value)} placeholder="توکن دریافتی از BotFather"/></label><small>توکن به‌صورت رمزنگاری‌شده ذخیره و وب‌هوک خودکار تنظیم می‌شود.</small><button disabled={busy||!bale.trim()} onClick={()=>connectPlatform("bale",bale)}>بررسی و اتصال بله</button></section>
 <section className="portal-panel portal-integration-card"><div className="portal-integration-head"><span className="integration-instagram"><MessagesSquare size={23}/></span><div><h3>ربات روبیکا</h3><p>اتصال از طریق توکن BotFather روبیکا</p></div></div><label>توکن ربات روبیکا<input type="password" dir="ltr" autoComplete="off" value={rubika} onChange={e=>setRubika(e.target.value)} placeholder="توکن دریافتی از BotFather"/></label><small>توکن به‌صورت رمزنگاری‌شده ذخیره و وب‌هوک خودکار تنظیم می‌شود.</small><button disabled={busy||!rubika.trim()} onClick={()=>connectPlatform("rubika",rubika)}>بررسی و اتصال روبیکا</button></section>
 <section className="portal-panel portal-integration-card"><div className="portal-integration-head"><span className="integration-instagram"><Instagram size={23}/></span><div><h3>اینستاگرام حرفه‌ای</h3><p>فعلاً در انتظار فعال‌سازی مرکزی</p></div></div><p>پس از رفع محدودیت Meta، اتصال از همین بخش فعال می‌شود.</p><button disabled>فعلاً غیرفعال</button></section></div>
 <section className="portal-panel portal-connected-list"><header className="portal-panel-head"><div><h3>اتصال‌های ثبت‌شده</h3><p>وضعیت فعلی کانال‌ها</p></div><button onClick={refresh}><RefreshCw size={15}/> تازه‌سازی</button></header>{items.length?items.map(x=><article className="portal-data-row" key={x.id}><span className={"portal-data-avatar "+(x.channel==="telegram"||x.channel==="bale"?"tone-blue":"tone-orange")}>{x.channel==="telegram"?<Send size={18}/>:x.channel==="bale"?<MessageCircle size={18}/>:x.channel==="rubika"?<MessagesSquare size={18}/>:<Instagram size={18}/>}</span><div><b>{x.display_name||x.channel}</b><small>{x.channel==="telegram"?"تلگرام":x.channel==="bale"?"بله":x.channel==="rubika"?"روبیکا":"اینستاگرام"} · {x.last_error||"ثبت‌شده در سامانه"}</small></div><em className={x.status==="active"?"status-open":"status-muted"}>{x.status==="active"?"متصل":x.status==="pending"?"نیازمند تنظیم وب‌هوک":x.status==="error"?"دارای خطا":"متوقف"}</em></article>):<div className="portal-empty-inline"><PlugZap size={28}/><b>هنوز کانالی متصل نشده</b><small>برای شروع، ربات تلگرام یا حساب حرفه‌ای اینستاگرام را متصل کن.</small></div>}</section></div>;
}
function renderAnswerInline(value:string){
 const parts=value.split(/(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*\*[^*]+\*\*)/g);
 return parts.map((part,i)=>{
  const link=part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
  if(link)return <a key={i} href={link[2]} target="_blank" rel="noopener noreferrer">{link[1]}</a>;
  const bold=part.match(/^\*\*([^*]+)\*\*$/);
  if(bold)return <strong key={i}>{bold[1]}</strong>;
  return part;
 });
}
function renderAnswer(value:string){
 const lines=value.split(String.fromCharCode(10)),out:any[]=[];
 for(let i=0;i<lines.length;){
  const line=lines[i].trim();
  if(!line){i++;continue;}
  if(line.startsWith("|")&&i+1<lines.length&&/^\s*\|?\s*:?-{3,}/.test(lines[i+1])){
   const rows:string[][]=[];
   while(i<lines.length&&lines[i].trim().startsWith("|")){
    const cells=lines[i].trim().replace(/^\||\|$/g,"").split("|").map(x=>x.trim());
    if(!cells.every(x=>/^:?-{3,}:?$/.test(x)))rows.push(cells);
    i++;
   }
   const head=rows.shift()||[];
   out.push(<div key={"table"+i} style={{overflowX:"auto",margin:"12px 0"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:13,textAlign:"right"}}><thead><tr>{head.map((x,j)=><th key={j} style={{padding:9,border:"1px solid var(--border,#ddd)",background:"var(--surface-secondary,#f5f5f5)"}}>{renderAnswerInline(x)}</th>)}</tr></thead><tbody>{rows.map((row,j)=><tr key={j}>{row.map((x,k)=><td key={k} style={{padding:9,border:"1px solid var(--border,#ddd)",verticalAlign:"top"}}>{renderAnswerInline(x)}</td>)}</tr>)}</tbody></table></div>);
   continue;
  }
  if(/^#{1,4}\s/.test(line)){out.push(<h4 key={i} style={{margin:"12px 0 6px"}}>{renderAnswerInline(line.replace(/^#{1,4}\s/,""))}</h4>);i++;continue;}
  if(/^[-*]\s/.test(line)){
   const items=[];while(i<lines.length&&/^\s*[-*]\s/.test(lines[i])){items.push(lines[i].replace(/^\s*[-*]\s/,""));i++;}
   out.push(<ul key={"list"+i} style={{paddingRight:22,margin:"6px 0"}}>{items.map((x,j)=><li key={j} style={{margin:"4px 0"}}>{renderAnswerInline(x)}</li>)}</ul>);continue;
  }
  out.push(<p key={i} style={{whiteSpace:"pre-wrap",lineHeight:1.9,margin:"6px 0"}}>{renderAnswerInline(line)}</p>);i++;
 }
 return out;
}
export function AISettingsPanel(){
 const [settings,setSettings]=useState<any>({enabled:false,model:"@cf/meta/llama-3.3-70b-instruct-fp8-fast",system_prompt:""}),[prompt,setPrompt]=useState("سلام، چه خدماتی ارائه می‌دهید؟"),[answer,setAnswer]=useState(""),[sources,setSources]=useState<any[]>([]),[busy,setBusy]=useState(false),[saving,setSaving]=useState(false),[notice,setNotice]=useState("");
 useEffect(()=>{let active=true;fetch("/api/ai/settings",{credentials:"same-origin"}).then(r=>r.ok?r.json():null).then(d=>{if(active&&d?.settings)setSettings(d.settings)}).catch(()=>{});return()=>{active=false}},[]);
 async function save(){setSaving(true);setNotice("");try{const r=await fetch("/api/ai/settings",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify({enabled:settings.enabled,model:settings.model,systemPrompt:settings.system_prompt})});const d=await r.json();if(!r.ok)throw new Error(d.error||"ذخیره تنظیمات انجام نشد.");setNotice(d.message||"تنظیمات ذخیره شد.")}catch(e){setNotice(e instanceof Error?e.message:"ذخیره تنظیمات انجام نشد.")}finally{setSaving(false)}}
 async function test(){setBusy(true);setAnswer("");setSources([]);setNotice("");try{const r=await fetch("/api/ai/test",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify({prompt})});const d=await r.json();if(!r.ok)throw new Error(d.error||"آزمایش مدل انجام نشد.");setAnswer(d.answer||"پاسخی دریافت نشد.");setSources(Array.isArray(d.sources)?d.sources:[])}catch(e){setNotice(e instanceof Error?e.message:"آزمایش هوش مصنوعی انجام نشد.")}finally{setBusy(false)}}
 return <div className="portal-ai-page"><section className="portal-integration-intro"><span><CheckCircle2 size={24}/></span><div><h2>هوش مصنوعی پاسخ‌گو</h2><p>مدل Workers AI کلادفلر؛ بدون نیاز به کلید API جداگانه برای شروع.</p></div></section>{notice&&<div className="portal-notice">{notice}</div>}<div className="portal-ai-grid"><section className="portal-panel portal-ai-settings"><header className="portal-panel-head"><div><h3>تنظیم رفتار دستیار</h3><p>مدل و لحن پاسخ‌گویی را مشخص کن.</p></div></header><label className="portal-ai-toggle"><input type="checkbox" checked={!!settings.enabled} onChange={e=>setSettings((x:any)=>({...x,enabled:e.target.checked}))}/><span><b>فعال‌سازی پاسخ خودکار</b><small>بعد از اتصال تلگرام، پیام‌ها با هوش مصنوعی پاسخ داده می‌شوند.</small></span></label><label>مدل هوش مصنوعی<select value={settings.model} onChange={e=>setSettings((x:any)=>({...x,model:e.target.value}))}><option value="@cf/meta/llama-3.3-70b-instruct-fp8-fast">Llama 3.3 · دقیق‌تر</option><option value="@cf/meta/llama-3.1-8b-instruct">Llama 3.1 · سریع‌تر</option></select></label><label>دستورالعمل دستیار<textarea rows={6} value={settings.system_prompt||""} onChange={e=>setSettings((x:any)=>({...x,system_prompt:e.target.value}))} placeholder="اطلاعات کسب‌وکار و محصولات بیمه‌ای، لحن پاسخ و محدودیت‌های پاسخ‌گویی را بنویس…"/></label><button className="portal-ai-save" disabled={saving} onClick={save}>{saving?"در حال ذخیره…":"ذخیره تنظیمات"}</button></section><section className="portal-panel portal-ai-playground"><header className="portal-panel-head"><div><h3>آزمایش زنده مدل</h3><p>قبل از فعال‌سازی، کیفیت پاسخ را امتحان کن.</p></div></header><label>پیام آزمایشی<textarea rows={4} value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder="سوال مشتری را بنویس…"/></label><button disabled={busy||!prompt.trim()} onClick={test}>{busy?"در حال دریافت پاسخ…":"ارسال برای آزمایش"}</button>{answer&&<div className="portal-ai-answer"><b>پاسخ مدل</b><div className="portal-ai-answer-content">{renderAnswer(answer)}</div>{sources.length>0&&<div className="portal-ai-answer-sources"><b>منابع بازیابی‌شده</b><ul>{sources.map((s:any,i:number)=><li key={s.url||i}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title||s.url}</a></li>)}</ul></div>}</div>}<small>مصرف مدل بر اساس حساب Cloudflare محاسبه می‌شود.</small></section></div></div>;
}
