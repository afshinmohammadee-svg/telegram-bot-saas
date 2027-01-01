import {useCallback,useEffect,useRef,useState} from "react";
import AsyncButton from "./components/AsyncButton";
import {createPortal} from "react-dom";
import {MessageCircle,RefreshCw,Search,X,Send,CheckCheck,AlertCircle,NotebookPen,Tag} from "lucide-react";
import {PanelEmpty,PanelError,PanelLoading} from "./PanelStates";

type InboxConversation={
  id:string;kind:"channel"|"legacy";channel:string;customer:string;username?:string|null;reply_account_available?:boolean;
  status:string;unread_count:number;last_message_at?:string|null;last_message?:string|null;
  assignee_id?:string|null;assignee_name?:string|null;ai_paused?:boolean;handoff_reason?:string|null;handoff_requested_at?:string|null;
  account_name?:string|null;priority?:string;tags?:string[];
  crm_lead_id?:string|null;crm_stage?:string|null;crm_next_followup_at?:string|null;
};
type InboxMessage={
  id:string;direction:string;sender_type:string;text_body?:string|null;delivery_status:string;
  error_message?:string|null;occurred_at?:string|null;created_at:string;idempotency_key?:string|null;metadata?:Record<string,any>;
};
type Assignee={id:string;name:string;role:string};
type InboxNote={id:string;text:string;authorId:string;authorName:string;createdAt:string};
type InboxDetail={conversation:InboxConversation&{external_customer_id?:string;external_conversation_id?:string;priority?:string;tags?:string[]};messages:InboxMessage[];notes?:InboxNote[]};
type Props={onOpenCustomer?:(leadId:string)=>void;initialHandoffOnly?:boolean};
const crmStageLabels:Record<string,string>={new:"جدید",contacted:"تماس گرفته‌شده",qualified:"واجد شرایط",proposal:"پیشنهاد ارائه‌شده",won:"تبدیل‌شده",lost:"ازدست‌رفته"};

function timeLabel(value?:string|null){
  if(!value)return "";
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))return "";
  return new Intl.DateTimeFormat("fa-IR",{day:"2-digit",month:"short",hour:"2-digit",minute:"2-digit"}).format(date);
}
function channelLabel(value:string){
  return value==="telegram"?"تلگرام":value==="bale"?"بله":value==="rubika"?"روبیکا":value==="instagram"?"اینستاگرام":"پیام‌رسان";
}
function statusLabel(value:string){
  return value==="pending"?"در انتظار":value==="closed"?"بسته":value==="archived"?"بایگانی":"باز";
}
function priorityLabel(value?:string){
  return value==="urgent"?"فوری":value==="high"?"زیاد":value==="low"?"کم":"عادی";
}
function roleLabel(value:string){
  return value==="owner"?"مالک":value==="admin"?"مدیر":"اپراتور";
}

