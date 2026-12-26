import {useEffect,useMemo,useState} from "react";

type Props={value:string;onChange:(value:string)=>void;minDate?:string;className?:string;ariaLabel?:string;compact?:boolean};
const tehranToday=()=>{const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const get=(key:string)=>parts.find(part=>part.type===key)?.value||"";return get("year")+"-"+get("month")+"-"+get("day")};
const shiftDay=(iso:string,offset:number)=>{const date=new Date(iso+"T12:00:00Z");date.setUTCDate(date.getUTCDate()+offset);return date.toISOString().slice(0,10)};
const jalaliParts=(iso:string)=>{const parts=new Intl.DateTimeFormat("en-u-ca-persian",{year:"numeric",month:"numeric",day:"numeric",timeZone:"UTC"}).formatToParts(new Date(iso+"T12:00:00Z"));const get=(key:string)=>Number(parts.find(part=>part.type===key)?.value||0);return{year:get("year"),month:get("month"),day:get("day")}};

export default function JalaliDatePicker({value,onChange,minDate,className="",ariaLabel="انتخاب تاریخ",compact=false}:Props){
 const today=useMemo(tehranToday,[]);
 const initial=value||today;
 const [viewDate,setViewDate]=useState(initial),[open,setOpen]=useState(false);
 useEffect(()=>{if(value)setViewDate(value)},[value]);
 const current=jalaliParts(viewDate);
 let first=viewDate;
 for(let i=0;i<35;i++){const previous=shiftDay(first,-1),parts=jalaliParts(previous);if(parts.year!==current.year||parts.month!==current.month)break;first=previous}
 const weekdayOffset=(new Date(first+"T12:00:00Z").getUTCDay()+1)%7;
 const gridStart=shiftDay(first,-weekdayOffset);
 const cells=Array.from({length:42},(_,index)=>{const iso=shiftDay(gridStart,index),parts=jalaliParts(iso);return{iso,parts,current:parts.year===current.year&&parts.month===current.month}});
 const monthLabel=new Intl.DateTimeFormat("fa-IR-u-ca-persian",{year:"numeric",month:"long",timeZone:"UTC"}).format(new Date(viewDate+"T12:00:00Z"));
 const formatted=value?new Intl.DateTimeFormat("fa-IR-u-ca-persian",{dateStyle:"full",timeZone:"UTC"}).format(new Date(value+"T12:00:00Z")):"یک روز را انتخاب کن";
 function moveMonth(delta:number){let year=current.year,month=current.month+delta;if(month<1){year--;month=12}else if(month>12){year++;month=1}for(let offset=-40;offset<=40;offset++){const candidate=shiftDay(viewDate,offset),parts=jalaliParts(candidate);if(parts.year===year&&parts.month===month){setViewDate(candidate);return}}}
 const calendar=<div className="hira-jalali-picker" dir="rtl" aria-label={ariaLabel}>
  <div className="hira-jalali-picker-head"><button type="button" aria-label="ماه قبل" onClick={()=>moveMonth(-1)}>‹</button><b>{monthLabel}</b><button type="button" aria-label="ماه بعد" onClick={()=>moveMonth(1)}>›</button></div>
  <div className="hira-jalali-picker-weekdays">{["ش","ی","د","س","چ","پ","ج"].map(day=><span key={day}>{day}</span>)}</div>
  <div className="hira-jalali-picker-days">{cells.map(cell=><button type="button" key={cell.iso} disabled={!cell.current||Boolean(minDate&&cell.iso<minDate)} className={[cell.current?"":"is-outside",value===cell.iso?"is-selected":"",cell.iso===today?"is-today":""].filter(Boolean).join(" ")} onClick={()=>{onChange(cell.iso);setOpen(false)}}>{cell.parts.day.toLocaleString("fa-IR")}</button>)}</div>
  <div className="hira-jalali-picker-footer"><small>{formatted}</small><button type="button" disabled={Boolean(minDate&&today<minDate)} onClick={()=>{setViewDate(today);onChange(today);setOpen(false)}}>امروز</button></div>
 </div>;
 if(compact)return <div className={("hira-jalali-compact "+className).trim()} dir="rtl">
  <button type="button" className="hira-jalali-compact-trigger" aria-label={ariaLabel} aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(current=>!current)}>{value?formatted:"انتخاب تاریخ"}<span>▾</span></button>
  {open&&<div className="hira-jalali-picker-dropdown">{calendar}</div>}
 </div>;
 return <div className={className.trim()}>{calendar}</div>;
}
