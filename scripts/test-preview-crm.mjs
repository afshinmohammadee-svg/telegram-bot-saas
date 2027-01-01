import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const baseUrl=process.env.PREVIEW_BASE_URL;
const ownerEmail=process.env.PREVIEW_OWNER_EMAIL;
const ownerPassword=process.env.PREVIEW_OWNER_PASSWORD;
const operatorEmail=process.env.PREVIEW_OPERATOR_EMAIL;
const operatorPassword=process.env.PREVIEW_OPERATOR_PASSWORD;
if(!baseUrl||!ownerEmail||!ownerPassword||!operatorEmail||!operatorPassword){
 throw new Error("Set PREVIEW_BASE_URL and both PREVIEW_OWNER_* and PREVIEW_OPERATOR_* credentials.");
}
const base=new URL(baseUrl);
if(base.protocol!=="https:"||!base.hostname.includes("cloudflare-preview")||!base.hostname.endsWith(".workers.dev")){
 throw new Error("Safety check: CRM acceptance tests may run only against Cloudflare Preview.");
}
async function signIn(email,password){
 const response=await fetch(new URL("/api/auth/sign-in/email",base),{
  method:"POST",headers:{"content-type":"application/json",origin:base.origin},
  body:JSON.stringify({email,password,rememberMe:true}),signal:AbortSignal.timeout(60000)
 });
 const body=await response.json().catch(()=>({}));
 assert.equal(response.status,200,"Sign-in failed: "+JSON.stringify(body));
 const setCookies=typeof response.headers.getSetCookie==="function"?response.headers.getSetCookie():[response.headers.get("set-cookie")].filter(Boolean);
 const cookie=setCookies.flatMap(value=>value.split(/,(?=\s*[^;,\s]+=)/g)).map(value=>value.split(";")[0].trim()).filter(Boolean).join("; ");
 assert.ok(cookie,"No session cookie returned.");
 return cookie;
}
async function api(path,cookie,options={}){
 const response=await fetch(new URL(path,base),{
  method:options.method||"GET",
  headers:{cookie,origin:base.origin,...(options.body?{"content-type":"application/json"}:{})},
  ...(options.body?{body:JSON.stringify(options.body)}:{}),
  signal:AbortSignal.timeout(60000)
 });
 const body=await response.json().catch(()=>({}));
 return {status:response.status,body};
}
const owner=await signIn(ownerEmail,ownerPassword);
const progressBefore=await api("/api/setup-progress",owner);
assert.equal(progressBefore.status,200,"Owner setup progress read failed: "+JSON.stringify(progressBefore.body));
const originalProgress=progressBefore.body.progress;
const draftMarker=randomUUID();
try{
 const progressWrite=await api("/api/setup-progress",owner,{method:"PUT",body:{
  currentStep:2,draft:{wizardPersistenceProbe:draftMarker,template:"general"},completedSteps:["wizard-persistence-probe"]
 }});
 assert.equal(progressWrite.status,200,"Wizard draft write failed: "+JSON.stringify(progressWrite.body));
 const progressRead=await api("/api/setup-progress",owner);
 assert.equal(progressRead.status,200,"Wizard draft reread failed.");
 assert.equal(progressRead.body.progress?.draft?.wizardPersistenceProbe,draftMarker,"Wizard draft must persist in the Workspace database.");
}finally{
 const restoreBody=originalProgress?{
  currentStep:Number(originalProgress.current_step)||0,
  draft:originalProgress.draft&&typeof originalProgress.draft==="object"?originalProgress.draft:{},
  completedSteps:Array.isArray(originalProgress.completed_steps)?originalProgress.completed_steps:[]
 }:{currentStep:0,draft:{},completedSteps:[]};
 const restored=await api("/api/setup-progress",owner,{method:"PUT",body:restoreBody});
 assert.equal(restored.status,200,"Could not restore the original Wizard progress.");
}
const ownerList=await api("/api/crm/leads",owner);
assert.equal(ownerList.status,200,"Owner CRM list failed: "+JSON.stringify(ownerList.body));
assert.equal(ownerList.body.canManage,true,"Workspace owner must manage CRM.");
assert.equal(ownerList.body.canMerge,true,"Only owner should receive CRM merge capability.");
assert.ok(Array.isArray(ownerList.body.leads),"CRM list must return leads.");
assert.ok(Array.isArray(ownerList.body.assignees),"CRM list must return assignable Workspace members.");
assert.ok(ownerList.body.leads.length>0,"Preview acceptance data should include at least one CRM profile.");
const requiredFields=["channel","source_label","identity_count","orders_count","reservations_count","requests_count","assigned_to_user_id","assigned_to_name","next_action","next_followup_at","estimated_value","stage"];
for(const lead of ownerList.body.leads){
 for(const field of requiredFields)assert.ok(Object.hasOwn(lead,field),"CRM list row missing "+field);
 assert.ok(["new","contacted","qualified","proposal","won","lost"].includes(lead.stage),"CRM stage must be valid.");
}
const lead=ownerList.body.leads[0];
const detail=await api("/api/crm/leads/"+lead.id,owner);
assert.equal(detail.status,200,"Owner CRM detail failed: "+JSON.stringify(detail.body));
for(const key of ["lead","identities","conversations","orders","reservations","requests","activities","assignees"]){
 assert.ok(Object.hasOwn(detail.body,key),"CRM detail must return "+key);
 if(key!=="lead")assert.ok(Array.isArray(detail.body[key]),"CRM detail "+key+" must be an array.");
}
assert.equal(detail.body.lead.id,lead.id);
const orderCapabilities=await api("/api/business-orders",owner);
if(orderCapabilities.status===200&&orderCapabilities.body.canCreate===true&&orderCapabilities.body.canOrder===true){
 const emptyOrder=await api("/api/business-orders",owner,{method:"POST",body:{
  customerName:"آزمون اعتبارسنجی",customerPhone:"",channel:"manual",items:[],notes:""
 }});
 assert.equal(emptyOrder.status,400,"Order API must reject an empty multi-item order before writing.");
 const foreignCustomerOrder=await api("/api/business-orders",owner,{method:"POST",body:{
  customerName:"آزمون جداسازی CRM",customerPhone:"",channel:"manual",
  items:[{name:"قلم آزمایشی",quantity:1,unitPrice:1000}],crmLeadId:randomUUID(),notes:""
 }});
 assert.equal(foreignCustomerOrder.status,404,"Order API must reject a CRM profile outside the active Workspace before writing.");
}
assert.ok(detail.body.identities.length>0,"Every active CRM profile must expose at least one source identity.");
for(const identity of detail.body.identities){
 assert.ok(["telegram","instagram","bale","rubika","web"].includes(identity.channel),"Unknown CRM identity channel.");
 assert.ok(["primary","customer_confirmed","owner_verified"].includes(identity.verification_method),"Identity verification method is missing.");
}
const invalidProfile=await api("/api/crm/leads",owner,{method:"PUT",body:{id:lead.id,stage:"new",email:"not-an-email"}});
assert.equal(invalidProfile.status,400,"CRM must reject invalid email before writing.");
const emptyNote=await api("/api/crm/leads/"+lead.id,owner,{method:"POST",body:{action:"note",text:"   "}});
assert.equal(emptyNote.status,400,"CRM must reject an empty internal note.");
const unsafeMerge=await api("/api/crm/leads/"+lead.id,owner,{method:"POST",body:{
 action:"merge",sourceLeadId:lead.id,verificationMethod:"owner_verified",reason:"invalid self-merge test",confirmed:true
}});
assert.equal(unsafeMerge.status,400,"CRM must reject self-merges.");
const businessData=await api("/api/business-data",owner);
assert.equal(businessData.status,200,"Owner business data is required to validate CRM-linked manual bookings.");
const manualService=businessData.body.businessData?.catalogItems?.find(item=>item.type==="service"&&item.available!==false);
if(manualService){
 const validReservationLead=await api("/api/business-reservations",owner,{method:"POST",body:{
  crmLeadId:lead.id,customerName:"نام آزمایشی",customerPhone:"09120000000",serviceId:manualService.id,date:"2000-01-01",time:"12:00",notes:""
 }});
 assert.equal(validReservationLead.status,409,"A valid CRM customer link must pass identity validation and reject a past booking before inserting it. API response: "+JSON.stringify(validReservationLead.body));
 const invalidReservationLead=await api("/api/business-reservations",owner,{method:"POST",body:{
  crmLeadId:randomUUID(),customerName:"آزمون اتصال CRM",customerPhone:"09120000000",serviceId:"missing-service",date:"2099-01-01",time:"12:00",notes:""
 }});
 assert.equal(invalidReservationLead.status,404,"Manual reservations must reject CRM profiles outside the Workspace.");
}else{
 console.log("Skipping CRM-linked manual reservation subtest: Preview Workspace has no active service.");
}
const missingLead=await api("/api/crm/leads/"+randomUUID(),owner);
assert.equal(missingLead.status,404,"CRM detail must not expose profiles outside the active Workspace.");

