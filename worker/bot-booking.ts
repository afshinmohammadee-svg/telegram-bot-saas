import type { Pool } from "pg";
import { resolveServiceDeposit, depositInstructionsText } from "../src/lib/deposit-settings.ts";

// Shared in-bot booking helpers used by dedicated bots (worker/index.ts)
// and the central public bot (worker/central-management.ts), so customers
// can reserve entirely inside the chat without the public storefront page.

export function normalizeIranMobile(value:string){
  const digits=String(value||"").replace(/[۰-۹]/g,d=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g,d=>String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^0-9]/g,"");
  const phone=digits.startsWith("0098")?"0"+digits.slice(4):digits.startsWith("98")?"0"+digits.slice(2):digits;
  return /^09\d{9}$/.test(phone)?phone:"";
}
export function bookingDeposit(data:any,service:any){return resolveServiceDeposit(data,service)}
export { depositInstructionsText };

// Classify a reservation INSERT failure so the customer message can tell a
// genuinely taken slot apart from a system/RLS error, and logs carry the pg
// error code/constraint (never row values such as phone numbers).
export function bookingInsertErrorInfo(error:any){
  const code=String(error?.code||"");
  const constraint=String(error?.constraint||"");
  const slotTaken=code==="23P01"||code==="23505";
  return {code,constraint,table:String(error?.table||""),column:String(error?.column||""),slotTaken,rlsDenied:code==="42501"};
}
export function logBookingInsertFailure(scope:string,error:any,ids:Record<string,unknown>){
  const info=bookingInsertErrorInfo(error);
  console.error("Bot reservation insert failed",JSON.stringify({scope,...info,message:String(error?.message||error||"").slice(0,300),...ids}));
  return info;
}

// Deterministic idempotency key for a booking confirm (migration 0055:
// unique partial index on business_reservations(workspace_id,idempotency_key)).
// Same parts -> same key, so a retried «بله»/double-tap/webhook redelivery
// collides on the index instead of creating a second reservation. Callers
// pass e.g. [workspaceId, channel, senderId, serviceId, slot.startsAt, phone].
// Unit-separator join keeps part boundaries unambiguous ("ab"+"c" != "a"+"bc").
export async function bookingIdempotencyKey(parts:readonly (string|number|null|undefined)[]):Promise<string>{
  const value="booking:v1\u001f"+parts.map(part=>part==null?"":String(part)).join("\u001f");
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,"0")).join("");
}
export const BOOKING_IDEMPOTENCY_CONSTRAINT="business_reservations_idempotency_unique";
export function isBookingIdempotencyConflict(error:any){
  return String(error?.code||"")==="23505"&&String(error?.constraint||"")===BOOKING_IDEMPOTENCY_CONSTRAINT;
}

// Quota + phone-block guard (migration 0055 app_booking_guard). Call inside
// the insert transaction, before the INSERT, with the plan entitlement
// 'reservations_monthly' limit (null = unlimited). Returns
// 'ok'|'phone_blocked'|'quota_exceeded'|'forbidden'. If the migration is not
// applied yet (42883 undefined_function) it logs and returns 'ok' so booking
// keeps working pre-migration, matching the deposit-receipt fallback pattern;
// the savepoint keeps the caller's transaction usable after that error.
export type BookingGuardStatus="ok"|"phone_blocked"|"quota_exceeded"|"forbidden";
export async function checkBookingGuard(client:any,workspaceId:string,phone:string,monthlyLimit:number|null):Promise<BookingGuardStatus>{
  await client.query("SAVEPOINT booking_guard");
  try{
    const r=await client.query("SELECT public.app_booking_guard($1,$2,$3) AS status",[workspaceId,phone||null,monthlyLimit]);
    await client.query("RELEASE SAVEPOINT booking_guard");
    const status=String(r.rows[0]?.status||"forbidden");
    return status==="ok"||status==="phone_blocked"||status==="quota_exceeded"?status:"forbidden";
  }catch(error){
    // Never let savepoint cleanup (25P01/3B001 if the transaction already
    // ended) mask the original guard error.
    await client.query("ROLLBACK TO SAVEPOINT booking_guard").catch(()=>{});
    await client.query("RELEASE SAVEPOINT booking_guard").catch(()=>{});
    if(String((error as any)?.code||"")==="42883"){
      console.error("Booking guard unavailable, proceeding without quota/block check (migration 0055 applied?)",JSON.stringify({workspaceId}));
      return "ok";
    }
    throw error;
  }
}

