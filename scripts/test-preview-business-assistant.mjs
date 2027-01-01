import assert from "node:assert/strict";
const baseUrl=process.env.PREVIEW_BASE_URL,email=process.env.PREVIEW_OWNER_EMAIL,password=process.env.PREVIEW_OWNER_PASSWORD;
if(!baseUrl||!email||!password)throw new Error("Set PREVIEW_BASE_URL, PREVIEW_OWNER_EMAIL and PREVIEW_OWNER_PASSWORD.");
const base=new URL(baseUrl);
if(base.protocol!=="https:"||!base.hostname.includes("cloudflare-preview")||!base.hostname.endsWith(".workers.dev"))throw new Error("Safety check: tests must target the Cloudflare Preview Worker.");
async function getWithTransientRetry(url,options){let response;for(let attempt=0;attempt<4;attempt++){response=await fetch(url,options);if(![502,503,504].includes(response.status)||attempt===3)return response;await new Promise(resolve=>setTimeout(resolve,500*(attempt+1)));}return response;}
const login=await fetch(new URL("/api/auth/sign-in/email",base),{method:"POST",headers:{"content-type":"application/json",origin:base.origin},body:JSON.stringify({email,password,rememberMe:true})});
const loginBody=await login.json().catch(()=>({}));
assert.equal(login.status,200,"Owner sign-in failed: HTTP "+login.status+" "+JSON.stringify(loginBody));
const setCookies=typeof login.headers.getSetCookie==="function"?login.headers.getSetCookie():[login.headers.get("set-cookie")].filter(Boolean);
const cookie=setCookies.flatMap(value=>value.split(/,(?=\s*[^;,\s]+=)/g)).map(value=>value.split(";")[0].trim()).filter(Boolean).join("; ");
assert.ok(cookie,"Owner session cookie was not returned.");
const workspaceResponse=await getWithTransientRetry(new URL("/api/workspaces",base),{headers:{cookie,origin:base.origin}});
const workspaceBody=await workspaceResponse.json().catch(()=>({}));
assert.equal(workspaceResponse.status,200,"Owner workspace selector API failed: HTTP "+workspaceResponse.status+" "+JSON.stringify(workspaceBody));
const workspaces=workspaceBody.workspaces||[];
const ownerWorkspace=workspaces.find(workspace=>workspace.has_bot&&workspace.is_owner&&workspace.template_key==="beauty")
  ||workspaces.find(workspace=>workspace.has_bot&&workspace.is_owner)
  ||workspaces.find(workspace=>workspace.has_bot);
