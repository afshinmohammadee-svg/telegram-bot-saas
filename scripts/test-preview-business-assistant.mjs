import assert from "node:assert/strict";
const baseUrl=process.env.PREVIEW_BASE_URL,email=process.env.PREVIEW_OWNER_EMAIL,password=process.env.PREVIEW_OWNER_PASSWORD;
if(!baseUrl||!email||!password)throw new Error("Set PREVIEW_BASE_URL, PREVIEW_OWNER_EMAIL and PREVIEW_OWNER_PASSWORD.");
const base=new URL(baseUrl);
if(base.protocol!=="https:"||!base.hostname.includes("cloudflare-preview")||!base.hostname.endsWith(".workers.dev"))throw new Error("Safety check: tests must target the Cloudflare Preview Worker.");
const login=await fetch(new URL("/api/auth/sign-in/email",base),{method:"POST",headers:{"content-type":"application/json",origin:base.origin},body:JSON.stringify({email,password,rememberMe:true})});
const loginBody=await login.json().catch(()=>({}));
assert.equal(login.status,200,"Owner sign-in failed: HTTP "+login.status+" "+JSON.stringify(loginBody));
const setCookies=typeof login.headers.getSetCookie==="function"?login.headers.getSetCookie():[login.headers.get("set-cookie")].filter(Boolean);
const cookie=setCookies.flatMap(value=>value.split(/,(?=\s*[^;,\s]+=)/g)).map(value=>value.split(";")[0].trim()).filter(Boolean).join("; ");
assert.ok(cookie,"Owner session cookie was not returned.");
async function testApi(body){const response=await fetch(new URL("/api/ai/test",base),{method:"POST",headers:{"content-type":"application/json",cookie,origin:base.origin},body:JSON.stringify(body)});const result=await response.json().catch(()=>({}));assert.equal(response.status,200,"AI test endpoint failed: HTTP "+response.status+" "+JSON.stringify(result));return result}
const aiSettingsResponse=await fetch(new URL("/api/ai/settings",base),{headers:{cookie,origin:base.origin}});
const aiSettings=await aiSettingsResponse.json().catch(()=>({}));
assert.equal(aiSettingsResponse.status,200,"AI settings read failed: HTTP "+aiSettingsResponse.status+" "+JSON.stringify(aiSettings));
assert.ok(["handoff","safe_reply"].includes(aiSettings.settings?.fallback_behavior),"AI fallback behavior must be returned from persisted settings.");
assert.ok(Number.isFinite(Number(aiSettings.settings?.confidence_threshold)),"AI confidence threshold must be returned from persisted settings.");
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
const catalog=suite.diagnostics.actualCatalog||[],records=suite.diagnostics.actualIndustryRecords||[],menu=suite.diagnostics.actualMenuItems||[];
const activeRows=rows=>rows.filter(x=>x&&x.available!==false&&x.enabled!==false&&String(x.name||x.title||"").trim());
let expectedRows;
if(actual.industry==="restaurant"&&activeRows(records).length)expectedRows=activeRows(records);
else if(actual.industry==="restaurant"&&activeRows(menu).length)expectedRows=activeRows(menu);
else if(activeRows(catalog.filter(x=>x.type==="service")).length)expectedRows=activeRows(catalog.filter(x=>x.type==="service"));
else if((actual.industry==="insurance"||actual.industry==="general")&&activeRows(catalog.filter(x=>x.type!=="service")).length)expectedRows=activeRows(catalog.filter(x=>x.type!=="service"));
else if(actual.industry==="shop"&&activeRows(catalog.filter(x=>x.type!=="service")).length)expectedRows=activeRows(catalog.filter(x=>x.type!=="service"));
else expectedRows=activeRows(records);
for(const item of expectedRows){const name=String(item.name||item.title);assert.ok(industryReply.answer.includes(name),"Industry list omitted saved "+actual.industry+" record: "+name);}
for(const item of expectedRows){for(const key of ["price","deposit","rent"]){const value=String(item[key]??"").trim();if(value)assert.ok(industryReply.answer.includes(value),"Industry list omitted saved "+key+" for "+(item.name||item.title));}}
console.log(JSON.stringify({message:"Preview Business Assistant tests passed.",diagnostics:suite.diagnostics,actualListAnswer:list.answer,industryPrompt,industryReply:industryReply.answer,expectedIndustryRecords:expectedRows.map(x=>x.name||x.title)},null,2));