export function normalizeBookingText(value:string){
  return value.replace(/[۰-۹]/g,(d)=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g,(d)=>String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[ي]/g,"ی").replace(/[ك]/g,"ک").replace(/[\u064B-\u065F\u0670]/g,"").replace(/\s+/g," ").trim().toLowerCase();
}
export function bookingTimezone(data:any){
  const value=String(data?.businessInfo?.timezone||"Asia/Tehran");
  try{new Intl.DateTimeFormat("en-US",{timeZone:value}).format(new Date());return value}catch{return "Asia/Tehran"}
}
export function localDateInZone(date:Date,timezone:string){
  const p=new Intl.DateTimeFormat("en-CA",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
  const get=(k:string)=>p.find(x=>x.type===k)?.value||"";
  return get("year")+"-"+get("month")+"-"+get("day");
}
export function addIsoDays(iso:string,days:number){
  const d=new Date(iso+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+days);
  return d.toISOString().slice(0,10);
}
export function localDateTimeToUtc(iso:string,clock:string,timezone:string){
  const [y,m,d]=iso.split("-").map(Number),[hh,mm]=clock.split(":").map(Number);
  const wanted=Date.UTC(y,m-1,d,hh,mm);
  let candidate=wanted;
  for(let i=0;i<3;i++){
    const parts=new Intl.DateTimeFormat("en-GB",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(candidate));
    const get=(k:string)=>Number(parts.find(x=>x.type===k)?.value||0);
    const actual=Date.UTC(get("year"),get("month")-1,get("day"),get("hour"),get("minute"));
    candidate+=wanted-actual;
  }
  return new Date(candidate);
}
export function bookingDuration(service:any,fallback:number){
  const raw=normalizeBookingText(String(service?.duration||""));
  const match=raw.match(/\d+/);
  const n=match?Number(match[0]):fallback;
  return Number.isFinite(n)&&n>=5&&n<=480?n:fallback;
}
export function bookingDayName(iso:string){
  const day=new Date(iso+"T12:00:00Z").getUTCDay();
  return ["یکشنبه","دوشنبه","سه‌شنبه","چهارشنبه","پنجشنبه","جمعه","شنبه"][day];
}
export function bookingDateLabel(iso:string,today:string){
  if(iso===today)return "امروز";
  if(iso===addIsoDays(today,1))return "فردا";
  const p=new Intl.DateTimeFormat("fa-IR-u-ca-persian",{timeZone:"UTC",day:"numeric"}).format(new Date(iso+"T12:00:00Z"));
  return bookingDayName(iso)+" "+p;
}
export function bookingResourcesForService(data:any,service:any){
  const configuredRows=Array.isArray(data?.booking?.resources)?data.booking.resources.filter((r:any)=>r&&typeof r==="object"):[];
  const configured=configuredRows.filter((r:any)=>r.enabled!==false&&r.id&&r.name);
  if(!configuredRows.length){const match=normalizeBookingText(String(service?.capacity||"")).match(/\d+/);return [{id:"__default__",name:"",type:"other",capacity:match?Math.max(1,Math.min(100,Number(match[0]))):1,bufferBeforeMinutes:0,bufferAfterMinutes:0,hours:[]}];}
  const assigned=Array.isArray(service?.resourceIds)?service.resourceIds.map(String):[];
  return configured.filter((r:any)=>(!assigned.length||assigned.includes(String(r.id)))&&(!Array.isArray(r.serviceIds)||!r.serviceIds.length||r.serviceIds.includes(String(service?.id||"")))).map((r:any)=>({...r,capacity:Math.max(1,Math.min(100,Number(r.capacity)||1))}));
}
export function bookingResourceGroupsForService(data:any,service:any){
  const requirements=Array.isArray(service?.resourceRequirements)?Array.from(new Set(service.resourceRequirements.map((x:any)=>String(x)))):[];
  if(!requirements.length)return [bookingResourcesForService(data,service)];
  const configured=(Array.isArray(data?.booking?.resources)?data.booking.resources:[]).filter((r:any)=>r&&r.enabled!==false&&r.id&&r.name);
  const groups=(requirements as string[]).map((type:string)=>{
    const selected=Array.isArray(service?.resourceGroups?.[type])?service.resourceGroups[type].map(String):[];
    return configured.filter((r:any)=>String(r.type||"other")===type&&(!selected.length||selected.includes(String(r.id)))&&(!Array.isArray(r.serviceIds)||!r.serviceIds.length||r.serviceIds.includes(String(service?.id||"")))).map((r:any)=>({...r,capacity:Math.max(1,Math.min(100,Number(r.capacity)||1))}));
  });
  return groups.some((group:any[])=>!group.length)?[]:groups;
}
export function bookingResourceGroupsForServices(data:any,services:any[]){
 if(services.length===1)return bookingResourceGroupsForService(data,services[0]);
 const requirementLists:string[][]=services.map((service:any)=>Array.isArray(service?.resourceRequirements)?Array.from(new Set<string>(service.resourceRequirements.map((x:any)=>String(x)))):[]);
 if(requirementLists.every((list:string[])=>!list.length)){
  const eligible=services.map((service:any)=>bookingResourcesForService(data,service));
  const common=eligible[0].filter((resource:any)=>eligible.every((group:any[])=>group.some((candidate:any)=>String(candidate.id)===String(resource.id)))).map((resource:any)=>({...resource,capacity:Math.min(...eligible.map((group:any[])=>Number(group.find((candidate:any)=>String(candidate.id)===String(resource.id))?.capacity)||1))}));
  return common.length?[common]:[];
 }
 const byType=new Map<string,any[][]>();
 services.forEach((service:any,index:number)=>{
  if(!requirementLists[index].length){byType.set("__fallback_"+index,[bookingResourcesForService(data,service)]);return}
  const groups=bookingResourceGroupsForService(data,service);
  requirementLists[index].forEach((type:string,i:number)=>byType.set(type,[...(byType.get(type)||[]),groups[i]||[]]));
 });
 const result:any[][]=[];
 for(const [,lists] of byType){const common=lists[0].filter((resource:any)=>lists.every(group=>group.some((candidate:any)=>String(candidate.id)===String(resource.id)))).map((resource:any)=>({...resource,capacity:Math.min(...lists.map(group=>Number(group.find((candidate:any)=>String(candidate.id)===String(resource.id))?.capacity)||1))}));if(!common.length)return [];result.push(common)}
 return result;
}
export function bookingHoursForDate(data:any,resource:any,iso:string){
  const weekday=bookingDayName(iso),resourceHours=Array.isArray(resource?.hours)&&resource.hours.length?resource.hours:data?.hours||[];
  const weekly=resourceHours.find((h:any)=>h.day===weekday&&h.enabled===true);
  const globalException=(Array.isArray(data?.booking?.exceptions)?data.booking.exceptions:[]).find((e:any)=>e.date===iso);
  const resourceException=(Array.isArray(resource?.exceptions)?resource.exceptions:[]).find((e:any)=>e.date===iso);
  if(globalException?.closed||resourceException?.closed)return null;
  if(!weekly&&!((globalException?.open||resourceException?.open)&&(globalException?.close||resourceException?.close)))return null;
  const open=resourceException?.open||globalException?.open||weekly?.open,close=resourceException?.close||globalException?.close||weekly?.close;
  if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(open))||!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(close)))return null;
  return {open:String(open),close:String(close)};
}
export async function bookingConflictRows(db:any,workspaceId:string,resources:any[],rangeStart:Date,rangeEnd:Date,publicScope=false){
  const ids=resources.map((r:any)=>String(r.id));
  if(publicScope)return db.query("SELECT resource_id,starts_at,ends_at,buffer_before_minutes,buffer_after_minutes FROM public.app_get_booking_resource_conflicts($1,$2::text[],$3,$4)",[workspaceId,ids,rangeStart.toISOString(),rangeEnd.toISOString()]);
  return db.query("SELECT assigned.resource_id,r.starts_at,r.ends_at,r.buffer_before_minutes,r.buffer_after_minutes FROM public.business_reservations r CROSS JOIN LATERAL unnest(CASE WHEN COALESCE(cardinality(r.resource_ids),0)>0 THEN r.resource_ids WHEN r.resource_id IS NOT NULL THEN ARRAY[r.resource_id] ELSE ARRAY[NULL::text] END) AS assigned(resource_id) WHERE r.workspace_id=$1 AND (assigned.resource_id=ANY($2::text[]) OR r.resource_id IS NULL) AND r.status IN ('requested','confirmed') AND r.starts_at<($4::timestamptz + interval '4 hours') AND r.ends_at>($3::timestamptz - interval '4 hours')",[workspaceId,ids,rangeStart.toISOString(),rangeEnd.toISOString()]);
}
export function resourceHasCapacity(existing:any[],resource:any,starts:Date,ends:Date){
  const before=Math.max(0,Math.min(240,Number(resource.bufferBeforeMinutes)||0)),after=Math.max(0,Math.min(240,Number(resource.bufferAfterMinutes)||0));
  const candidateStart=starts.getTime()-before*60000,candidateEnd=ends.getTime()+after*60000;
  const used=existing.filter((r:any)=>{
    const rowResource=r.resource_id==null?"__legacy__":String(r.resource_id);if(rowResource!==String(resource.id)&&rowResource!=="__legacy__")return false;
    const rowStart=new Date(r.starts_at).getTime()-Math.max(0,Number(r.buffer_before_minutes)||0)*60000,rowEnd=new Date(r.ends_at).getTime()+Math.max(0,Number(r.buffer_after_minutes)||0)*60000;
    return rowStart<candidateEnd&&rowEnd>candidateStart;
  }).length;
  return used<Math.max(1,Number(resource.capacity)||1);
}

