import {useEffect,useState} from "react";
import {Instagram,Send,PlugZap,RefreshCw,CheckCircle2} from "lucide-react";
export function IntegrationsPanel(){
 const [items,setItems]=useState<any[]>([]),[telegram,setTelegram]=useState(""),[igToken,setIgToken]=useState(""),[igId,setIgId]=useState(""),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 async function refresh(){try{const r=await fetch("/api/integrations",{credentials:"same-origin"});const d=await r.json();if(r.ok)setItems(d.integrations||[])}catch{}}
 useEffect(()=>{void refresh()},[]);
 async function connect(channel:"telegram"|"instagram"){setBusy(true);setNotice("");try{const body=channel==="telegram"?{channel,token:telegram}:{channel,accessToken:igToken,accountId:igId};const r=await fetch("/api/integrations",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw new Error(d.error||"اتصال انجام نشد.");setNotice(d.message||"اطلاعات اتصال ثبت شد.");setTelegram("");setIgToken("");setIgId("");await refresh()}catch(e){setNotice(e instanceof Error?e.message:"اتصال انجام نشد.")}finally{setBusy(false)}}
 return <div className="portal-integration-page"><section className="portal-integration-intro"><span><PlugZap size={24}/></span><div><h2>اتصال کانال‌های ارتباطی</h2><p>حساب‌های واقعی را متصل کن تا پیام‌ها وارد پنل شوند.</p></div></section>{notice&&<div className="portal-notice">{notice}</div>}<div className="portal-integration-grid"><section className="portal-panel portal-integration-card"><div className="portal-integration-head"><span className="integration-telegram"><Send size={23}/></span><div><h3>ربات تلگرام</h3><p>اتصال مستقیم از طریق BotFather و وب‌هوک</p></div></div><label>توکن ربات<input type="password" dir="ltr" autoComplete="off" value={telegram} onChange={e=>setTelegram(e.target.value)} placeholder="123456:ABC..."/></label><small>توکن بررسی و با رمزنگاری قوی در پایگاه داده ذخیره می‌شود.</small><button disabled={busy||!telegram.trim()} onClick={()=>connect("telegram")}>{busy?"در حال اتصال…":"بررسی و اتصال تلگرام"}</button></section><section className="portal-panel portal-integration-card"><div className="portal-integration-head"><span className="integration-instagram"><Instagram size={23}/></span><div><h3>اینستاگرام حرفه‌ای</h3><p>بررسی حساب Business یا Creator با Meta Graph API</p></div></div><label>شناسه حساب اینستاگرام<input dir="ltr" value={igId} onChange={e=>setIgId(e.target.value)} placeholder="Instagram User ID"/></label><label>توکن دسترسی Meta<input type="password" dir="ltr" autoComplete="off" value={igToken} onChange={e=>setIgToken(e.target.value)} placeholder="Access Token"/></label><small>برای دریافت پیام‌ها، Callback URL را در Meta Developer روی /api/webhooks/instagram تنظیم کن و دو Secret با نام‌های META_APP_SECRET و META_WEBHOOK_VERIFY_TOKEN در Worker قرار بده.</small><button disabled={busy||!igToken.trim()||!igId.trim()} onClick={()=>connect("instagram")}>{busy?"در حال بررسی…":"بررسی حساب اینستاگرام"}</button></section></div><section className="portal-panel portal-connected-list"><header className="portal-panel-head"><div><h3>اتصال‌های ثبت‌شده</h3><p>وضعیت فعلی کانال‌ها</p></div><button onClick={refresh}><RefreshCw size={15}/> تازه‌سازی</button></header>{items.length?items.map(x=><article className="portal-data-row" key={x.id}><span className={"portal-data-avatar "+(x.channel==="telegram"?"tone-blue":"tone-orange")}>{x.channel==="telegram"?<Send size={18}/>:<Instagram size={18}/>}</span><div><b>{x.display_name||x.channel}</b><small>{x.channel==="telegram"?"تلگرام":"اینستاگرام"} · {x.last_error||"ثبت‌شده در سامانه"}</small></div><em className={x.status==="active"?"status-open":"status-muted"}>{x.status==="active"?"متصل":x.status==="pending"?"نیازمند تنظیم وب‌هوک":x.status==="error"?"دارای خطا":"متوقف"}</em></article>):<div className="portal-empty-inline"><PlugZap size={28}/><b>هنوز کانالی متصل نشده</b><small>برای شروع، ربات تلگرام را از طریق BotFather بساز و توکنش را وارد کن.</small></div>}</section></div>;
}
function renderAnswerInline(value:string){
 const parts=value.split(/(\\[[^\\]]+\\]\\(https?:\\/\\/[^\\s)]+\\)|\\*\\*[^*]+\\*\\*)/g);
 return parts.map((part,i)=>{
  const link=part.match(/^\\[([^\\]]+)\\]\\((https?:\\/\\/[^\\s)]+)\\)$/);
  if(link)return <a key={i} href={link[2]} target="_blank" rel="noopener noreferrer">{link[1]}</a>;
  const bold=part.match(/^\\*\\*([^*]+)\\*\\*$/);
  if(bold)return <strong key={i}>{bold[1]}</strong>;
  return part;
 });
}
function renderAnswer(value:string){
 const lines=value.split(/\\r?\\n/),out:any[]=[];
 for(let i=0;i<lines.length;){
  const line=lines[i].trim();
  if(!line){i++;continue;}
  if(line.startsWith("|")&&i+1<lines.length&&/^\\s*\\|?\\s*:?-{3,}/.test(lines[i+1])){
   const rows:string[][]=[];
   while(i<lines.length&&lines[i].trim().startsWith("|")){
    const cells=lines[i].trim().replace(/^\\||\\|$/g,"").split("|").map(x=>x.trim());
    if(!cells.every(x=>/^:?-{3,}:?$/.test(x)))rows.push(cells);
    i++;
   }
   const head=rows.shift()||[];
   out.push(<div key={"table"+i} style={{overflowX:"auto",margin:"12px 0"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:13,textAlign:"right"}}><thead><tr>{head.map((x,j)=><th key={j} style={{padding:9,border:"1px solid var(--border,#ddd)",background:"var(--surface-secondary,#f5f5f5)"}}>{renderAnswerInline(x)}</th>)}</tr></thead><tbody>{rows.map((row,j)=><tr key={j}>{row.map((x,k)=><td key={k} style={{padding:9,border:"1px solid var(--border,#ddd)",verticalAlign:"top"}}>{renderAnswerInline(x)}</td>)}</tr>)}</tbody></table></div>);
   continue;
  }
  if(/^#{1,4}\\s/.test(line)){out.push(<h4 key={i} style={{margin:"12px 0 6px"}}>{renderAnswerInline(line.replace(/^#{1,4}\\s/,""))}</h4>);i++;continue;}
  if(/^[-*]\\s/.test(line)){
   const items=[];while(i<lines.length&&/^\\s*[-*]\\s/.test(lines[i])){items.push(lines[i].replace(/^\\s*[-*]\\s/,""));i++;}
   out.push(<ul key={"list"+i} style={{paddingRight:22,margin:"6px 0"}}>{items.map((x,j)=><li key={j} style={{margin:"4px 0"}}>{renderAnswerInline(x)}</li>)}</ul>);continue;
  }
  out.push(<p key={i} style={{whiteSpace:"pre-wrap",lineHeight:1.9,margin:"6px 0"}}>{renderAnswerInline(line)}</p>);i++;
 }
 return out;
}
export function AISettingsPanel(){
 const [settings,setSettings]=useState<any>({enabled:false,model:"@cf/meta/llama-3.3-70b-instruct-fp8-fast",system_prompt:""}),[prompt,setPrompt]=useState("سلام، چه خدماتی ارائه می‌دهید؟"),[answer,setAnswer]=useState(""),[busy,setBusy]=useState(false),[saving,setSaving]=useState(false),[notice,setNotice]=useState("");
 useEffect(()=>{let active=true;fetch("/api/ai/settings",{credentials:"same-origin"}).then(r=>r.ok?r.json():null).then(d=>{if(active&&d?.settings)setSettings(d.settings)}).catch(()=>{});return()=>{active=false}},[]);
 async function save(){setSaving(true);setNotice("");try{const r=await fetch("/api/ai/settings",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify({enabled:settings.enabled,model:settings.model,systemPrompt:settings.system_prompt})});const d=await r.json();if(!r.ok)throw new Error(d.error||"ذخیره تنظیمات انجام نشد.");setNotice(d.message||"تنظیمات ذخیره شد.")}catch(e){setNotice(e instanceof Error?e.message:"ذخیره تنظیمات انجام نشد.")}finally{setSaving(false)}}
 async function test(){setBusy(true);setAnswer("");setNotice("");try{const r=await fetch("/api/ai/test",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",body:JSON.stringify({prompt})});const d=await r.json();if(!r.ok)throw new Error(d.error||"آزمایش مدل انجام نشد.");setAnswer(d.answer||"پاسخی دریافت نشد.")}catch(e){setNotice(e instanceof Error?e.message:"آزمایش هوش مصنوعی انجام نشد.")}finally{setBusy(false)}}
 return <div className="portal-ai-page"><section className="portal-integration-intro"><span><CheckCircle2 size={24}/></span><div><h2>هوش مصنوعی پاسخ‌گو</h2><p>مدل Workers AI کلادفلر؛ بدون نیاز به کلید API جداگانه برای شروع.</p></div></section>{notice&&<div className="portal-notice">{notice}</div>}<div className="portal-ai-grid"><section className="portal-panel portal-ai-settings"><header className="portal-panel-head"><div><h3>تنظیم رفتار دستیار</h3><p>مدل و لحن پاسخ‌گویی را مشخص کن.</p></div></header><label className="portal-ai-toggle"><input type="checkbox" checked={!!settings.enabled} onChange={e=>setSettings((x:any)=>({...x,enabled:e.target.checked}))}/><span><b>فعال‌سازی پاسخ خودکار</b><small>بعد از اتصال تلگرام، پیام‌ها با هوش مصنوعی پاسخ داده می‌شوند.</small></span></label><label>مدل هوش مصنوعی<select value={settings.model} onChange={e=>setSettings((x:any)=>({...x,model:e.target.value}))}><option value="@cf/meta/llama-3.3-70b-instruct-fp8-fast">Llama 3.3 · دقیق‌تر</option><option value="@cf/meta/llama-3.1-8b-instruct">Llama 3.1 · سریع‌تر</option></select></label><label>دستورالعمل دستیار<textarea rows={6} value={settings.system_prompt||""} onChange={e=>setSettings((x:any)=>({...x,system_prompt:e.target.value}))} placeholder="اطلاعات کسب‌وکار و محصولات بیمه‌ای، لحن پاسخ و محدودیت‌های پاسخ‌گویی را بنویس…"/></label><button className="portal-ai-save" disabled={saving} onClick={save}>{saving?"در حال ذخیره…":"ذخیره تنظیمات"}</button></section><section className="portal-panel portal-ai-playground"><header className="portal-panel-head"><div><h3>آزمایش زنده مدل</h3><p>قبل از فعال‌سازی، کیفیت پاسخ را امتحان کن.</p></div></header><label>پیام آزمایشی<textarea rows={4} value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder="سوال مشتری را بنویس…"/></label><button disabled={busy||!prompt.trim()} onClick={test}>{busy?"در حال دریافت پاسخ…":"ارسال برای آزمایش"}</button>{answer&&<div className="portal-ai-answer"><b>پاسخ مدل</b><div className="portal-ai-answer-content">{renderAnswer(answer)}</div></div>}<small>مصرف مدل بر اساس حساب Cloudflare محاسبه می‌شود.</small></section></div></div>;
}
