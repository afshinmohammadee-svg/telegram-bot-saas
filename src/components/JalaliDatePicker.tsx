import {useEffect,useLayoutEffect,useMemo,useRef,useState} from "react";
import {CalendarDays} from "lucide-react";
import AsyncButton from "./AsyncButton";
import {ModalPortal} from "./ui";

type Props={value:string;onChange:(value:string)=>void;minDate?:string;className?:string;ariaLabel?:string;compact?:boolean;triggerText?:string};
const ROW=44;
const MONTHS=["فروردین","اردیبهشت","خرداد","تیر","مرداد","شهریور","مهر","آبان","آذر","دی","بهمن","اسفند"];
const faNum=(n:number)=>n.toLocaleString("fa-IR",{useGrouping:false});
const tehranToday=()=>{const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());const get=(key:string)=>parts.find(part=>part.type===key)?.value||"";return get("year")+"-"+get("month")+"-"+get("day")};
const persianParts=new Intl.DateTimeFormat("en-u-ca-persian",{year:"numeric",month:"numeric",day:"numeric",timeZone:"UTC"});
const jalaliParts=(iso:string)=>{const parts=persianParts.formatToParts(new Date(iso+"T12:00:00Z"));const get=(key:string)=>Number(parts.find(part=>part.type===key)?.value||0);return{year:get("year"),month:get("month"),day:get("day")}};
const faDate=(iso:string,options:Intl.DateTimeFormatOptions)=>new Intl.DateTimeFormat("fa-IR-u-ca-persian",{timeZone:"UTC",...options}).format(new Date(iso+"T12:00:00Z"));
/**
 * Jalali (y/m/d) -> Gregorian ISO. Approximate from Farvardin 1
 * (~20 March of year+621) plus day-of-year, then scan a few days for
 * the exact Intl persian-calendar match; returns null for impossible
 * dates (e.g. 30 Esfand in a non-leap year). Verified round-trip for
 * Jalali years 1380-1420 against Intl.
 */
const jalaliToIso=(year:number,month:number,day:number):string|null=>{
 const dayOfYear=(month<=6?(month-1)*31:(month-1)*30+6)+day-1;
 const base=Date.UTC(year+621,2,20)+dayOfYear*86400000;
 for(let offset=-10;offset<=10;offset++){
  const iso=new Date(base+offset*86400000).toISOString().slice(0,10);
  const parts=jalaliParts(iso);
  if(parts.year===year&&parts.month===month&&parts.day===day)return iso;
 }
 return null;
};
const daysInJalaliMonth=(year:number,month:number)=>month<=6?31:month<=11?30:(jalaliToIso(year,12,30)?30:29);

type WheelItem={value:number;label:string};
/**
 * One wheel column, same mechanics as the time picker: plain div rows
 * (buttons hijack touch-drag on mobile), touch-action:pan-y +
 * overscroll containment and proximity snap with a settle timer
 * (see modern-ui.css), click a row to jump to it.
 */
function DateWheel({items,selected,onSelect,label,wheelRef}:{
 items:WheelItem[];selected:number;onSelect:(value:number)=>void;label:string;
 wheelRef:React.MutableRefObject<HTMLDivElement|null>;
}){
 const rafRef=useRef(0);
 const settleRef=useRef<number|undefined>(undefined);
 useEffect(()=>()=>{cancelAnimationFrame(rafRef.current);if(settleRef.current)window.clearTimeout(settleRef.current)},[]);
 const indexFromScroll=(el:HTMLDivElement)=>Math.min(items.length-1,Math.max(0,Math.round(el.scrollTop/ROW)));
 return <div className="hira-wheel-column" aria-label={label}>
  <small>{label}</small>
  <div className="hira-wheel" ref={wheelRef} role="listbox" aria-label={label}
   onScroll={e=>{
    const el=e.currentTarget;
    cancelAnimationFrame(rafRef.current);
    rafRef.current=requestAnimationFrame(()=>{
     const item=items[indexFromScroll(el)];
     if(item&&item.value!==selected)onSelect(item.value);
    });
    if(settleRef.current)window.clearTimeout(settleRef.current);
    settleRef.current=window.setTimeout(()=>{
     const target=indexFromScroll(el)*ROW;
     if(Math.abs(el.scrollTop-target)>1)el.scrollTo({top:target,behavior:"smooth"});
    },140);
   }}>
   <div className="hira-wheel-spacer"/>
   {items.map(item=><div key={item.value} role="option" aria-selected={item.value===selected}
    className={"hira-wheel-row"+(item.value===selected?" is-selected":"")}
    onClick={()=>{onSelect(item.value);wheelRef.current?.scrollTo({top:items.findIndex(x=>x.value===item.value)*ROW,behavior:"smooth"})}}>{item.label}</div>)}
   <div className="hira-wheel-spacer"/>
  </div>
 </div>;
}

/**
 * Jalali date picker matching the wheel-modal idea reference (same
 * family as the time picker): one contained card, colored industry
 * header, live preview of the chosen date, day/month/year wheel
 * columns with a boxed center row, and a Cancel/OK footer inside the
 * card. Draft only applies on OK; Cancel/backdrop/Escape discard.
 */
