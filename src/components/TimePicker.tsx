import {useEffect,useRef,useState} from "react";
import {Clock3} from "lucide-react";
import AsyncButton from "./AsyncButton";

type Props={value:string;onChange:(value:string)=>void;disabled?:boolean;ariaLabel?:string;stepMinutes?:number;className?:string};
const pad=(n:number)=>String(n).padStart(2,"0");
const fa=(n:number)=>n.toLocaleString("fa-IR",{minimumIntegerDigits:2});

/**
 * Themed time picker replacing native <input type="time">:
 * trigger chip + popover with hour/minute columns, selected value
 * filled with the industry accent. Value stays "HH:MM" (24h).
 */
export default function TimePicker({value,onChange,disabled=false,ariaLabel="انتخاب ساعت",stepMinutes=15,className=""}:Props){
  const [open,setOpen]=useState(false);
  const rootRef=useRef<HTMLDivElement|null>(null);
  const [hourPart,minutePart]=(value||"09:00").split(":");
  const hour=Math.min(23,Math.max(0,Number(hourPart)||0));
  const minute=Math.min(59,Math.max(0,Number(minutePart)||0));
  const minutes=Array.from({length:Math.floor(60/stepMinutes)},(_,i)=>i*stepMinutes);
  if(!minutes.includes(minute))minutes.push(minute),minutes.sort((a,b)=>a-b);

  useEffect(()=>{
    if(!open)return;
    const close=(event:MouseEvent)=>{if(rootRef.current&&!rootRef.current.contains(event.target as Node))setOpen(false)};
    const escape=(event:KeyboardEvent)=>{if(event.key==="Escape")setOpen(false)};
    document.addEventListener("mousedown",close);
    document.addEventListener("keydown",escape);
    return()=>{document.removeEventListener("mousedown",close);document.removeEventListener("keydown",escape)};
  },[open]);

  useEffect(()=>{if(open)rootRef.current?.querySelectorAll(".is-selected").forEach(el=>el.scrollIntoView({block:"center"}))},[open]);
  const pick=(h:number,m:number)=>onChange(pad(h)+":"+pad(m));
  return <div className={("hira-time-picker "+className).trim()} dir="rtl" ref={rootRef}>
    <AsyncButton type="button" className="hira-time-trigger" disabled={disabled} aria-label={ariaLabel}
      aria-haspopup="dialog" aria-expanded={open} onClick={()=>setOpen(current=>!current)}>
      <Clock3 size={16}/><b dir="ltr">{fa(hour)}:{fa(minute)}</b><span aria-hidden="true">▾</span>
    </AsyncButton>
    {open&&<div className="hira-time-popover" role="dialog" aria-label={ariaLabel}>
      <div className="hira-time-head"><b>انتخاب ساعت</b><span dir="ltr">{fa(hour)}:{fa(minute)}</span></div>
      <div className="hira-time-columns">
        <div className="hira-time-column" aria-label="ساعت">
          <small>ساعت</small>
          <div className="hira-time-list">
            {Array.from({length:24},(_,h)=><AsyncButton key={h} type="button" allowRepeat
              className={h===hour?"is-selected":""} aria-pressed={h===hour}
              onClick={()=>pick(h,minute)}>{fa(h)}</AsyncButton>)}
          </div>
        </div>
        <div className="hira-time-column" aria-label="دقیقه">
          <small>دقیقه</small>
          <div className="hira-time-list">
            {minutes.map(m=><AsyncButton key={m} type="button" allowRepeat
              className={m===minute?"is-selected":""} aria-pressed={m===minute}
              onClick={()=>pick(hour,m)}>{fa(m)}</AsyncButton>)}
          </div>
        </div>
      </div>
      <AsyncButton type="button" className="hira-time-done" onClick={()=>setOpen(false)}>تأیید ساعت</AsyncButton>
    </div>}
  </div>;
}