assert.ok(ownerWorkspace?.id,"Preview owner has no accessible workspace with a bot: "+JSON.stringify(workspaces));
const workspaceCookie=cookie+"; hirapp_workspace="+ownerWorkspace.id;
async function testApi(body){const response=await fetch(new URL("/api/ai/test",base),{method:"POST",headers:{"content-type":"application/json",cookie:workspaceCookie,origin:base.origin,"x-preview-test-no-notifications":"1","x-preview-test-ai-quota-bypass":"1"},body:JSON.stringify(body)});const result=await response.json().catch(()=>({}));assert.equal(response.status,200,"AI test endpoint failed: HTTP "+response.status+" "+JSON.stringify(result));return result}
const aiSettingsResponse=await getWithTransientRetry(new URL("/api/ai/settings",base),{headers:{cookie:workspaceCookie,origin:base.origin}});
const aiSettings=await aiSettingsResponse.json().catch(()=>({}));
assert.equal(aiSettingsResponse.status,200,"AI settings read failed: HTTP "+aiSettingsResponse.status+" "+JSON.stringify(aiSettings));
assert.ok(["handoff","safe_reply"].includes(aiSettings.settings?.fallback_behavior),"AI fallback behavior must be returned from persisted settings.");
assert.ok(Number.isFinite(Number(aiSettings.settings?.confidence_threshold)),"AI confidence threshold must be returned from persisted settings.");
assert.ok(aiSettings.limits&&typeof aiSettings.limits==="object","Configured plan AI limits are missing.");
assert.ok(aiSettings.quotaUsage&&Number.isFinite(Number(aiSettings.quotaUsage.daily_requests))&&Number.isFinite(Number(aiSettings.quotaUsage.monthly_requests))&&Number.isFinite(Number(aiSettings.quotaUsage.requests_last_minute)),"Current AI quota usage counters are missing.");
for(const key of ["daily","monthly","perMinute","inputCharacters","outputCharacters"])assert.ok(aiSettings.limits[key]===null||Number.isFinite(Number(aiSettings.limits[key])),"Invalid configured AI limit: "+key);
const suite=await testApi({prompt:"اجرای تست سلامت داده‌های کسب‌وکار",selfTest:true});
assert.ok(suite.diagnostics,"Self-test diagnostics are missing.");
assert.equal(suite.diagnostics.failed,0,"Business Assistant self-tests failed: "+JSON.stringify(suite.diagnostics.checks.filter(x=>!x.passed)));
assert.ok(suite.diagnostics.total>=14,"Expected industry fixtures, catalog rules and actual workspace checks.");
const actual=suite.diagnostics.workspace,list=await testApi({prompt:"لیست محصولات رو بده"}),active=Number(actual.activeProducts||0);
if(active===0)assert.match(list.answer,/محصول فعالی|فهرست ثبت‌شده|اطلاعات ثبت‌شده/);
else for(const item of suite.diagnostics.actualCatalog||[])if(item.type!=="service"&&item.available!==false&&item.name)assert.ok(list.answer.includes(item.name),"Active catalog item missing from list: "+item.name);
const industryPrompts={insurance:"فهرست بیمه‌ها رو بده",realestate:"لیست فایل‌های ملکی رو بده",beauty:"لیست خدمات رو بده",shop:"لیست محصولات رو بده",clinic:"لیست خدمات رو بده",education:"لیست دوره‌ها رو بده",restaurant:"لیست غذاها رو بده",general:"لیست خدمات رو بده"};
const industryPrompt=industryPrompts[actual.industry]||industryPrompts.general;
const industryReply=await testApi({prompt:industryPrompt});
const liveModel=await testApi({prompt:"سلام",model:"@cf/meta/llama-3.3-70b-instruct-fp8-fast"});
assert.equal(liveModel.modelCalled,true,"A real Workers AI inference was not executed: "+JSON.stringify(liveModel));
assert.equal(liveModel.decision,"answer","Live model did not return an answer decision.");
assert.ok(String(liveModel.answer||"").trim().length>0,"Live Workers AI response is empty.");
assert.equal(liveModel.usageReported,true,"Workers AI did not return token usage; cost cannot be measured.");
assert.ok(Number.isFinite(Number(liveModel.estimatedCostUsd))&&Number(liveModel.estimatedCostUsd)>0,"Exact-model cost estimate is missing or zero.");
const unknownReply=await testApi({prompt:"پروتکل آندرومدا ZQ9137 برای انتقال به سیاره زحل چیست؟",model:"@cf/meta/llama-3.3-70b-instruct-fp8-fast"});
assert.equal(unknownReply.modelCalled,false,"Unknown question should not trigger an unsupported model answer.");
assert.ok(["handoff","safe_reply"].includes(unknownReply.decision),"Unknown question did not use the configured safe fallback.");
const refreshedUsageResponse=await getWithTransientRetry(new URL("/api/ai/settings",base),{headers:{cookie:workspaceCookie,origin:base.origin}});
const refreshedUsage=await refreshedUsageResponse.json().catch(()=>({}));
assert.equal(refreshedUsageResponse.status,200,"AI usage refresh failed.");
assert.ok(Number(refreshedUsage.usage?.priced_model_requests)>=1,"The live model call was not included in priced usage.");
assert.ok(Number(refreshedUsage.usage?.estimated_cost_usd)>0,"Seven-day estimated AI cost was not updated.");
assert.ok(Number.isFinite(Number(refreshedUsage.usage?.unpriced_model_requests)),"Unpriced model usage counter is missing.");
const catalog=suite.diagnostics.actualCatalog||[],records=suite.diagnostics.actualIndustryRecords||[],menu=suite.diagnostics.actualMenuItems||[];
const activeRows=rows=>rows.filter(x=>{if(!x||String(x.id||"").startsWith("qa-manual-")||x.available===false||x.enabled===false)return false;const name=String(x.name||x.title||"").trim();return Boolean(name)&&!/^qa(?:[-_\s]|$)/i.test(name);});
let expectedRows;
if(actual.industry==="restaurant"&&activeRows(records).length)expectedRows=activeRows(records);
else if(actual.industry==="restaurant"&&activeRows(menu).length)expectedRows=activeRows(menu);
else if(activeRows(catalog.filter(x=>x.type==="service")).length)expectedRows=activeRows(catalog.filter(x=>x.type==="service"));
else if((actual.industry==="insurance"||actual.industry==="general")&&activeRows(catalog.filter(x=>x.type!=="service")).length)expectedRows=activeRows(catalog.filter(x=>x.type!=="service"));
else if(actual.industry==="shop"&&activeRows(catalog.filter(x=>x.type!=="service")).length)expectedRows=activeRows(catalog.filter(x=>x.type!=="service"));
else expectedRows=activeRows(records);
for(const item of expectedRows){const name=String(item.name||item.title);assert.ok(industryReply.answer.includes(name),"Industry list omitted saved "+actual.industry+" record: "+name);}
for(const item of expectedRows){for(const key of ["price","deposit","rent"]){const value=String(item[key]??"").trim();if(value)assert.ok(industryReply.answer.includes(value),"Industry list omitted saved "+key+" for "+(item.name||item.title));}}
console.log(JSON.stringify({message:"Preview Business Assistant tests passed, including live Workers AI, no-guess fallback and token-cost accounting.",diagnostics:suite.diagnostics,actualListAnswer:list.answer,industryPrompt,industryReply:industryReply.answer,liveModel:{model:liveModel.model,answer:liveModel.answer,usageReported:liveModel.usageReported,estimatedCostUsd:liveModel.estimatedCostUsd},unknownFallback:{decision:unknownReply.decision,confidence:unknownReply.confidence},usage:refreshedUsage.usage,expectedIndustryRecords:expectedRows.map(x=>x.name||x.title)},null,2));