export default function JalaliDatePicker({value,onChange,minDate,className="",ariaLabel="انتخاب تاریخ",compact=false,triggerText}:Props){
 const today=useMemo(tehranToday,[]);
 const [open,setOpen]=useState(false);
 const initial=jalaliParts(value||today);
 const [draft,setDraft]=useState(initial);
 const dayRef=useRef<HTMLDivElement|null>(null);
 const monthRef=useRef<HTMLDivElement|null>(null);
 const yearRef=useRef<HTMLDivElement|null>(null);

 const todayParts=jalaliParts(today);
 const years=useMemo(()=>{
  const from=Math.min(todayParts.year-5,initial.year);
  const to=Math.max(todayParts.year+10,initial.year);
  return Array.from({length:to-from+1},(_,i)=>from+i);
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[today]);
 const dayCount=daysInJalaliMonth(draft.year,draft.month);
 const draftIso=jalaliToIso(draft.year,draft.month,Math.min(draft.day,dayCount))||today;
 const beforeMin=Boolean(minDate&&draftIso<minDate);
 const shortFormatted=value?faDate(value,{weekday:"short",day:"numeric",month:"long",year:"numeric"}):"انتخاب تاریخ";

 const openPicker=()=>{
  let start=value||today;
  if(minDate&&start<minDate)start=minDate;
  setDraft(jalaliParts(start));
  setOpen(true);
 };
 useLayoutEffect(()=>{
  if(!open)return;
  // Position wheels before paint, then once more next frame in case
  // the modal was still laying out; no timeout race with scrolling.
  const place=()=>{
   if(dayRef.current)dayRef.current.scrollTop=(draft.day-1)*ROW;
   if(monthRef.current)monthRef.current.scrollTop=(draft.month-1)*ROW;
   if(yearRef.current)yearRef.current.scrollTop=Math.max(0,years.indexOf(draft.year))*ROW;
  };
  place();
  const raf=requestAnimationFrame(place);
  return()=>cancelAnimationFrame(raf);
  // eslint-disable-next-line react-hooks/exhaustive-deps
 },[open]);
 useEffect(()=>{
  if(!open)return;
  const escape=(event:KeyboardEvent)=>{if(event.key==="Escape")setOpen(false)};
  document.addEventListener("keydown",escape);
  return()=>document.removeEventListener("keydown",escape);
 },[open]);

 // Changing month/year can strand the day past the month's end
 // (31 -> 30/29): clamp the draft and pull the day wheel with it.
 const setMonthYear=(patch:Partial<typeof draft>)=>{
  setDraft(current=>{
   const next={...current,...patch};
   const max=daysInJalaliMonth(next.year,next.month);
   if(next.day>max){
    next.day=max;
    requestAnimationFrame(()=>dayRef.current?.scrollTo({top:(max-1)*ROW,behavior:"smooth"}));
   }
   return next;
  });
 };

 return <div className={("hira-jalali-compact "+(compact?"":"is-inline ")+className).trim()} dir="rtl">
  <AsyncButton type="button" className="hira-jalali-compact-trigger" aria-label={ariaLabel} aria-haspopup="dialog" aria-expanded={open} onClick={openPicker}>
   {triggerText?<span className="hira-jalali-trigger-label">{triggerText}</span>:<><CalendarDays size={17}/><span className="hira-jalali-trigger-label">{shortFormatted}</span></>}<span aria-hidden="true">▾</span>
  </AsyncButton>
  {open&&<ModalPortal className="hira-picker-backdrop" onClose={()=>setOpen(false)}>
   <div className="hira-date-modal" role="dialog" aria-modal="true" aria-label={ariaLabel}>
    <div className="hira-date-head"><b>انتخاب تاریخ</b></div>
    <div className="hira-date-preview">{faDate(draftIso,{weekday:"long",day:"numeric",month:"long",year:"numeric"})}</div>
    <div className="hira-wheel-columns">
     <div className="hira-wheel-band" aria-hidden="true"/>
     <DateWheel label="روز" wheelRef={dayRef} selected={Math.min(draft.day,dayCount)}
      items={Array.from({length:dayCount},(_,i)=>({value:i+1,label:faNum(i+1)}))}
      onSelect={day=>setDraft(current=>({...current,day}))}/>
     <DateWheel label="ماه" wheelRef={monthRef} selected={draft.month}
      items={MONTHS.map((name,i)=>({value:i+1,label:name}))}
      onSelect={month=>setMonthYear({month})}/>
     <DateWheel label="سال" wheelRef={yearRef} selected={draft.year}
      items={years.map(year=>({value:year,label:faNum(year)}))}
      onSelect={year=>setMonthYear({year})}/>
    </div>
    <div className="hira-picker-actions hira-date-actions">
     <AsyncButton type="button" className="hira-picker-cancel" onClick={()=>setOpen(false)}>انصراف</AsyncButton>
     <AsyncButton type="button" className="hira-picker-ok" disabled={beforeMin}
      onClick={()=>{onChange(draftIso);setOpen(false)}}>تأیید</AsyncButton>
    </div>
   </div>
  </ModalPortal>}
 </div>;
}
