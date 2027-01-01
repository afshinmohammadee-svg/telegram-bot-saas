import {useEffect,useMemo,useRef,useState} from "react";
import {CalendarDays,ChevronLeft,ChevronRight} from "lucide-react";
import AsyncButton from "./AsyncButton";
import {ModalPortal} from "./ui";

type Props={value:string;onChange:(value:string)=>void;minDate?:string;className?:string;ariaLabel?:string;compact?:boolean;triggerText?:string};
const tehranToday=()=>{const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const get=(key:string)=>parts.find(part=>part.type===key)?.value||"";return get("year")+"-"+get("month")+"-"+get("day")};
const shiftDay=(iso:string,offset:number)=>{const date=new Date(iso+"T12:00:00Z");date.setUTCDate(date.getUTCDate()+offset);return date.toISOString().slice(0,10)};
const jalaliParts=(iso:string)=>{const parts=new Intl.DateTimeFormat("en-u-ca-persian",{year:"numeric",month:"numeric",day:"numeric",timeZone:"UTC"}).formatToParts(new Date(iso+"T12:00:00Z"));const get=(key:string)=>Number(parts.find(part=>part.type===key)?.value||0);return{year:get("year"),month:get("month"),day:get("day")}};
const faDate=(iso:string,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat("fa-IR-u-ca-persian",{timeZone:"UTC",...options}).format(new Date(iso+"T12:00:00Z"));

/**
 * Professional Jalali calendar component (not a recolored native input):
 * month header with navigation, quick chips (today/tomorrow/next week),
 * circular day cells, today ring + dot, selected day filled with the
 * industry accent, and a footer echoing the chosen date.
 */
export default function JalaliDatePicker({value,onChange,minDate,className="",ariaLabel="انتخاب تاریخ",compact=false,triggerText}:Props){
 const today=useMemo(tehranToday,[]);
 const [viewDate,setViewDate]=useState(value||today),[open,setOpen]=useState(false);
 const rootRef=useRef<HTMLDivElement|null>(null);
 useEffect(()=>{if(value)setViewDate(value)},[value]);
 useEffect(()=>{
  if(!open)return;
  const close=(event:MouseEvent)=>{if(rootRef.current&&!rootRef.current.contains(event.target as Node))setOpen(false)};
  const escape=(event:KeyboardEvent)=>{if(event.key==="Escape")setOpen(false)};
  document.addEventListener("mousedown",close);
  document.addEventListener("keydown",escape);
  return()=>{document.removeEventListener("mousedown",close);document.removeEventListener("keydown",escape)};
 },[open]);

 const current=jalaliParts(viewDate);
 let first=viewDate;
 for(let i=0;i<35;i++){const previous=shiftDay(first,-1),parts=jalaliParts(previous);if(parts.year!==current.year||parts.month!==current.month)break;first=previous}
 const weekdayOffset=(new Date(first+"T12:00:00Z").getUTCDay()+1)%7;
 const gridStart=shiftDay(first,-weekdayOffset);
 const cells=Array.from({length:42},(_,index)=>{const iso=shiftDay(gridStart,index),parts=jalaliParts(iso);return{iso,parts,current:parts.year===current.year&&parts.month===current.month}});
 const monthName=faDate(viewDate,{month:"long"});
 const yearLabel=current.year.toLocaleString("fa-IR",{useGrouping:false});
 const formatted=value?faDate(value,{weekday:"long",day:"numeric",month:"long",year:"numeric"}):"یک روز را انتخاب کن";
 const shortFormatted=value?faDate(value,{weekday:"short",day:"numeric",month:"long",year:"numeric"}):"انتخاب تاریخ";
 const isDisabled=(iso:string)=>Boolean(minDate&&iso<minDate);
 function moveMonth(delta:number){let year=current.year,month=current.month+delta;if(month<1){year--;month=12}else if(month>12){year++;month=1}for(let offset=-40;offset<=40;offset++){const candidate=shiftDay(viewDate,offset),parts=jalaliParts(candidate);if(parts.year===year&&parts.month===month){setViewDate(candidate);return}}}
 const pick=(iso:string)=>{if(isDisabled(iso))return;onChange(iso);setViewDate(iso);setOpen(false)};
 const quick=[{label:"امروز",iso:today},{label:"فردا",iso:shiftDay(today,1)},{label:"هفته بعد",iso:shiftDay(today,7)}];

 const calendar=<div className={("hira-jalali-picker "+(!compact?className:"")).trim()} dir="rtl" role="dialog" aria-label={ariaLabel}>
  <div className="hira-jalali-head">
   <AsyncButton type="button" className="hira-jalali-nav" aria-label="ماه قبل" onClick={()=>moveMonth(-1)}><ChevronRight size={18}/></AsyncButton>
   <div className="hira-jalali-title"><b>{monthName}</b><span>{yearLabel}</span></div>
   <AsyncButton type="button" className="hira-jalali-nav" aria-label="ماه بعد" onClick={()=>moveMonth(1)}><ChevronLeft size={18}/></AsyncButton>
  </div>
  <div className="hira-jalali-quick">
   {quick.map(item=><AsyncButton key={item.label} type="button" disabled={isDisabled(item.iso)}
     className={value===item.iso?"is-selected":""} aria-pressed={value===item.iso}
     onClick={()=>pick(item.iso)}>{item.label}</AsyncButton>)}
  </div>
  <div className="hira-jalali-weekdays" aria-hidden="true">{["شنبه","یکشنبه","دوشنبه","سه‌شنبه","چهارشنبه","پنجشنبه","جمعه"].map(day=><span key={day} className={day==="جمعه"?"is-friday":""}>{day.slice(0,2)}</span>)}</div>
  <div className="hira-jalali-days">
   {cells.map(cell=><AsyncButton type="button" key={cell.iso} allowRepeat
     disabled={!cell.current||isDisabled(cell.iso)}
     aria-pressed={value===cell.iso}
     aria-label={faDate(cell.iso,{weekday:"long",day:"numeric",month:"long"})}
     className={[cell.current?"":"is-outside",value===cell.iso?"is-selected":"",cell.iso===today?"is-today":""].filter(Boolean).join(" ")}
     onClick={()=>pick(cell.iso)}>
     <span>{cell.parts.day.toLocaleString("fa-IR")}</span>
     {cell.iso===today&&<i className="hira-jalali-today-dot" aria-hidden="true"/>}
   </AsyncButton>)}
  </div>
  <div className="hira-jalali-footer">
   <span><CalendarDays size={15}/>{formatted}</span>
   {value&&value!==today&&<AsyncButton type="button" disabled={isDisabled(today)} onClick={()=>pick(today)}>برو به امروز</AsyncButton>}
  </div>
 </div>;

 if(compact)return <div className={("hira-jalali-compact "+className).trim()} dir="rtl" ref={rootRef}>
  <AsyncButton type="button" className="hira-jalali-compact-trigger" aria-label={ariaLabel} aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(current=>!current)}>
   {triggerText?<span className="hira-jalali-trigger-label">{triggerText}</span>:<><CalendarDays size={17}/><span className="hira-jalali-trigger-label">{shortFormatted}</span></>}<span aria-hidden="true">▾</span>
  </AsyncButton>
  {open&&<ModalPortal className="hira-picker-backdrop" onClose={()=>setOpen(false)}><div className="hira-date-modal">{calendar}<div className="hira-picker-actions"><AsyncButton type="button" className="hira-picker-cancel" onClick={()=>setOpen(false)}>انصراف</AsyncButton></div></div></ModalPortal>}
 </div>;
 return calendar;
}