// Deposit receipt submission (tracking code and/or screenshot).
// Root cause of "code sent but still در انتظار بیعانه": (1) in the central
// bot, «رزروهای من» never re-armed the deposit_ref flow, so a code sent
// afterwards matched no handler and was silently dropped; (2) the direct
// UPDATE can match 0 rows under RLS when the reservation row is not visible
// to the customer context (UPDATE only touches SELECT-visible rows).
// Fix: a SECURITY DEFINER function (migration 0051) validates ownership
// (central: verified-phone session; dedicated: channel webhook context)
// and performs the transition pending/rejected -> submitted. Direct UPDATE
// remains as fallback until the migration is applied; 0-row results are
// logged with a diagnostic lookup instead of failing silently.
export function extractDepositReference(text:string):string|null{
  const raw=String(text||"").trim();
  const explicit=raw.match(/(?:کد\s*پیگیری|کد\s*رهگیری|شماره\s*پیگیری)\s*[:：]?\s*([0-9۰-۹٠-٩A-Za-z][0-9۰-۹٠-٩A-Za-z\-]{3,39})/);
  if(explicit)return explicit[1].slice(0,120);
  if(/^[0-9۰-۹٠-٩A-Za-z][0-9۰-۹٠-٩A-Za-z\-]{3,39}$/.test(raw)&&/\d|[۰-۹]|[٠-٩]/.test(raw))return raw.slice(0,120);
  return null;
}
export interface DepositReceiptResult{ok:boolean;reservationId?:string;serviceName?:string;customerName?:string;alreadySubmitted?:boolean;duplicate?:boolean;reason?:string}
export async function submitDepositReceipt(pool:Pool,opts:{scope:string;workspaceId:string;channel:string;externalCustomerId:string;conversationId?:string|null;reservationId?:string|null;reference?:string;attachment?:{fileId:string;messageId:string}|null}):Promise<DepositReceiptResult>{
  const reference=String(opts.reference||"").trim().slice(0,120);
  const fileId=opts.attachment?.fileId||null,messageId=opts.attachment?.messageId||null;
  try{
    const r=await pool.query("SELECT id,service_name,customer_name,already_submitted,duplicate FROM public.app_submit_deposit_receipt($1,$2,$3,$4,$5,$6,$7,$8)",
      [opts.workspaceId,opts.channel,opts.externalCustomerId,opts.conversationId||null,opts.reservationId||null,reference,fileId,messageId]);
    if(r.rowCount)return {ok:true,reservationId:String(r.rows[0].id),serviceName:String(r.rows[0].service_name||""),customerName:String(r.rows[0].customer_name||""),alreadySubmitted:r.rows[0].already_submitted===true,duplicate:r.rows[0].duplicate===true};
    console.error("Deposit receipt definer matched no reservation",JSON.stringify({scope:opts.scope,workspaceId:opts.workspaceId,channel:opts.channel,reservationId:opts.reservationId||null,hasReference:Boolean(reference),hasAttachment:Boolean(fileId)}));
  }catch(error){
    console.error("Deposit receipt definer failed, falling back to direct update (migration 0051 applied?)",JSON.stringify({scope:opts.scope,code:String((error as any)?.code||""),message:String((error as any)?.message||error).slice(0,300)}));
  }
  // Fallback: direct update scoped to the customer's own reservation.
  const target=opts.reservationId
    ?await pool.query("SELECT id,service_name,customer_name,deposit_status,deposit_reference FROM public.business_reservations WHERE id=$1 AND workspace_id=$2 AND channel=$3 AND external_customer_id=$4 AND status='requested' LIMIT 1",[opts.reservationId,opts.workspaceId,opts.channel,opts.externalCustomerId])
    :await pool.query("SELECT id,service_name,customer_name,deposit_status,deposit_reference FROM public.business_reservations WHERE workspace_id=$1 AND channel=$2 AND external_customer_id=$3 AND status='requested' AND deposit_status IN ('pending','rejected','submitted') ORDER BY starts_at DESC LIMIT 1",[opts.workspaceId,opts.channel,opts.externalCustomerId]);
  if(!target.rowCount){
    console.error("Deposit receipt: no visible reservation for customer (RLS?)",JSON.stringify({scope:opts.scope,workspaceId:opts.workspaceId,channel:opts.channel,reservationId:opts.reservationId||null}));
    return {ok:false,reason:"not_found_or_not_visible"};
  }
  const row=target.rows[0];
  if(String(row.deposit_status)==="submitted"&&reference&&reference===String(row.deposit_reference||"")&&!fileId){
    return {ok:true,reservationId:String(row.id),serviceName:String(row.service_name||""),customerName:String(row.customer_name||""),alreadySubmitted:true,duplicate:true};
  }
  const upd=await pool.query("UPDATE public.business_reservations SET deposit_reference=COALESCE(NULLIF($3,''),deposit_reference),deposit_receipt_file_id=COALESCE($4,deposit_receipt_file_id),deposit_receipt_message_id=COALESCE($5,deposit_receipt_message_id),deposit_receipt_channel=$6,deposit_status='submitted',deposit_submitted_at=COALESCE(deposit_submitted_at,now()),deposit_reviewed_at=NULL,deposit_reviewed_by=NULL,deposit_review_note=NULL,updated_at=now() WHERE id=$1 AND workspace_id=$2 AND status='requested' AND deposit_status IN ('pending','rejected','submitted')",
    [row.id,opts.workspaceId,reference,fileId,messageId,opts.channel]);
  if(!upd.rowCount){
    console.error("Deposit receipt update matched 0 rows",JSON.stringify({scope:opts.scope,workspaceId:opts.workspaceId,channel:opts.channel,reservationId:String(row.id),depositStatus:String(row.deposit_status||"")}));
    return {ok:false,reason:"update_matched_0_rows",reservationId:String(row.id)};
  }
  return {ok:true,reservationId:String(row.id),serviceName:String(row.service_name||""),customerName:String(row.customer_name||""),alreadySubmitted:String(row.deposit_status)==="submitted"};
}