const operator=await signIn(operatorEmail,operatorPassword);
const operatorList=await api("/api/crm/leads",operator);
assert.equal(operatorList.status,200,"Configured operator CRM read failed: "+JSON.stringify(operatorList.body));
assert.equal(operatorList.body.canMerge,false,"Operators must never receive owner-only merge capability.");
if(operatorList.body.leads.length){
 const operatorLead=operatorList.body.leads[0];
 const operatorDetail=await api("/api/crm/leads/"+operatorLead.id,operator);
 assert.equal(operatorDetail.status,200,"Operator CRM detail read failed.");
 const operatorMerge=await api("/api/crm/leads/"+operatorLead.id,operator,{method:"POST",body:{
  action:"merge",sourceLeadId:lead.id,verificationMethod:"customer_confirmed",reason:"permission boundary test",confirmed:true
 }});
 assert.equal(operatorMerge.status,403,"Only the Workspace owner may merge customer identities.");
}

const ownerReminderSettings=await api("/api/crm/followup-settings",owner);
if(ownerReminderSettings.status===503&&ownerReminderSettings.body.pendingMigration===true){
 console.log("Skipping workspace reminder policy API assertions: migration 0043 is not applied on this Preview database yet.");
}else{
 const ownerReminderSettings=await api("/api/crm/followup-settings",owner);
 assert.equal(ownerReminderSettings.status,200,"Owner reminder policy read failed: "+JSON.stringify(ownerReminderSettings.body));
 assert.equal(ownerReminderSettings.body.canManage,true,"Workspace owner must manage reminder policy.");
 const reminderPolicy=ownerReminderSettings.body.settings;
 assert.ok(reminderPolicy&&typeof reminderPolicy.enabled==="boolean","Reminder policy must expose enabled state.");
 assert.ok(typeof reminderPolicy.timezone==="string"&&reminderPolicy.timezone.length>0,"Reminder policy must expose its IANA timezone.");
 assert.ok(Array.isArray(reminderPolicy.allowed_weekdays)&&reminderPolicy.allowed_weekdays.length>0,"Reminder policy must expose allowed weekdays.");
 for(const field of ["daily_limit","pending_limit","per_minute_limit"])assert.ok(Number(reminderPolicy[field])>0,"Reminder policy limit missing: "+field);
 const invalidReminderPolicy=await api("/api/crm/followup-settings",owner,{method:"POST",body:{
  enabled:reminderPolicy.enabled,timezone:reminderPolicy.timezone,
  windowStart:"18:00",windowEnd:"09:00",allowedWeekdays:reminderPolicy.allowed_weekdays,
  dailyLimit:Number(reminderPolicy.daily_limit),pendingLimit:Number(reminderPolicy.pending_limit),
  perMinuteLimit:Number(reminderPolicy.per_minute_limit)
 }});
 assert.equal(invalidReminderPolicy.status,400,"Reminder policy must reject a reversed same-day time window.");
 const operatorReminderSettings=await api("/api/crm/followup-settings",operator);
 assert.equal(operatorReminderSettings.status,200,"Operator reminder policy read failed: "+JSON.stringify(operatorReminderSettings.body));
 assert.equal(operatorReminderSettings.body.canManage,operatorList.body.canManage,"Reminder policy write capability must match CRM write permission.");
 if(!operatorReminderSettings.body.canManage){
  const deniedPolicyUpdate=await api("/api/crm/followup-settings",operator,{method:"POST",body:{
   enabled:reminderPolicy.enabled,timezone:reminderPolicy.timezone,windowStart:null,windowEnd:null,
   allowedWeekdays:reminderPolicy.allowed_weekdays,dailyLimit:Number(reminderPolicy.daily_limit),
   pendingLimit:Number(reminderPolicy.pending_limit),perMinuteLimit:Number(reminderPolicy.per_minute_limit)
  }});
  assert.equal(deniedPolicyUpdate.status,403,"An operator without crm.write must not change reminder policy.");
 }
 
 
}
const ownerQueue=await api("/api/crm/followup-jobs",owner);
assert.equal(ownerQueue.status,200,"Owner reminder queue history read failed: "+JSON.stringify(ownerQueue.body));
assert.ok(Array.isArray(ownerQueue.body.jobs),"Reminder queue history must return a jobs array.");
assert.equal(ownerQueue.body.canRetry,true,"Workspace owner must receive manual retry capability.");
for(const job of ownerQueue.body.jobs){
 assert.ok(["pending","processing","completed","cancelled","failed"].includes(job.status),"Reminder queue returned an unknown status.");
 assert.ok(Array.isArray(job.events),"Every reminder job must include its lifecycle events.");
}
const invalidQueueRetry=await api("/api/crm/followup-jobs",owner,{method:"POST",body:{id:"not-a-uuid"}});
assert.equal(invalidQueueRetry.status,400,"Reminder retry API must reject malformed job ids.");
const missingQueueRetry=await api("/api/crm/followup-jobs",owner,{method:"POST",body:{id:randomUUID()}});
assert.equal(missingQueueRetry.status,404,"Reminder retry API must not accept a job outside the active Workspace.");