export default function InboxPanel({onOpenCustomer,initialHandoffOnly=false}:Props){
  const [items,setItems]=useState<InboxConversation[]>([]);
  const [assignees,setAssignees]=useState<Assignee[]>([]);
  const [canReply,setCanReply]=useState(false);
  const [canAssign,setCanAssign]=useState(false);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [search,setSearch]=useState("");
  const [appliedSearch,setAppliedSearch]=useState("");
  const [statusFilter,setStatusFilter]=useState("");
  const [channelFilter,setChannelFilter]=useState("");
  const [handoffOnly,setHandoffOnly]=useState(initialHandoffOnly);
  const [selected,setSelected]=useState<InboxConversation|null>(null);
  const [detail,setDetail]=useState<InboxDetail|null>(null);
  const [detailLoading,setDetailLoading]=useState(false);
  const [draft,setDraft]=useState("");
  const [tagDraft,setTagDraft]=useState("");
  const [idempotencyKey,setIdempotencyKey]=useState("");
  const [sending,setSending]=useState(false);
  const [saving,setSaving]=useState(false);
  const [modalError,setModalError]=useState("");
  const [notice,setNotice]=useState("");
  const messageListRef=useRef<HTMLDivElement|null>(null);
  const detailRequestRef=useRef(0);
  const listRequestRef=useRef(0);
  const selectedConversationKeyRef=useRef("");

  const load=useCallback(async(silent=false)=>{
    const requestId=++listRequestRef.current;
    if(!silent)setLoading(true);setError("");
    try{
      const url=new URL("/api/inbox",window.location.origin);
      if(!silent)url.searchParams.set("sync","1");
      if(statusFilter)url.searchParams.set("status",statusFilter);
      if(channelFilter)url.searchParams.set("channel",channelFilter);
      if(appliedSearch)url.searchParams.set("q",appliedSearch);
      if(handoffOnly)url.searchParams.set("handoff","1");
      const response=await fetch(url.toString(),{credentials:"same-origin"});
      const data=await response.json();
      if(requestId!==listRequestRef.current)return;
      if(!response.ok)throw new Error(data.error||"دریافت گفت‌وگوها ناموفق بود.");
      setItems(Array.isArray(data.conversations)?data.conversations:[]);
      setAssignees(Array.isArray(data.assignees)?data.assignees:[]);
      setCanReply(data.canReply===true);setCanAssign(data.canAssign===true);
    }catch(e){if(requestId===listRequestRef.current)setError(e instanceof Error?e.message:"خطا در دریافت گفت‌وگوها.");}
    finally{if(requestId===listRequestRef.current)setLoading(false);}
  },[statusFilter,channelFilter,appliedSearch,handoffOnly]);

  const loadDetail=useCallback(async(item:InboxConversation,silent=false)=>{
    const requestId=++detailRequestRef.current;
    if(!silent){setDetailLoading(true);setModalError("");}
    try{
      const response=await fetch("/api/inbox/"+item.kind+"/"+item.id,{credentials:"same-origin"});
      const data=await response.json();
      if(requestId!==detailRequestRef.current)return;
      if(!response.ok)throw new Error(data.error||"دریافت تاریخچه گفتگو ناموفق بود.");
      setDetail(data);if(!silent)setTagDraft((data.conversation?.tags||[]).join(", "));setCanAssign(data.canAssign===true);
    }catch(e){if(!silent&&requestId===detailRequestRef.current)setModalError(e instanceof Error?e.message:"دریافت گفتگو ناموفق بود.");}
    finally{if(requestId===detailRequestRef.current)setDetailLoading(false);}
  },[]);

  useEffect(()=>{void load()},[load]);

  useEffect(()=>{
    const timer=window.setInterval(()=>{
      if(document.visibilityState!=="visible"||sending||saving)return;
      // Refresh only the visible surface: when a conversation is open the
      // list is behind the modal and does not need a parallel database request.
      if(selected)void loadDetail(selected,true);
      else void load(true);
    },120000);
    return()=>window.clearInterval(timer);
  },[load,loadDetail,selected,sending,saving]);

  useEffect(()=>{
    const list=messageListRef.current;
    if(!list||detailLoading)return;
    list.scrollTop=list.scrollHeight;
  },[detail?.messages,detailLoading,selected]);

  async function openConversation(item:InboxConversation){
    selectedConversationKeyRef.current=item.kind+":"+item.id;
    setSelected(item);setDetail(null);setDraft("");setTagDraft((item.tags||[]).join(", "));setIdempotencyKey("");setNotice("");setModalError("");
    await loadDetail(item);
  }

  async function updateConversation(patch:Record<string,unknown>){
    if(!selected||saving)return;
    const targetKey=selected.kind+":"+selected.id;
    setSaving(true);setModalError("");setNotice("");
    try{
      const response=await fetch("/api/inbox/"+selected.kind+"/"+selected.id,{method:"PATCH",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(patch)});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||"ذخیره تغییرات انجام نشد.");
      if(selectedConversationKeyRef.current===targetKey){setNotice("تغییرات ذخیره شد.");await loadDetail(selected);}
      await load();
    }catch(e){if(selectedConversationKeyRef.current===targetKey)setModalError(e instanceof Error?e.message:"ذخیره تغییرات انجام نشد.");}
    finally{setSaving(false);}
  }

  async function sendNote(){
    if(!selected||!detail||sending||!draft.trim()||selected.kind!=="channel"||!canReply)return;
    const targetKey=selected.kind+":"+selected.id;
    if(draft.trim().length>2000){setModalError("یادداشت داخلی حداکثر ۲۰۰۰ نویسه است.");return;}
    setSending(true);setModalError("");setNotice("");
    try{
      const response=await fetch("/api/inbox/"+selected.kind+"/"+selected.id,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"note",text:draft.trim()})});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||"ثبت یادداشت انجام نشد.");
      if(selectedConversationKeyRef.current===targetKey){setDraft("");setNotice("یادداشت داخلی ثبت شد.");await loadDetail(selected);}
    }catch(e){if(selectedConversationKeyRef.current===targetKey)setModalError(e instanceof Error?e.message:"ثبت یادداشت انجام نشد.");}
    finally{setSending(false);}
  }

  async function saveMetadata(){
    if(!detail||!selected||saving||selected.kind!=="channel")return;
    const tags=tagDraft.split(",").map(tag=>tag.trim()).filter(Boolean);
    await updateConversation({priority:detail.conversation.priority||"normal",tags});
  }

  async function retryFailedMessage(message:InboxMessage){
    if(!selected||!detail||sending||message.delivery_status!=="failed"||!message.text_body||!canReply)return;
    if(selected.kind==="legacy"&&detail.conversation.reply_account_available!==true)return;
    const targetKey=selected.kind+":"+selected.id;
    const key=message.idempotency_key||crypto.randomUUID();
    setSending(true);setModalError("");setNotice("");
    try{
      const response=await fetch("/api/inbox/"+selected.kind+"/"+selected.id,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({text:message.text_body,idempotencyKey:key})});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||"ارسال مجدد پیام ناموفق بود.");
      if(selectedConversationKeyRef.current===targetKey){setNotice(data.deliveryStatus==="sent"?"پیام ناموفق با موفقیت دوباره ارسال شد.":"درخواست ارسال مجدد ثبت شد.");await loadDetail(selected);}
      await load();
    }catch(e){if(selectedConversationKeyRef.current===targetKey)setModalError(e instanceof Error?e.message:"ارسال مجدد پیام ناموفق بود.");}
    finally{setSending(false);}
  }

  function closeConversation(){
    detailRequestRef.current++;
    selectedConversationKeyRef.current="";
    setSelected(null);setDetail(null);setDetailLoading(false);
    void load(true);
  }

  async function sendReply(){
    if(!selected||!detail||sending||!draft.trim()||!canReply)return;
    const targetKey=selected.kind+":"+selected.id;
    const key=idempotencyKey||crypto.randomUUID();
    setIdempotencyKey(key);setSending(true);setModalError("");setNotice("");
    try{
      const response=await fetch("/api/inbox/"+selected.kind+"/"+selected.id,{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({text:draft.trim(),idempotencyKey:key})});
      const data=await response.json();
      if(!response.ok)throw new Error(data.error||"ارسال پیام انجام نشد.");
      if(selectedConversationKeyRef.current===targetKey){setDraft("");setIdempotencyKey("");setNotice(data.deliveryStatus==="sent"?"پیام ارسال شد.":"درخواست ارسال ثبت شد.");await loadDetail(selected);}
      await load();
    }catch(e){if(selectedConversationKeyRef.current===targetKey)setModalError(e instanceof Error?e.message:"ارسال پیام انجام نشد.");}
    finally{setSending(false);}
  }

  return <section className="portal-panel inbox-panel" dir="rtl">
    <div className="portal-panel-head">
      <div><h3>{handoffOnly?"درخواست‌های ارجاع‌شده":"صندوق ورودی یکپارچه"}</h3><p>{handoffOnly?"گفت‌وگوهایی که دستیار برای رسیدگی انسانی ارجاع داده است.":"گفت‌وگوهای مشتریان از کانال‌های متصل، در یک فهرست"}</p></div>
      <AsyncButton type="button" className="business-edit" onClick={()=>load()} disabled={loading}><RefreshCw size={14}/> تازه‌سازی</AsyncButton>
    </div>
    <div className="inbox-toolbar">
      <form className="inbox-search" onSubmit={e=>{e.preventDefault();setAppliedSearch(search.trim())}}>
        <Search size={15}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="جست‌وجوی مشتری یا متن پیام"/>
        <AsyncButton type="submit" aria-label="جست‌وجو"><Search size={14}/></AsyncButton>
      </form>
      <select aria-label="نوع فهرست" value={handoffOnly?"handoff":"all"} onChange={e=>{setHandoffOnly(e.target.value==="handoff");setStatusFilter("");}}><option value="all">همه گفتگوها</option><option value="handoff">فقط ارجاع‌شده‌ها</option></select>
      <select aria-label="فیلتر وضعیت" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)} disabled={handoffOnly}>
        <option value="">همه وضعیت‌ها</option><option value="open">باز</option><option value="pending">در انتظار</option><option value="closed">بسته</option><option value="archived">بایگانی</option>
      </select>
      <select aria-label="فیلتر کانال" value={channelFilter} onChange={e=>setChannelFilter(e.target.value)}>
        <option value="">همه کانال‌ها</option><option value="telegram">تلگرام</option><option value="bale">بله</option><option value="rubika">روبیکا</option><option value="instagram">اینستاگرام</option>
      </select>
    </div>
    {error&&<PanelError message={error} onRetry={()=>void load()}/>}
    {loading?<PanelLoading label="در حال دریافت گفتگوها…" rows={3}/>:error?null:items.length===0?<PanelEmpty icon={<MessageCircle size={28}/>} title={handoffOnly?"درخواست ارجاع‌شده‌ای در انتظار نیست":"گفت‌وگویی پیدا نشد"} description={handoffOnly?"هر زمان دستیار به کمک اپراتور نیاز داشته باشد، گفتگو در این فهرست قرار می‌گیرد.":"با دریافت پیام از کانال‌های متصل، گفتگوها اینجا نمایش داده می‌شوند."}/>:<div className="inbox-list" aria-live="polite">
      {items.map(item=><AsyncButton type="button" className="inbox-row" key={item.kind+":"+item.id} onClick={()=>openConversation(item)}>
        <span className={"inbox-channel inbox-channel-"+item.channel}>{channelLabel(item.channel)}</span>
        <span className="inbox-row-main"><b>{item.customer||"مشتری"}</b><small>{item.last_message||"هنوز پیامی ثبت نشده"}</small></span>
        <span className="inbox-row-meta"><em className={"inbox-status inbox-status-"+item.status}>{statusLabel(item.status)}</em>{item.priority&&item.priority!=="normal"&&<em className={"inbox-priority inbox-priority-"+item.priority}>{priorityLabel(item.priority)}</em>}<small>{timeLabel(item.last_message_at)}</small>{Number(item.unread_count)>0&&<i>{Number(item.unread_count).toLocaleString("fa-IR")}</i>}</span>
      </AsyncButton>)}
    </div>}
    {!loading&&!error&&<div className="inbox-list-footer"><span>{items.length.toLocaleString("fa-IR")} گفتگو</span><span>{canReply?"امکان پاسخ‌گویی فعال":"مشاهده گفتگوها"}</span></div>}

    {selected&&createPortal(<div className="inbox-modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)closeConversation()}}>
      <section className="inbox-modal" role="dialog" aria-modal="true" aria-labelledby="inbox-modal-title" dir="rtl">
        <header className="inbox-modal-head">
          <div><span className={"inbox-channel inbox-channel-"+selected.channel}>{channelLabel(selected.channel)}</span><h2 id="inbox-modal-title">{detail?.conversation.customer||selected.customer||"گفت‌وگو"}</h2><small>{detail?.conversation.username?("@"+detail.conversation.username+" · "):""}{detail?.conversation.account_name||selected.account_name||""}</small></div>
          <AsyncButton type="button" aria-label="بستن" onClick={closeConversation}><X size={18}/></AsyncButton>
        </header>
        {detail?.conversation.crm_lead_id&&<section className="inbox-crm-link" aria-label="پرونده مشتری در CRM">
          <div><b>پرونده مشتری</b><span>مرحله: {crmStageLabels[detail.conversation.crm_stage||"new"]||"جدید"}{detail.conversation.crm_next_followup_at?" · پیگیری: "+timeLabel(detail.conversation.crm_next_followup_at):""}</span></div>
          <AsyncButton type="button" onClick={()=>onOpenCustomer?.(String(detail.conversation.crm_lead_id))}>مشاهده پرونده در CRM <MessageCircle size={13}/></AsyncButton>
        </section>}
        <div className="inbox-modal-controls">
          {canAssign&&<label><span>مسئول گفتگو</span><select disabled={saving} value={detail?.conversation.assignee_id||""} onChange={e=>void updateConversation({assigneeId:e.target.value||null})}>
            <option value="">بدون مسئول</option>{assignees.map(a=><option key={a.id} value={a.id}>{a.name} · {roleLabel(a.role)}</option>)}
          </select></label>}
          {canAssign&&<label><span>وضعیت</span><select disabled={saving} value={detail?.conversation.status||selected.status} onChange={e=>void updateConversation({status:e.target.value})}>
            {selected.kind==="channel"?<><option value="open">باز</option><option value="pending">در انتظار</option><option value="closed">بسته</option></>:<><option value="open">باز</option><option value="closed">بسته</option><option value="archived">بایگانی</option></>}
          </select></label>}
          {canAssign&&selected.kind==="channel"&&<label><span>اولویت</span><select disabled={saving} value={detail?.conversation.priority||"normal"} onChange={e=>void updateConversation({priority:e.target.value})}><option value="low">کم</option><option value="normal">عادی</option><option value="high">زیاد</option><option value="urgent">فوری</option></select></label>}
          {canAssign&&selected.kind==="channel"&&<label className="inbox-tags-field"><span>برچسب‌ها · با ویرگول جدا کن</span><input value={tagDraft} onChange={e=>setTagDraft(e.target.value)} placeholder="مثلاً پیگیری، خرید"/></label>}
          {canAssign&&selected.kind==="channel"&&<AsyncButton type="button" className={"inbox-meta-save"+(saving?" is-busy":"")} disabled={saving} aria-busy={saving} onClick={()=>saveMetadata()}><Tag size={13}/> ذخیره</AsyncButton>}
          {detail?.conversation.status==="pending"&&detail?.conversation.handoff_reason&&<div className="inbox-handoff-reason"><b>ارجاع به اپراتور</b><span>{detail.conversation.handoff_reason}</span></div>}{detail?.conversation.ai_paused&&<span className="inbox-ai-paused">پاسخ خودکار متوقف است</span>}
        </div>
        {notice&&<div className="inbox-notice" role="status">{notice}</div>}
        {modalError&&<div className="inbox-error" role="alert"><AlertCircle size={15}/>{modalError}</div>}
        <div className="inbox-message-list" ref={messageListRef}>
          {detailLoading?<div className="inbox-empty"><span className="portal-state-spinner"/><b>در حال دریافت پیام‌ها…</b></div>
          :detail?.messages?.length?detail.messages.map(message=><article key={message.id} className={"inbox-message "+(message.direction==="outbound"?"inbox-message-out":"inbox-message-in")}>
            <div className="inbox-message-meta"><b>{message.sender_type==="operator"?"اپراتور":message.sender_type==="assistant"?"دستیار هوشمند":message.sender_type==="system"?"سامانه":"مشتری"}</b><time>{timeLabel(message.occurred_at||message.created_at)}</time></div>
            <p>{message.text_body||"پیام بدون متن"}</p>
            {(message.metadata?.ai?.sources||[]).length>0&&<small className="inbox-ai-sources">منابع پاسخ: {(message.metadata?.ai?.sources||[]).map((source:any)=>source.title).filter(Boolean).join("، ")}</small>}
            {message.metadata?.ai?.decision==="handoff"&&<small className="inbox-ai-sources">این پاسخ به‌دلیل کمبود اطلاعات به اپراتور ارجاع شده است.</small>}
            {message.metadata?.response_source==="business_rules"&&<small className="inbox-ai-sources">پاسخ خودکار بر اساس اطلاعات ثبت‌شده کسب‌وکار</small>}
            {message.delivery_status==="failed"&&<><small className="inbox-delivery-error">ارسال ناموفق: {message.error_message||"خطای نامشخص"}</small>{canReply&&(selected.kind!=="legacy"||detail?.conversation.reply_account_available===true)&&<AsyncButton type="button" className={"inbox-retry-button"+(sending?" is-busy":"")} disabled={sending} aria-busy={sending} onClick={()=>retryFailedMessage(message)}><RefreshCw size={12}/>{sending?"در حال تلاش…":"ارسال مجدد"}</AsyncButton>}</>}
            {message.delivery_status==="queued"&&<small className="inbox-delivery-pending">در صف ارسال</small>}
            {message.delivery_status==="sent"&&message.direction==="outbound"&&<small className="inbox-delivery-sent"><CheckCheck size={12}/> ارسال‌شده</small>}
          </article>):<div className="inbox-empty"><MessageCircle size={24}/><b>هنوز پیامی ثبت نشده</b></div>}
        </div>
        {!!detail?.notes?.length&&<div className="inbox-notes-list"><div className="inbox-notes-title"><NotebookPen size={13}/> یادداشت‌های داخلی <small>{detail.notes.length.toLocaleString("fa-IR")}</small></div>{detail.notes.map(note=><article className="inbox-note" key={note.id}><div><b>{note.authorName||"اپراتور"}</b><time>{timeLabel(note.createdAt)}</time></div><p>{note.text}</p></article>)}</div>}
        {selected.kind==="legacy"&&detail?.conversation.reply_account_available!==true?<div className="inbox-readonly-note">برای پاسخ به این گفت‌وگوی قدیمی، ربات تلگرام آن باید با همان توکن در بخش اتصال کانال‌ها به‌صورت فعال متصل باشد.</div>
        :!canReply?<div className="inbox-readonly-note">برای پاسخ‌گویی و یادداشت داخلی، مالک فضای کاری باید مجوز «پاسخ‌گویی به مشتری» را فعال کند.</div>
        :<div className="inbox-composer"><textarea value={draft} onChange={e=>setDraft(e.target.value)} placeholder="پاسخ را بنویس…" maxLength={4000} rows={2}/>
          <div><small>{draft.length.toLocaleString("fa-IR")} / ۴۰۰۰</small><div className="inbox-composer-actions">{selected.kind==="channel"&&<AsyncButton type="button" className={"inbox-note-button"+(sending?" is-busy":"")} disabled={sending||!draft.trim()} aria-busy={sending} onClick={()=>sendNote()}><NotebookPen size={13}/> یادداشت داخلی</AsyncButton>}<AsyncButton type="button" disabled={sending||!draft.trim()} onClick={()=>sendReply()}>{sending?"در حال ارسال…":<><Send size={14}/> ارسال پاسخ</>}</AsyncButton></div></div>
        </div>}
      </section>
    </div>,document.body)}
  </section>;
}
