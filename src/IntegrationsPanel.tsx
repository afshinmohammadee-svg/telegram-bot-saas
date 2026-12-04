import {useEffect,useState} from "react";
import {Instagram,Send,PlugZap,RefreshCw,CheckCircle2,Copy,ExternalLink,ShieldCheck,Info} from "lucide-react";
export function IntegrationsPanel(){
 const [items,setItems]=useState<any[]>([]),[telegram,setTelegram]=useState(""),[igToken,setIgToken]=useState(""),[igId,setIgId]=useState(""),[busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[copied,setCopied]=useState(false);
 const webhookUrl=typeof window!=="undefined"?window.location.origin+"/api/webhooks/instagram":"/api/webhooks/instagram";
 async function copyWebhook(){try{await navigator.clipboard.writeText(webhookUrl);setCopied(true);window.setTimeout(()=>setCopied(false),2200)}catch{setNotice("کپی خودکار ممکن نیست؛ نشانی وب‌هوک را دستی انتخاب و کپی کن.")}}
 async function refresh(){try{const r=await fetch("/api/integrations",{credentials:"same-origin"});const d=await r.json();if(r.ok)setItems(d.integrations||[])}catch{}}
 useEffect(()=>{void refresh()},[]);
 async function connect(channel:"telegram"|"instagram"){setBusy(true);setNotice("");try{const body=channel==="telegram"?{channel,token:telegram}:{channel,accessToken:igToken,accountId:igId};const r=await fetch("/api/integrations",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw new Error(d.error||"اتصال انجام نشد.");setNotice(d.message||"اطلاعات اتصال ثبت شد.");setTelegram("");setIgToken("");setIgId("");await refresh()}catch(e){setNotice(e instanceof Error?e.message:"اتصال انجام نشد.")}finally{setBusy(false)}}
 return <div className="portal-integration-page"><section className="portal-integration-intro"><span><PlugZap size={24}/></span><div><h2>اتصال کانال‌های ارتباطی</h2><p>راهنمای گام‌به‌گام ساخت ربات و دریافت اطلاعات اتصال</p></div></section>{notice&&<div className="portal-notice">{notice}</div>}
 <section className="portal-panel integration-guide">
  <header className="portal-panel-head"><div><h3>راهنمای اتصال تلگرام</h3><p>ساخت ربات رایگان است و فقط چند دقیقه زمان می‌برد.</p></div><span className="integration-telegram"><Send size={22}/></span></header>
  <ol className="integration-steps">
   <li><b>وارد BotFather شو</b><p>در تلگرام حساب رسمی <a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer">@BotFather</a> را باز کن و دکمه Start را بزن.</p></li>
   <li><b>ربات جدید بساز</b><p>دستور <code>/newbot</code> را ارسال کن. ابتدا یک نام نمایشی و سپس یک نام کاربری یکتا وارد کن. نام کاربری باید به <code>bot</code> ختم شود؛ مثل <code>my_company_bot</code>.</p></li>
   <li><b>توکن را دریافت کن</b><p>BotFather یک پیام حاوی API Token می‌فرستد. کل متن توکن را کپی کن. توکن مانند رمز عبور ربات است و آن را برای هیچ‌کس ارسال نکن.</p></li>
   <li><b>در همین صفحه ثبت کن</b><p>توکن را در کادر «توکن ربات» وارد کن و «بررسی و اتصال تلگرام» را بزن. سامانه توکن را اعتبارسنجی می‌کند، وب‌هوک را خودکار تنظیم می‌کند و اطلاعات را رمزنگاری‌شده نگه می‌دارد.</p></li>
  </ol>
  <a className="integration-help-link" href="https://core.telegram.org/bots/features" target="_blank" rel="noopener noreferrer">راهنمای رسمی ساخت ربات تلگرام <ExternalLink size={14}/></a>
 </section>
 <section className="portal-panel integration-guide">
  <header className="portal-panel-head"><div><h3>راهنمای اتصال اینستاگرام</h3><p>برای دریافت پیام‌ها، حساب باید حرفه‌ای و دسترسی Meta معتبر باشد.</p></div><span className="integration-instagram"><Instagram size={22}/></span></header>
  <div className="integration-notice"><Info size={18}/><p>اتصال فعلی از روش Instagram Messaging با ورود Facebook/Meta استفاده می‌کند. حساب اینستاگرام باید از نوع Business یا Creator و به یک Facebook Page متصل باشد. اپلیکیشن Meta و وب‌هوک اصلی سامانه یک‌بار توسط مدیر سامانه پیکربندی می‌شوند؛ ساخت اپلیکیشن جداگانه برای هر مشتری لازم نیست.</p></div>
  <ol className="integration-steps">
   <li><b>حساب اینستاگرام را حرفه‌ای کن</b><p>در Instagram به Settings and activity برو، Account type and tools را باز کن و به Professional account (Business یا Creator) تغییر بده. سپس در Accounts Center یا تنظیمات صفحه، آن را به Facebook Page مربوط به کسب‌وکارت متصل کن.</p></li>
   <li><b>به ابزار توسعه‌دهندگان Meta برو</b><p><a href="https://developers.facebook.com/apps/" target="_blank" rel="noopener noreferrer">Meta for Developers</a> و <a href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noopener noreferrer">Graph API Explorer</a> را باز کن. اپلیکیشن رسمی متصل به سامانه را انتخاب کن و با همان حساب Facebook که دسترسی مدیریت Page را دارد وارد شو.</p><p className="integration-muted">اگر اپلیکیشن سامانه در فهرستت نیست یا مجوزها را نمی‌بینی، دسترسی اپلیکیشن مرکزی هنوز برای حساب تو فعال نشده است؛ ساخت اپلیکیشن شخصی جایگزین این مرحله نمی‌شود.</p></li>
   <li><b>مجوزهای لازم را فعال کن</b><p>برای توکن، مجوزهای زیر لازم‌اند: <code>instagram_basic</code>، <code>instagram_manage_messages</code>، <code>pages_manage_metadata</code>، <code>pages_show_list</code> و <code>pages_read_engagement</code>. در صورت درخواست Meta، دسترسی اپلیکیشن باید برای حساب/Page تو تأیید شده باشد.</p></li>
   <li><b>شناسه حساب و توکن را پیدا کن</b><p>در Graph API Explorer یک User Access Token با مجوزهای بالا بساز و این درخواست را اجرا کن:</p><pre className="integration-code">GET /me/accounts?fields=id,name,access_token,instagram_business_account</pre><p>در خروجی، Page مربوط به کسب‌وکارت را پیدا کن. مقدار <code>instagram_business_account.id</code> شناسه حساب حرفه‌ای اینستاگرام است. مقدار <code>access_token</code> همان Page Access Token مربوط به همان Page است؛ هر دو را از یک ردیف بردار.</p></li>
   <li><b>اطلاعات را در پنل ثبت کن</b><p>شناسه حساب حرفه‌ای را در کادر «شناسه حساب اینستاگرام» و Page Access Token را در کادر «توکن دسترسی Meta» قرار بده و «بررسی حساب اینستاگرام» را بزن. سامانه اعتبار توکن را بررسی و در صورت داشتن مجوزها، اتصال پیام‌ها را ثبت می‌کند.</p></li>
  </ol>
  <div className="integration-webhook-box"><div><b>نشانی وب‌هوک این محیط</b><small>این نشانی برای پیکربندی اپلیکیشن Meta توسط مدیر سامانه است؛ لازم نیست آن را در فیلد توکن وارد کنی.</small></div><code dir="ltr">{webhookUrl}</code><button type="button" onClick={copyWebhook}><Copy size={14}/>{copied?"کپی شد":"کپی نشانی"}</button></div>
  <div className="integration-notice"><ShieldCheck size={18}/><p>توکن Meta محرمانه است و ممکن است تاریخ انقضا داشته باشد. آن را در پیام یا تصویر برای دیگران نفرست. اگر اتصال بعداً قطع شد، توکن تازه بساز و دوباره در همین صفحه ثبت کن. App Secret و Verify Token اطلاعات مدیریتی سامانه‌اند و نباید در اختیار کاربران قرار گیرند.</p></div>
  <a className="integration-help-link" href="https://developers.facebook.com/docs/messenger-platform/instagram/" target="_blank" rel="noopener noreferrer">مستندات رسمی پیام‌رسانی اینستاگرام در Meta <ExternalLink size={14}/></a>
 </section>
 <div className="portal-integration-grid"><section className="portal-panel portal-integration-card"><div className="portal-integration-head"><span className="integration-telegram"><Send size={23}/></span><div><h3>ربات تلگرام</h3><p>اتصال مستقیم از طریق BotFather و وب‌هوک</p></div></div><label>توکن ربات<input type="password" dir="ltr" autoComplete="off" value={telegram} onChange={e=>setTelegram(e.target.value)} placeholder="123456:ABC..."/></label><small>توکن بررسی و با رمزنگاری قوی در پایگاه داده ذخیره می‌شود.</small><button disabled={busy||!telegram.trim()} onClick={()=>connect("telegram")}>{busy?"در حال اتصال…":"بررسی و اتصال تلگرام"}</button></section><section className="portal-panel portal-integration-card"><div className="portal-integration-head"><span className="integration-instagram"><Instagram size={23}/></span><div><h3>اینستاگرام حرفه‌ای</h3><p>بررسی حساب Business یا Creator با Meta Graph API</p></div></div><label>شناسه حساب اینستاگرام<input dir="ltr" value={igId} onChange={e=>setIgId(e.target.value)} placeholder="Instagram User ID"/></label><label>توکن دسترسی Meta<input type="password" dir="ltr" autoComplete="off" value={igToken} onChange={e=>setIgToken(e.target.value)} placeholder="Access Token"/></label><small>برای دریافت پیام‌ها، Callback URL را در Meta Developer روی /api/webhooks/instagram تنظیم کن و دو Secret با نام‌های META_APP_SECRET و META_WEBHOOK_VERIFY_TOKEN در Worker قرار بده.</small><button disabled={busy||!igToken.trim()||!igId.trim()} onClick={()=>connect("instagram")}>{busy?"در حال بررسی…":"بررسی حساب اینستاگرام"}</button></section></div><section className="portal-panel portal-connected-list"><header className="portal-panel-head"><div><h3>اتصال‌های ثبت‌شده</h3><p>وضعیت فعلی کانال‌ها</p></div><button onClick={refresh}><RefreshCw size={15}/> تازه‌سازی</button></header>{items.length?items.map(x=><article className="portal-data-row" key={x.id}><span className={"portal-data-avatar "+(x.channel==="telegram"?"tone-blue":"tone-orange")}>{x.channel==="telegram"?<Send size={18}/>:<Instagram size={18}/>}</span><div><b>{x.display_name||x.channel}</b><small>{x.channel==="telegram"?"تلگرام":"اینستاگرام"} · {x.last_error||"ثبت‌شده در سامانه"}</small></div><em className={x.status==="active"?"status-open":"status-muted"}>{x.status==="active"?"متصل":x.status==="pending"?"نیازمند تنظیم وب‌هوک":x.status==="error"?"دارای خطا":"متوقف"}</em></article>):<div className="portal-empty-inline"><PlugZap size={28}/><b>هنوز کانالی متصل نشده</b><small>برای شروع، ربات تلگرام را از طریق BotFather بساز و توکنش را وارد کن.</small></div>}</section></div>;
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
 const lines=value.split(/\r?
/),out:any[]=[];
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
