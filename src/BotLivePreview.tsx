import {useEffect,useMemo,useRef,useState} from "react";
import AsyncButton from "./components/AsyncButton";
import {Bot,ChevronLeft,Home,RotateCcw,Send} from "lucide-react";

type PreviewEntry={id:string,title:string,actionType:string,description?:string};
const faPrice=(value:any)=>{const digits=String(value??"").replace(/[۰-۹٠-٩]/g,d=>String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)>=0?"۰۱۲۳۴۵۶۷۸۹".indexOf(d):"٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[^0-9]/g,"");return digits?Number(digits).toLocaleString("fa-IR")+" تومان":""};

export default function BotLivePreview({data}:{data:any}){
 const [path,setPath]=useState<string[]>([]);
 const [messages,setMessages]=useState<{id:number,kind:"bot"|"user",text:string,image?:string}[]>([]);
 const messagesRef=useRef<HTMLDivElement|null>(null);
 const business=data?.businessInfo||{};
 const items=Array.isArray(data?.catalogItems)?data.catalogItems:[];
 const categories=Array.isArray(data?.catalogCategories)?data.catalogCategories:[];
 const manual=Array.isArray(data?.menuItems)?data.menuItems:[];
 const title=String(business.name||"دستیار کسب‌وکار").trim();
 const greeting=String(data?.previewGreeting||business.intro||"سلام! خوش اومدی. چطور می‌تونم کمکت کنم؟").trim();
 const entries=useMemo<PreviewEntry[]>(()=>{
  const parentIdFor=(item:any)=>item.parentId||manual.find((parent:any)=>parent.title===item.parent)?.id||"";
  const roots:PreviewEntry[]=manual.filter((item:any)=>item.enabled!==false&&!parentIdFor(item)&&String(item.title||"").trim()).sort((a:any,b:any)=>(Number(a.sortOrder)||0)-(Number(b.sortOrder)||0)).map((item:any)=>({id:String(item.id),title:String(item.title),actionType:String(item.actionType||"custom_message"),description:String(item.description||"")}));
  const add=(id:string,label:string,actionType:string)=>{if(!roots.some((entry:PreviewEntry)=>entry.title.trim().toLocaleLowerCase()===label.toLocaleLowerCase()))roots.push({id,title:label,actionType,description:""})};
  const products=items.filter((item:any)=>item.type!=="service"&&item.available!==false&&String(item.name||"").trim()&&categories.find((category:any)=>category.id===item.categoryId||category.name===item.category)?.enabled!==false);
  const services=items.filter((item:any)=>item.type==="service"&&item.available!==false&&String(item.name||"").trim());
  const records=Array.isArray(data?.verticalModule?.records)?data.verticalModule.records:[];
  const template=String(data?.verticalModuleType||"general");
  if(products.length)add("system:catalog",template==="restaurant"?"مشاهده منو":template==="shop"?"مشاهده محصولات":"معرفی محصولات","catalog");
  const recordLabels:Record<string,string>={insurance:"طرح‌ها و خدمات بیمه‌ای",realestate:"فایل‌های املاک",education:"دوره‌های آموزشی",shop:"فهرست کالاها",beauty:"خدمات زیبایی",clinic:"خدمات پزشکی",restaurant:"منوی غذا",general:"خدمات و اطلاعات"};
  if((records.length||services.length)&&(template!=="shop"||(!products.length&&services.length)))add("system:industry","نمایش "+(recordLabels[template]||"اطلاعات صنفی"),"industry_records");
  if(services.length&&data?.booking?.enabled)add("system:booking",template==="clinic"?"رزرو ویزیت":template==="beauty"?"رزرو نوبت":template==="restaurant"?"رزرو میز":"رزرو وقت","booking");
  if(data?.canOrder&&products.length)add("system:order","ثبت سفارش","order");
  add("system:contact",template==="insurance"?"تماس با کارشناس":"تماس با ما","contact");
  if(services.length&&data?.booking?.enabled)add("system:my-bookings","رزروهای من","my_bookings");
  if(data?.canOrder&&products.length)add("system:order-tracking","پیگیری سفارش","order_tracking");
  if(Array.isArray(data?.hours)&&data.hours.some((day:any)=>day.enabled))add("system:hours","ساعات کاری","hours");
  if(data?.storefrontUrl)add("system:storefront","صفحه عمومی","storefront");
  return roots.slice(0,8);
 },[manual,items,data?.booking?.enabled,data?.hours]);
 const currentParent=path[path.length-1];
 const children:PreviewEntry[]=currentParent?manual.filter((item:any)=>(item.parentId||manual.find((parent:any)=>parent.title===item.parent)?.id)===currentParent&&item.enabled!==false&&String(item.title||"").trim()).sort((a:any,b:any)=>(Number(a.sortOrder)||0)-(Number(b.sortOrder)||0)).map((item:any)=>({id:String(item.id),title:String(item.title),actionType:String(item.actionType||"custom_message"),description:String(item.description||"")})):entries;
 const push=(kind:"bot"|"user",text:string,image?:string)=>setMessages(old=>[...old,{id:Date.now()+Math.random(),kind,text,image}].slice(-8));
 useEffect(()=>{const container=messagesRef.current;if(container)container.scrollTo({top:container.scrollHeight,behavior:"smooth"})},[messages,path,children]);
 const reset=()=>{setPath([]);setMessages([])};
 const clickEntry=(entry:PreviewEntry)=>{
  push("user",entry.title);
  const nested=manual.filter((item:any)=>(item.parentId||manual.find((parent:any)=>parent.title===item.parent)?.id)===entry.id&&item.enabled!==false);
  if(nested.length){setPath(old=>[...old,entry.id]);push("bot","یکی از گزینه‌های زیر رو انتخاب کن:");return}
  if(entry.actionType==="catalog"||entry.actionType==="catalog_category"){
   const selectedCategory=entry.actionType==="catalog_category"?categories.find((category:any)=>category.id===manual.find((item:any)=>String(item.id)===entry.id)?.sourceId):null;
   const rows=items.filter((item:any)=>item.type!=="service"&&item.available!==false&&categories.find((category:any)=>category.id===item.categoryId||category.name===item.category)?.enabled!==false&&(!selectedCategory||(item.categoryId===selectedCategory.id||item.category===selectedCategory.name)));
   if(!rows.length)push("bot","هنوز محصولی برای نمایش ثبت نشده است.");else{push("bot",rows.slice(0,4).map((item:any)=>"• "+item.name+(faPrice(item.price)?" — "+faPrice(item.price):"")).join("\n"));rows.filter((item:any)=>item.image).slice(0,4).forEach((item:any)=>push("bot",(item.name||"محصول")+(faPrice(item.price)?" · "+faPrice(item.price):""),item.image))}
  }else if(entry.actionType==="industry_records"){
   const records=Array.isArray(data.verticalModule?.records)?data.verticalModule.records:[];
   const serviceItems=items.filter((item:any)=>item.type==="service"&&item.available!==false).slice(0,4);const display=records.length?records.slice(0,5).map((record:any)=>"• "+(record.name||record.title||"مورد ثبت‌شده")).join("\n"):serviceItems.map((item:any)=>"• "+item.name+(faPrice(item.price)?" — "+faPrice(item.price):"")+(item.duration?" · "+Number(item.duration).toLocaleString("fa-IR")+" دقیقه":"")).join("\n");
   push("bot",display||"اطلاعات صنفی ثبت‌شده‌ای برای نمایش وجود ندارد.");if(!records.length)serviceItems.filter((item:any)=>item.image).forEach((item:any)=>push("bot",(item.name||"خدمت")+(item.duration?" · "+Number(item.duration).toLocaleString("fa-IR")+" دقیقه":""),item.image));
  }else if(entry.actionType==="services"){
   const rows=items.filter((item:any)=>item.type==="service"&&item.available!==false).slice(0,4);
   if(!rows.length)push("bot","هنوز خدمتی برای نمایش ثبت نشده است.");else{push("bot",rows.map((item:any)=>"• "+item.name+(faPrice(item.price)?" — "+faPrice(item.price):"")+(item.duration?" · "+Number(item.duration).toLocaleString("fa-IR")+" دقیقه":"")).join("\n"));rows.filter((item:any)=>item.image).forEach((item:any)=>push("bot",(item.name||"خدمت")+(item.duration?" · "+Number(item.duration).toLocaleString("fa-IR")+" دقیقه":""),item.image))}
  }else if(entry.actionType==="contact")push("bot",[business.phone,business.address].filter(Boolean).join("\n")||"اطلاعات تماس هنوز ثبت نشده است.");
  else if(entry.actionType==="hours")push("bot",(data.hours||[]).filter((day:any)=>day.enabled).map((day:any)=>day.day+" · "+day.open+" تا "+day.close).join("\n")||"ساعات کاری ثبت نشده است.");
  else if(entry.actionType==="custom_message")push("bot",entry.description||"برای این گزینه هنوز پاسخی ثبت نشده است.");
  else if(entry.actionType==="booking")push("bot",data?.booking?.enabled?"فرایند انتخاب خدمت و زمان در ربات واقعی اجرا می‌شود. در این پیش‌نمایش، ثبت رزرو انجام نمی‌شود.":"نوبت‌دهی هنوز فعال نشده است.");
  else if(entry.actionType==="my_bookings")push("bot","برای نمایش رزروهای مشتری، ربات واقعی به شماره تماس یا حساب پیام‌رسان متصل می‌شود؛ در پیش‌نمایش اطلاعات شخصی نمایش داده نمی‌شود.");
  else if(entry.actionType==="order")push("bot","در ربات واقعی، مشتری می‌تواند کالاها را انتخاب و سفارش خود را ثبت کند. این پیش‌نمایش سفارشی ایجاد نمی‌کند.");
  else if(entry.actionType==="order_tracking")push("bot","پیگیری سفارش در ربات واقعی پس از شناسایی مشتری و شماره سفارش انجام می‌شود.");
  else if(entry.actionType==="storefront")push("bot",data.storefrontUrl||"صفحه عمومی هنوز ساخته نشده است.");
  else push("bot",entry.description||"این گزینه در ربات واقعی اجرا می‌شود؛ این پیش‌نمایش پیام واقعی ارسال نمی‌کند.");
 };
 return <section className="bot-live-preview" aria-label="پیش‌نمایش زنده ربات">
  <div className="bot-live-device" dir="rtl">
   <div className="bot-live-topbar"><span className="bot-live-avatar"><Bot size={20}/></span><span><b>{title}</b><small>ربات · پیش‌نمایش محلی</small></span><AsyncButton type="button" onClick={reset} title="شروع دوباره"><RotateCcw size={16}/></AsyncButton></div>
   <div className="bot-live-chat">
    <div className="bot-live-messages" ref={messagesRef}>
     <div className="bot-live-date">امروز</div>
     <div className="bot-live-message bot-live-message-bot"><b>{title}</b><p>{greeting}</p>{business.phone&&<small>تماس: {business.phone}</small>}</div>
     {messages.map(message=><div key={message.id} className={"bot-live-message "+(message.kind==="user"?"bot-live-message-user":"bot-live-message-bot")}>{message.text}{message.image&&<img loading="lazy" decoding="async" className="bot-live-message-image" src={message.image} alt="تصویر محصول یا خدمت" onLoad={()=>{const container=messagesRef.current;if(container)container.scrollTop=container.scrollHeight}}/>}</div>)}
     {path.length>0&&<div className="bot-live-breadcrumb"><AsyncButton type="button" onClick={()=>setPath(old=>old.slice(0,-1))}><ChevronLeft size={14}/> بازگشت</AsyncButton><AsyncButton type="button" onClick={()=>setPath([])}><Home size={14}/> منوی اصلی</AsyncButton></div>}
    </div>
    <div className="bot-live-keyboard">{children.length?children.map((item:any)=><AsyncButton type="button" key={item.id} onClick={()=>clickEntry({id:String(item.id),title:String(item.title),actionType:String(item.actionType||"custom_message"),description:String(item.description||"")})}>{item.title}<ChevronLeft size={14}/></AsyncButton>):entries.map(entry=><AsyncButton type="button" key={entry.id} onClick={()=>clickEntry(entry)}>{entry.title}<ChevronLeft size={14}/></AsyncButton>)}</div>
    <div className="bot-live-input"><span>پیام خود را بنویسید…</span><i><Send size={15}/></i></div>
   </div>
   <div className="bot-live-bottom"><span/> <small>نمای آزمایشی هیرا همراه</small></div>
  </div>
 </section>;
}
