import {useEffect,type ReactNode} from "react";
import {createPortal} from "react-dom";
import {Check} from "lucide-react";
import AsyncButton from "./AsyncButton";

/* Hira design-system primitives (2026-12-31 redesign).
   Visual rules live in src/modern-ui.css; these components only give
   panels a consistent structure: stat, section card, selectable chip. */

export function StatCard({value,label,tone="accent"}:{value:ReactNode;label:string;tone?:"accent"|"success"|"warning"|"neutral"}){
  return <div className={`hira-stat tone-${tone}`}><span className="hira-stat-dot" aria-hidden="true"/><div><b>{value}</b><span>{label}</span></div></div>;
}

export function SectionCard({title,description,action,children,className=""}:{title?:string;description?:string;action?:ReactNode;children:ReactNode;className?:string}){
  return <section className={`hira-card ${className}`.trim()}>
    {(title||action)&&<header className="hira-card-head"><div>{title&&<h3>{title}</h3>}{description&&<p>{description}</p>}</div>{action}</header>}
    {children}
  </section>;
}

export function CheckChip({checked,onChange,label,disabled}:{checked:boolean;onChange:(checked:boolean)=>void;label:string;disabled?:boolean}){
  return <label className={`hira-check-chip${checked?" is-checked":""}`}>
    <input type="checkbox" checked={checked} disabled={disabled} onChange={e=>onChange(e.target.checked)}/>
    <span className="hira-check-mark" aria-hidden="true"><Check size={17} strokeWidth={4}/></span><span>{label}</span>
  </label>;
}

export function Segmented<T extends string>({options,value,onChange,ariaLabel}:{options:{value:T;label:string}[];value:T;onChange:(value:T)=>void;ariaLabel?:string}){
  return <div className="hira-segmented" role="tablist" aria-label={ariaLabel}>
    {options.map(option=><AsyncButton key={option.value} type="button" role="tab" aria-selected={value===option.value} className={value===option.value?"active":""} onClick={()=>onChange(option.value)}>{option.label}</AsyncButton>)}
  </div>;
}

/* Centered modal rendered in a portal on document.body so no
   transformed/filtered panel ancestor can turn position:fixed into a
   bottom sheet behind the mobile nav or push a picker off-screen.
   Portal theme classes are copied from the document dataset so
   industry/dark tokens still apply outside the panel tree. */
export function ModalPortal({className,onClose,children}:{className:string;onClose:()=>void;children:ReactNode}){
  const industries=["insurance","realestate","beauty","shop","clinic","education","restaurant","general"];
  const industry=industries.includes(document.documentElement.dataset.industry||"")?document.documentElement.dataset.industry:"general";
  const dark=document.documentElement.dataset.themeMode==="dark";
  useEffect(()=>{
    const previousOverflow=document.body.style.overflow;
    document.body.style.overflow="hidden";
    const escape=(event:KeyboardEvent)=>{if(event.key==="Escape")onClose()};
    document.addEventListener("keydown",escape);
    return()=>{document.body.style.overflow=previousOverflow;document.removeEventListener("keydown",escape)};
  },[onClose]);
  return createPortal(
    <div className={`portal portal-theme-${industry}${dark?" portal-dark":""} ${className}`} dir="rtl" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}>
      {children}
    </div>,document.body);
}

export function CenteredRequestPopup({onClose,children}:{onClose:()=>void;children:ReactNode}){
  return <ModalPortal className="hira-request-popup-backdrop" onClose={onClose}>{children}</ModalPortal>;
}
