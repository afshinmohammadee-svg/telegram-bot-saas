import type {ReactNode} from "react";

export function PanelLoading({label,rows=3}:{label:string;rows?:number}){
 return <div className="portal-panel-state-loading" role="status" aria-live="polite" aria-label={label}>
  <span className="portal-panel-state-spinner"/>
  <b>{label}</b>
  <div className="portal-panel-skeleton" aria-hidden="true">{Array.from({length:rows},(_,i)=><i key={i}/>)}</div>
 </div>;
}

export function PanelError({message,onRetry}:{message:ReactNode;onRetry:()=>void}){
 return <div className="portal-panel-state-error" role="alert">
  <span className="portal-panel-state-error-icon">!</span>
  <b>{message}</b>
  <small>لطفاً اتصال را بررسی کن و دوباره تلاش کن.</small>
  <button type="button" onClick={onRetry}>تلاش دوباره</button>
 </div>;
}


export function PanelEmpty({icon,title,description}:{icon:ReactNode;title:string;description?:string}){
 return <div className="portal-empty-inline" role="status">
  {icon}
  <b>{title}</b>
  {description&&<small>{description}</small>}
 </div>;
}