export const RESERVATION_STATUS_LABELS:Record<string,string>={requested:"در انتظار تأیید مجموعه",confirmed:"تأیید شده ✅",cancelled:"لغو شده ❌",completed:"انجام شده"};
export const DEPOSIT_STATUS_LABELS:Record<string,string>={not_required:"بیعانه لازم نیست",pending:"در انتظار پرداخت بیعانه",submitted:"در انتظار بررسی بیعانه",approved:"بیعانه تأیید شده ✅",rejected:"رسید بیعانه رد شده، دوباره بفرست"};
export function reservationSourceLabel(r:any){
 const src=String(r?.source||""),ch=String(r?.channel||"");
 const plat:Record<string,string>={telegram:"تلگرام",bale:"بله",rubika:"روبیکا",instagram:"اینستاگرام"};
 if(src==="central_bot")return "ربات مرکزی "+(plat[ch]||ch);
 if(src==="dedicated_bot")return "ربات اختصاصی "+(plat[ch]||ch);
 if(src==="public_page")return "صفحه عمومی";
 if(src==="panel")return "ثبت دستی در پنل";
 if(r?.conversation_id||r?.channel_account_id)return "ربات اختصاصی "+(plat[ch]||ch);
 if(plat[ch]&&r?.external_customer_id)return "ربات مرکزی "+plat[ch];
 if(ch==="web")return "صفحه عمومی";
 return ch||"نامشخص";
}
export function formatReservationLine(r:any,timezone="Asia/Tehran"){
 const when=new Intl.DateTimeFormat("fa-IR",{dateStyle:"medium",timeStyle:"short",timeZone:timezone}).format(new Date(r.starts_at));
 return "• "+r.service_name+"\n  زمان: "+when+"\n  وضعیت: "+(RESERVATION_STATUS_LABELS[r.status]||r.status)+(r.deposit_status&&r.deposit_status!=="not_required"?"\n  بیعانه: "+(DEPOSIT_STATUS_LABELS[r.deposit_status]||r.deposit_status):"")+"\n  منبع رزرو: "+reservationSourceLabel(r);
}
export function canTransitionReservationStatus(current:string,next:string){
  if(current===next)return true;
  const transitions:Record<string,string[]>={requested:["confirmed","cancelled"],confirmed:["cancelled","completed"],cancelled:[],completed:[]};
  return (transitions[current]||[]).includes(next);
}
export function countAdditionalBookingCapacity(existing:any[],groups:any[][],starts:Date,ends:Date,limit=20){
  const virtual:any[]=[];let count=0;const ceiling=Math.max(1,Math.min(50,Number(limit)||20));
  while(count<ceiling){const selected=selectAvailableBookingResources([...existing,...virtual],groups,starts,ends);if(!selected)break;for(const resource of selected)virtual.push({resource_id:String(resource.id),starts_at:starts.toISOString(),ends_at:ends.toISOString(),buffer_before_minutes:Number(resource.bufferBeforeMinutes)||0,buffer_after_minutes:Number(resource.bufferAfterMinutes)||0});count++}
  return count;
}
export function selectAvailableBookingResources(existing:any[],groups:any[][],starts:Date,ends:Date){
  if(!groups.length||groups.some(group=>!group.length))return null;
  const selected:any[]=[];
  const search=(index:number):boolean=>{
    if(index>=groups.length){
      const stations=selected.filter(resource=>resource.type==="workstation");
      return selected.filter(resource=>resource.type==="staff"&&Array.isArray(resource.workstationIds)&&resource.workstationIds.length).every(staff=>stations.some(station=>staff.workstationIds.includes(String(station.id))));
    }
    for(const resource of groups[index]){
      if(selected.some(item=>String(item.id)===String(resource.id))||!resourceHasCapacity(existing,resource,starts,ends))continue;
      selected.push(resource);
      if(search(index+1))return true;
      selected.pop();
    }
    return false;
  };
  return search(0)?[...selected]:null;
}
export async function findAvailableBookingResources(db:any,workspaceId:string,groups:any[][],startsAt:string|Date,endsAt:string|Date,publicScope=false){
  if(!groups.length||groups.some(group=>!group.length))return null;
  const resources=Array.from(new Map(groups.flat().map((resource:any)=>[String(resource.id),resource])).values());
  const starts=new Date(startsAt),ends=new Date(endsAt),rows=await bookingConflictRows(db,workspaceId,resources,starts,ends,publicScope);
  return selectAvailableBookingResources(rows.rows||[],groups,starts,ends);
}
export async function availableBusinessSlots(pool:Pool,workspaceId:string,data:any,service:any,onlyDate?:string,publicScope=false,maxResults=12){
  const booking=data?.booking||{},timezone=bookingTimezone(data),advance=Math.max(1,Math.min(90,Number(booking.advanceDays)||14));
  const step=Math.max(5,Math.min(240,Number(booking.slotMinutes)||30)),services=Array.isArray(service)?service:[service],duration=services.reduce((sum:number,entry:any)=>sum+bookingDuration(entry,step),0),today=localDateInZone(new Date(),timezone);
  if(!services.length||services.length>10||duration>720)return [];
  const startDate=onlyDate||today,endDate=onlyDate||addIsoDays(today,advance),rangeStart=localDateTimeToUtc(startDate,"00:00",timezone),rangeEnd=localDateTimeToUtc(addIsoDays(endDate,1),"00:00",timezone);
  const groups=services.length>1?bookingResourceGroupsForServices(data,services):bookingResourceGroupsForService(data,services[0]);if(!groups.length||groups.some((group:any[])=>!group.length))return [];
  const resources=Array.from(new Map(groups.flat().map((resource:any)=>[String(resource.id),resource])).values());
  const existing=await bookingConflictRows(pool,workspaceId,resources,rangeStart,rangeEnd,publicScope),rows:any[]=[],seenStarts=new Set<string>();
  for(let offset=0;offset<=advance;offset++){
    const iso=addIsoDays(today,offset);if(iso<startDate||iso>endDate)continue;
    for(const seed of groups[0]){
      const seedSchedule=bookingHoursForDate(data,seed,iso);if(!seedSchedule)continue;
      const [oh,om]=seedSchedule.open.split(":").map(Number),[ch,cm]=seedSchedule.close.split(":").map(Number),open=oh*60+om,close=ch*60+cm;
      for(let minute=open;minute+duration<=close;minute+=step){
        const clock=String(Math.floor(minute/60)).padStart(2,"0")+":"+String(minute%60).padStart(2,"0"),starts=localDateTimeToUtc(iso,clock,timezone),ends=new Date(starts.getTime()+duration*60000);
        if(starts.getTime()<Date.now()+5*60000||seenStarts.has(starts.toISOString()))continue;
        const parts=new Intl.DateTimeFormat("en-GB",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(starts),get=(key:string)=>parts.find((part:any)=>part.type===key)?.value||"";
        if(get("year")+"-"+get("month")+"-"+get("day")!==iso||get("hour")+":"+get("minute")!==clock)continue;
        const eligibleGroups=groups.map(group=>group.filter((resource:any)=>{
          const hours=bookingHoursForDate(data,resource,iso);if(!hours)return false;
          const openMinute=Number(hours.open.slice(0,2))*60+Number(hours.open.slice(3,5)),closeMinute=Number(hours.close.slice(0,2))*60+Number(hours.close.slice(3,5));
          return minute>=openMinute&&minute+duration<=closeMinute;
        }));
        const selected=selectAvailableBookingResources(existing.rows||[],eligibleGroups,starts,ends);
        if(!selected)continue;
        seenStarts.add(starts.toISOString());
        const displayTime=new Intl.DateTimeFormat("fa-IR",{timeZone:timezone,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(starts);
        const names=selected.map((resource:any)=>String(resource.name||"")).filter(Boolean),resourceLabel=names.length?" · "+names.join(" + "):"";
        const remainingCapacity=countAdditionalBookingCapacity(existing.rows||[],eligibleGroups,starts,ends,50);rows.push({label:bookingDateLabel(iso,today)+" · "+displayTime+resourceLabel,iso,clock,startsAt:starts.toISOString(),endsAt:ends.toISOString(),resourceId:String(selected[0].id),resourceName:String(selected[0].name||""),resourceIds:selected.map((resource:any)=>String(resource.id)),resourceNames:names,remainingCapacity,bufferBeforeMinutes:Number(selected[0].bufferBeforeMinutes)||0,bufferAfterMinutes:Number(selected[0].bufferAfterMinutes)||0});
      }
    }
  }
  return rows.sort((a,b)=>a.startsAt.localeCompare(b.startsAt)).slice(0,Math.max(1,Math.min(200,Number(maxResults)||12)));
}


// Day picker: only days that actually have a free slot, scanning up to
// 14 days ahead. Closed/full days are hidden instead of shown then rejected.
export async function availableBookingDates(pool:Pool,workspaceId:string,data:any,service:any,publicScope=false,resourceId=""){
  const tz=bookingTimezone(data),today=localDateInZone(new Date(),tz);
  const advance=Math.max(1,Math.min(14,Number(data?.booking?.advanceDays)||14));
  const scanData={...data,booking:{...(data?.booking||{}),advanceDays:advance}};
  const slots=await availableBusinessSlots(pool,workspaceId,scanData,service,undefined,publicScope,200);
  const dates:{iso:string;label:string}[]=[];const seen=new Set<string>();
  for(const slot of slots){
    if(resourceId&&!(slot.resourceIds||[]).map(String).includes(String(resourceId)))continue;
    if(seen.has(slot.iso))continue;
    seen.add(slot.iso);
    dates.push({iso:slot.iso,label:bookingDateLabel(slot.iso,today)});
    if(dates.length>=7)break;
  }
  return dates;
}

// --- Rubika payload parsing (central + dedicated bots) ---
// Rubika updates carry only sender_id/chat_id; the display name is not in
// the message (fetch it with getChat), and the AskMyPhoneNumber/MyPhoneNumber
// inline button answer may arrive as contact, contact_message, an
// inline_message with aux_data, or nested message/contact objects with
// phone_number/phone/mobile fields. Parse every known shape, bounded.
export interface ParsedBotContact{phone:string;invalid:boolean;manual?:boolean;firstName?:string;lastName?:string}
const PHONE_KEYS=new Set(["phone_number","phonenumber","phone","mobile","mobile_number","mobilenumber","contact_phone","contactphone","msisdn","cellphone","cell_phone"]);
function isRecord(v:any){return v&&typeof v==="object"&&!Array.isArray(v)}
export function findPhoneInPayload(root:any,maxDepth=6):{phone:string;ownerId?:string;firstName?:string;lastName?:string;path:string}|null{
  const seen=new Set<any>();let best:any=null;
  const walk=(node:any,path:string,depth:number)=>{
    if(best||depth>maxDepth||!node||typeof node!=="object"||seen.has(node))return;seen.add(node);
    if(Array.isArray(node)){node.slice(0,20).forEach((v,i)=>walk(v,path+"["+i+"]",depth+1));return}
    for(const [key,value] of Object.entries(node)){
      const lk=key.toLowerCase();
      if(PHONE_KEYS.has(lk)&&(typeof value==="string"||typeof value==="number")){
        const phone=normalizeIranMobile(String(value));
        if(phone){best={phone,path:path+"."+key,ownerId:node.user_id??node.user?.id??node.user?.user_id??node.sender_id,firstName:typeof node.first_name==="string"?node.first_name:typeof node.firstName==="string"?node.firstName:undefined,lastName:typeof node.last_name==="string"?node.last_name:typeof node.lastName==="string"?node.lastName:undefined};return}
      }
    }
    // Prefer contact-ish subtrees first, then everything else.
    const entries=Object.entries(node).sort(([a],[b])=>Number(/contact|inline|aux|message|sender|user/i.test(b))-Number(/contact|inline|aux|message|sender|user/i.test(a)));
    for(const [key,value] of entries){walk(value,path+"."+key,depth+1);if(best)return}
  };
  walk(root,"$",0);return best;
}
export function payloadShape(root:any,maxDepth=4,maxKeys=80):unknown{
  let budget=maxKeys;
  const shape=(node:any,depth:number):unknown=>{
    if(node===null)return "null";if(Array.isArray(node))return depth>=maxDepth?"array":"array["+node.length+"]"+(node.length?":"+JSON.stringify(shape(node[0],depth+1)):"");
    if(typeof node!=="object")return typeof node;
    if(depth>=maxDepth)return "object";
    const out:Record<string,unknown>={};
    for(const key of Object.keys(node).slice(0,30)){if(budget--<=0){out["…"]="truncated";break}out[key]=shape(node[key],depth+1)}
    return out;
  };
  return shape(root,0);
}
// Shape-independent Rubika event key. The same tap can be delivered as a
// ReceiveUpdate new_message (aux_data.button_id + text) AND as a
// ReceiveInlineMessage inline_message (aux_data.button_id, different
// message_id); keying dedupe on message_id alone processed it twice —
// two replies, keypad rebuilt twice = menu flicker. Button/contact events
// key on chat+sender+button/phone+event second instead, so both shapes
// collapse to one processing. Plain messages keep their message id.
export function rubikaEventSecond(...values:any[]):string{
  for(const v of values){
    if(v===undefined||v===null||v==="")continue;
    const n=typeof v==="number"?v:/^\d+(\.\d+)?$/.test(String(v).trim())?Number(v):Date.parse(String(v))/1000;
    if(Number.isFinite(n)&&n>0)return String(Math.floor(n>1e12?n/1000:n));
  }
  return "";
}
export function rubikaEventKey(input:{chatId:string;senderId:string;buttonId?:string;contactHash?:string;eventSecond?:string;fallback:string}):string{
  // No event second in the key: the two endpoint shapes can carry seconds
  // 1-2s apart (or none), and keying on the exact second processed one tap
  // twice. The claim queries instead treat the same button/contact key
  // re-claimed within a short window (10s) as one event, and allow a genuine
  // repeat tap after that window.
  if(input.contactHash)return "rubika:contact:"+input.chatId+":"+input.senderId+":"+input.contactHash;
  if(input.buttonId)return "rubika:btn:"+input.chatId+":"+input.senderId+":"+input.buttonId;
  return input.fallback;
}
export function logRubikaPayloadShape(scope:string,body:any,extra:Record<string,unknown>={}){
  try{console.log("Rubika payload shape",JSON.stringify({scope,...extra,shape:payloadShape(body)}))}catch{}
}
export function rubikaChatDisplayName(data:any):{displayName:string|null;username:string|null;firstName:string;lastName:string}{
  const candidates=[data,data?.chat,data?.user,data?.data,data?.data?.chat,data?.data?.user].filter(isRecord);
  for(const c of candidates){
    const first=String(c.first_name??c.firstName??"").trim(),last=String(c.last_name??c.lastName??"").trim();
    const name=[first,last].filter(Boolean).join(" ")||String(c.name??c.title??c.display_name??c.displayName??"").trim();
    const username=typeof c.username==="string"&&c.username?c.username.replace(/^@/,""):null;
    if(name||username)return {displayName:name||username,username,firstName:first,lastName:last};
  }
  return {displayName:null,username:null,firstName:"",lastName:""};
}

// --- Rubika keypad stability / compactness (central + dedicated bots) ---
// Rubika rebuilds the chat keypad on every sendMessage carrying
// chat_keypad_type:"New" — menus visibly flicker (appear/disappear/reappear),
// and a keypad with 1-2 rows renders giant buttons filling half the screen.
// Rules: (1) pack short labels 3-per-row, medium 2-per-row so rows stay
// compact; (2) button ids are a stable hash of the label, not the position,
// so the same button keeps its id across menus; (3) only send "New" when the
// keypad actually changed — otherwise OMIT chat_keypad_type entirely.
// Sending chat_keypad_type:"None" does NOT keep the keypad untouched: the
// Rubika client hides the menu on a "None" message and then restores it,
// which is exactly the disappear/reappear flicker users reported (a photo/
// banner/notification after a new menu made the new menu vanish and return).
// Auxiliary sends (links, photos, notifications, retries) must likewise omit
// the field; only a real menu change sends "New" + chat_keypad.
export function rubikaButtonId(label:string):string{
  let h=0x811c9dc5;const s=String(label||"");
  for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0}
  return "b"+h.toString(36);
}
export function compactKeypadRows(labels:string[]):string[][]{
  const rows:string[][]=[];let row:string[]=[],width=0;
  const flush=()=>{if(row.length)rows.push(row);row=[];width=0};
  for(const label of labels.map(String).filter(Boolean)){
    const w=[...label].length;
    // Width budget ~34 chars/row, max 3 buttons: بله/خیر/🏠 منوی اصلی share
    // one compact row instead of two giant ones; long labels get their own.
    if(row.length&&(row.length>=3||width+w>34))flush();
    row.push(label);width+=w;
    if(w>24)flush();
  }
  flush();return rows;
}
export type KeypadButtonLike={text:string;request_contact?:boolean};
export function rubikaKeypadSignature(rows:KeypadButtonLike[][]):string{
  return rows.map(row=>row.map(b=>(b.request_contact?"phone:":"")+b.text).join("|")).join("/");
}
export function rubikaChatKeypad(rows:KeypadButtonLike[][]){
  // Official rubika.ir/botapi Keypad model: resize_keyboard +
  // one_time_keyboard. Without resize_keyboard
  // the client stretches the keypad to fill half the screen — a single
  // بله/خیر/منوی اصلی row rendered as giant full-height buttons.
  return {rows:rows.map(row=>({buttons:row.map(item=>({id:item.request_contact?"ask_phone":rubikaButtonId(item.text),type:item.request_contact?"AskMyPhoneNumber":"Simple",button_text:item.text}))})),resize_keyboard:true,one_time_keyboard:false};
}
export function rubikaInlineKeypad(rows:{id:string;type:string;button_text:string;button_link?:string}[][]){
  // Documented inline Keypad model is only {rows}; resize_keyboard /
  // one_time_keyboard belong to chat_keypad and are omitted here.
  return {rows:rows.map(row=>({buttons:row}))};
}
// In-isolate memory of the last keypad sent per chat. A cold isolate sends
// one "New" and then stays stable; callers with DB state (dedicated bot)
// pass the persisted signature instead.
const rubikaKeypadSent=new Map<string,string>();
export function rubikaKeypadDecision(scope:string,chatId:string,signature:string,persistedSignature?:string|null):"New"|null{
  const known=persistedSignature??rubikaKeypadSent.get(scope+":"+chatId);
  return known===signature?null:"New";
}
export function rubikaKnownKeypad(scope:string,chatId:string):string|null{
  return rubikaKeypadSent.get(scope+":"+chatId)??null;
}
export function rubikaInlineOptions(rows:KeypadButtonLike[][]){
  return rubikaInlineKeypad(rows.map(row=>row.map(item=>({id:rubikaButtonId(item.text),type:"Simple",button_text:item.text}))));
}
export function rubikaEditChatKeypadPayload(chatId:string,rows:KeypadButtonLike[][]){
  // Official editChatKeypad (rubika.ir/botapi/methods): chat_keypad_type
  // must be "New" for an edit ("Remove" deletes). Omitting it made every
  // edit fail and fall back to sendMessage+"New" (flicker).
  return {chat_id:chatId,chat_keypad_type:"New",chat_keypad:rubikaChatKeypad(rows)};
}
// Safe Rubika API error fields for logs: HTTP status + API status/detail
// only, truncated, token/chat-id shaped values scrubbed. Never log the
// request URL (it embeds the bot token) or the raw body.
export function rubikaApiErrorLog(error:unknown):{httpStatus?:number;status?:string;statusDet?:string;message:string}{
  const scrub=(v:unknown)=>String(v??"").replace(/[A-Za-z0-9_-]{24,}/g,"[redacted]").slice(0,300);
  const e=(error&&typeof error==="object"?error:{}) as any;
  return {httpStatus:typeof e.httpStatus==="number"?e.httpStatus:undefined,
    status:e.rubikaStatus?scrub(e.rubikaStatus):undefined,
    statusDet:e.rubikaStatusDet?scrub(e.rubikaStatusDet):undefined,
    message:scrub(error instanceof Error?error.message:String(error))};
}
// Changing the keypad via sendMessage chat_keypad_type:"New" makes the
// Rubika client hide/show (flicker) the menu on every step. The separate
// editChatKeypad API swaps the keypad in place instead: try it first,
// then send the message with no keypad fields. If editChatKeypad fails
// (older chats/API), fall back to the old single sendMessage+"New".
export async function sendRubikaKeypadMessage<T>(opts:{
  keypadChanged:boolean;
  editKeypad:()=>Promise<unknown>;
  sendPlain:()=>Promise<T>;
  sendWithNewKeypad:()=>Promise<T>;
}):Promise<{result:T;keypadVia:"omit"|"edit"|"new-fallback";editError?:unknown}>{
  if(!opts.keypadChanged)return {result:await opts.sendPlain(),keypadVia:"omit"};
  try{await opts.editKeypad();}
  catch(editError){return {result:await opts.sendWithNewKeypad(),keypadVia:"new-fallback",editError};}
  return {result:await opts.sendPlain(),keypadVia:"edit"};
}

// --- Rubika fixed numeric keypad (booking/order steps) ---
// Even a successful editChatKeypad makes the Rubika client hide/show the
// keypad (verified on device 2027-01-01), so step menus must not change
// the keypad at all: one fixed numeric reply keypad for every step,
// options numbered in the message text, digit tap mapped back to the
// option label. Only entering/leaving the flow (and the phone step,
// where AskMyPhoneNumber must be on the chat keypad) changes it once.
export const RUBIKA_NUMERIC_KEYPAD:KeypadButtonLike[][]=[
  [{text:"۱"},{text:"۲"},{text:"۳"}],
  [{text:"۴"},{text:"۵"},{text:"۶"}],
  [{text:"۷"},{text:"۸"},{text:"۹"}],
  [{text:"↩️ بازگشت"},{text:"🏠 منوی اصلی"}],
];
export const RUBIKA_NEXT_PAGE_LABEL="صفحه بعد ➡️";
const RUBIKA_NAV_LABEL=/^(↩️\s*)?(بازگشت|برگشت|قبلی)$|^(🏠\s*)?منوی اصلی$/;
const faDigit=(n:number)=>String(n).replace(/\d/g,d=>"۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
export function rubikaDigitChoice(text:string):number|null{
  const t=String(text||"").trim().replace(/[۰-۹]/g,d=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g,d=>String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  return /^[1-9]$/.test(t)?Number(t):null;
}
export type RubikaNumericState={answer:string;options:string[];page:number};
// Quantity steps offer digit labels (۱/۲/۳/۵): numbering them would map a
// typed quantity to the wrong label, so those steps keep free numeric
// input on the same fixed keypad and store no mapping.
export function rubikaNumericFreeInput(options:string[]):boolean{
  const labels=options.map(String).filter(l=>l&&!RUBIKA_NAV_LABEL.test(l.trim()));
  const digits=labels.filter(l=>rubikaDigitChoice(l)!==null);
  return digits.length>=3&&digits.length*2>=labels.length;
}
export function rubikaNumberedOptions(answer:string,options:string[],page=0):{text:string;options:string[];page:number;shown:string[];hasMore:boolean;freeInput:boolean}{
  const labels=Array.from(new Set(options.map(String).map(l=>l.trim()).filter(l=>l&&!RUBIKA_NAV_LABEL.test(l))));
  if(rubikaNumericFreeInput(labels)){
    return {text:answer+"\n\nتعداد را با دکمه‌های عددی پایین بفرست.",options:[],page:0,shown:[],hasMore:false,freeInput:true};
  }
  const pages=labels.length<=9?1:Math.ceil(labels.length/8);
  const safePage=Math.min(Math.max(0,page|0),pages-1);
  const offset=labels.length<=9?0:safePage*8;
  const shown=labels.slice(offset,offset+(labels.length<=9?9:8));
  const hasMore=offset+shown.length<labels.length;
  const lines=shown.map((label,i)=>faDigit(i+1)+". "+label);
  if(hasMore)lines.push(faDigit(shown.length+1)+". "+RUBIKA_NEXT_PAGE_LABEL);
  const text=lines.length?answer+"\n\n"+lines.join("\n")+"\n\nشماره گزینه را از صفحه‌کلید پایین بزن.":answer;
  return {text,options:labels,page:safePage,shown,hasMore,freeInput:false};
}
export function resolveRubikaNumericChoice(text:string,state:unknown):{label:string}|{nextPage:number}|null{
  const digit=rubikaDigitChoice(text);
  if(!digit||!state||typeof state!=="object")return null;
  const stored=state as RubikaNumericState;
  if(!Array.isArray(stored.options)||!stored.options.length)return null;
  const page=rubikaNumberedOptions("",stored.options,Number(stored.page)||0);
  if(digit<=page.shown.length)return {label:page.shown[digit-1]};
  if(page.hasMore&&digit===page.shown.length+1)return {nextPage:page.page+1};
  return null;
}
export function rubikaKeypadCommitted(scope:string,chatId:string,signature:string){
  if(rubikaKeypadSent.size>2000)rubikaKeypadSent.clear();
  rubikaKeypadSent.set(scope+":"+chatId,signature);
}