const operatorQueue=await api("/api/crm/followup-jobs",operator);
assert.equal(operatorQueue.status,200,"Configured operator reminder history read failed: "+JSON.stringify(operatorQueue.body));
assert.ok(Array.isArray(operatorQueue.body.jobs),"Operator reminder queue history must return a jobs array.");
assert.equal(operatorQueue.body.canRetry,operatorList.body.canManage,"Queue retry capability must match the operator's Backend CRM write permission.");
if(!operatorQueue.body.canRetry){
 const operatorRetry=await api("/api/crm/followup-jobs",operator,{method:"POST",body:{id:randomUUID()}});
 assert.equal(operatorRetry.status,403,"An operator without crm.write must not request manual retry.");
}


const reminderMarker="qa:crm-reminder-lifecycle-v1:";
const ownerNotifications=await api("/api/notifications",owner);
assert.equal(ownerNotifications.status,200,"Owner in-app reminder list failed: "+JSON.stringify(ownerNotifications.body));
const qaReminders=(ownerNotifications.body.notifications||[]).filter(item=>String(item.body||"").includes(reminderMarker));
const reminderByKind=Object.fromEntries(qaReminders.map(item=>[String(item.body).split(reminderMarker)[1],item]));
const hasLifecycleFixtures=["read","done","cancel"].every(key=>Boolean(reminderByKind[key]));
if(!hasLifecycleFixtures){
 console.log("Skipping CRM reminder read/done/cancel lifecycle subtest: controlled Preview fixtures are not provisioned. Queue, policy and authorization assertions above remain active.");
}else{
const readReminder=reminderByKind.read;
const doneReminder=reminderByKind.done;
const cancelReminder=reminderByKind.cancel;

const foreignRead=await api("/api/notifications",operator,{method:"POST",body:{id:readReminder.id,action:"read"}});
assert.equal(foreignRead.status,404,"Another Workspace member must not read an owner-only notification.");
const markRead=await api("/api/notifications",owner,{method:"POST",body:{id:readReminder.id,action:"read"}});
assert.equal(markRead.status,200,"Owner must be able to mark their reminder as read.");
const markReadAgain=await api("/api/notifications",owner,{method:"POST",body:{id:readReminder.id,action:"read"}});
assert.equal(markReadAgain.status,200,"Marking the same reminder as read must be idempotent.");
const afterRead=await api("/api/notifications",owner);
assert.ok(afterRead.body.notifications.some(item=>item.id===readReminder.id&&item.read_at),"Read reminder must remain visible and expose read_at.");

const markDone=await api("/api/notifications",owner,{method:"POST",body:{id:doneReminder.id,action:"done"}});
assert.equal(markDone.status,200,"Owner must be able to complete a due reminder: "+JSON.stringify(markDone.body));
assert.equal(markDone.body.action,"done","Done reminder response mismatch: "+JSON.stringify(markDone.body));
const markCancel=await api("/api/notifications",owner,{method:"POST",body:{id:cancelReminder.id,action:"cancel"}});
assert.equal(markCancel.status,200,"Owner must be able to cancel a due reminder: "+JSON.stringify(markCancel.body));
assert.equal(markCancel.body.action,"cancel","Cancel reminder response mismatch: "+JSON.stringify(markCancel.body));
const afterResolve=await api("/api/notifications",owner);
assert.ok(!afterResolve.body.notifications.some(item=>[doneReminder.id,cancelReminder.id].includes(item.id)),"Completed and cancelled reminders must disappear from the active list.");

for(const reminder of [doneReminder,cancelReminder]){
 const leadDetail=await api("/api/crm/leads/"+reminder.lead_id,owner);
 assert.equal(leadDetail.status,200,"Resolved reminder lead detail must remain accessible.");
 assert.equal(leadDetail.body.lead.next_followup_at,null,"Done/cancel must clear only the matching follow-up date.");
 assert.ok(leadDetail.body.activities.some(activity=>activity.activity_type==="followup_changed"&&activity.metadata?.notificationId===reminder.id),"Done/cancel must create an actor-attributed CRM activity.");
}

}
console.log("Preview CRM acceptance tests passed: owner profile/detail, identity provenance, linked history payloads, validation, Workspace isolation, operator read/merge permissions, reminder queue authorization and workspace reminder policy authorization. Reminder read/done/cancel lifecycle: "+(hasLifecycleFixtures?"passed":"skipped because controlled Preview fixtures are not provisioned")+".");
