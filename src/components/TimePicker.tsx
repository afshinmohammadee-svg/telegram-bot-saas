import {useEffect,useRef,useState} from "react";
import {Clock3} from "lucide-react";
import AsyncButton from "./AsyncButton";
import {ModalPortal} from "./ui";
type Props={value:string;onChange:(value:string)=>void;disabled?:boolean;ariaLabel?:string;stepMinutes?:number;className?:string};
const pad=(n:number)=>String(n).padStart(2,"0");
const fa=(n:number)=>n.toLocaleString("fa-IR",{minimumIntegerDigits:2});
const ROW=44;
/** Centered modal wheel time picker: hour/minute columns, selected row highlighted, Cancel/OK. */
export default function TimePicker({value,onChange,disabled=false,ariaLabel="انتخاب ساعت",stepMinutes=15,className=""}:Props){
  const [open,setOpen]=useState(false);
  const [hourPart,minutePart]=(value||"09:00").split(":");
  const hour=Math.min(23,Math.max(0,Number(hourPart)||0));
  const minute=Math.min(59,Math.max(0,Number(minutePart)||0));
  const [draftHour,setDraftHour]=useState(hour);
  const [draftMinute,setDraftMinute]=useState(minute);
  const hourRef=useRef<HTMLDivElement|null>(null);
  const minuteRef=useRef<HTMLDivElement|null>(null);
  const minutes=Array.from({length:Math.floor(60/stepMinutes)},(_,i)=>i*stepMinutes);
  if(!minutes.includes(minute))minutes.push(minute),minutes.sort((a,b)=>a-b);
  const openPicker=()=>{setDraftHour(hour);setDraftMinute(minute);setOpen(true)};
  useEffect(()=>{
    if(!open)return;
    const escape=(event:KeyboardEvent)=>{if(event.key==="Escape")setOpen(false)};
    document.addEventListener("keydown",escape);
    const t=setTimeout(()=>{
      hourRef.current?.scrollTo({top:draftHour*ROW});
      minuteRef.current?.scrollTo({top:Math.max(0,minutes.indexOf(draftMinute))*ROW});
    },30);
    return()=>{document.removeEventListener("keydown",escape);clearTimeout(t)};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[open]);
  const wheel=(items:number[],selected:number,set:(n:number)=>void,ref:React.MutableRefObject<HTMLDivElement|null>,label:string)=>
    <div className="hira-wheel-column" aria-label={label}>
      <small>{label}</small>
      <div className="hira-wheel" ref={ref}
        onScroll={e=>{const idx=Math.round(e.currentTarget.scrollTop/ROW);const v=items[Math.min(items.length-1,Math.max(0,idx))];if(v!==undefined&&v!==selected)set(v)}}>
        <div className="hira-wheel-spacer"/>
        {items.map(v=><AsyncButton key={v} type="button" allowRepeat
          className={v===selected?"is-selected":""} aria-pressed={v===selected}
          onClick={()=>{set(v);ref.current?.scrollTo({top:items.indexOf(v)*ROW,behavior:"smooth"})}}>{fa(v)}</AsyncButton>)}
        <div className="hira-wheel-spacer"/>
      </div>
    </div>;
  return <div className={("hira-time-picker "+className).trim()} dir="rtl">
    <AsyncButton type="button" className="hira-time-trigger" disabled={disabled} aria-label={ariaLabel}
      aria-haspopup="dialog" aria-expanded={open} onClick={openPicker}>
      <Clock3 size={16}/><b dir="ltr">{fa(hour)}:{fa(minute)}</b><span aria-hidden="true">▾</span>
    </AsyncButton>
    {open&&<ModalPortal className="hira-picker-backdrop" onClose={()=>setOpen(false)}>
      <div className="hira-time-modal" role="dialog" aria-modal="true" aria-label={ariaLabel}>
        <div className="hira-time-head"><b>انتخاب ساعت</b></div>
        <div className="hira-time-preview" dir="ltr">{fa(draftHour)}:{fa(draftMinute)}</div>
        <div className="hira-wheel-columns">
          <div className="hira-wheel-band" aria-hidden="true"/>
          {wheel(Array.from({length:24},(_,h)=>h),draftHour,setDraftHour,hourRef,"ساعت")}
          <span className="hira-wheel-colon" aria-hidden="true">:</span>
          {wheel(minutes,draftMinute,setDraftMinute,minuteRef,"دقیقه")}
        </div>
        <div className="hira-picker-actions">
          <AsyncButton type="button" className="hira-picker-cancel" onClick={()=>setOpen(false)}>انصراف</AsyncButton>
          <AsyncButton type="button" className="hira-picker-ok" onClick={()=>{onChange(pad(draftHour)+":"+pad(draftMinute));setOpen(false)}}>تأیید</AsyncButton>
        </div>
      </div>
    </ModalPortal>}
  </div>;
}
