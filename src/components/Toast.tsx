import {useEffect,useState} from "react";
import AsyncButton from "./AsyncButton";
import {createPortal} from "react-dom";
import {CheckCircle2,Info,X,XCircle} from "lucide-react";

export type ToastType="success"|"error"|"info";

/** Classify a Persian notice message for toast styling. */
export function toastTypeFor(message:string):ToastType{
  if(/نشد|خطا|مشکل|ممنوع|معتبر|وارد کن|انتخاب کن|کامل کن|حذف کن|غیرفعال|نمی‌تواند|نمیتواند|لازم است|باید|ابتدا|فقط مالک|محدودیت/.test(message))return "error";
  if(/ذخیره شد|با موفقیت|تأیید شد|تایید شد|ثبت شد|انجام شد|برقرار شد|تکمیل شد|حذف شد|به‌روز شد/.test(message))return "success";
  return "info";
}

/**
 * Centered toast: fixed at the middle of the screen, above the mobile
 * bottom nav (z-index 45), auto-dismisses after 2.5s. Rendered in a portal
 * on <body> so ancestor transforms/stacking contexts cannot trap it under
 * the nav or off-center.
 */
export default function Toast({message,type,onClose,duration=2500}:{message:string;type?:ToastType;onClose:()=>void;duration?:number}){
  const [leaving,setLeaving]=useState(false);
  const [accent,setAccent]=useState("");
  useEffect(()=>{
    // Portal lives outside .portal, so copy the industry accent across.
    try{
      const portal=document.querySelector(".portal");
      if(portal)setAccent(getComputedStyle(portal).getPropertyValue("--portal-accent").trim());
    }catch{/* fall back to CSS default */}
  },[]);
  useEffect(()=>{
    if(!message)return;
    setLeaving(false);
    const fade=window.setTimeout(()=>setLeaving(true),Math.max(0,duration-220));
    const timer=window.setTimeout(onClose,duration);
    return()=>{window.clearTimeout(fade);window.clearTimeout(timer)};
  },[message,duration,onClose]);
  if(!message)return null;
  const kind=type||toastTypeFor(message);
  const Icon=kind==="success"?CheckCircle2:kind==="error"?XCircle:Info;
  return createPortal(
    <div className={`portal-toast portal-toast-${kind}${leaving?" is-leaving":""}`} role={kind==="error"?"alert":"status"} aria-live={kind==="error"?"assertive":"polite"} dir="rtl" style={accent?{"--toast-accent":accent} as React.CSSProperties:undefined}>
      <span className="portal-toast-icon"><Icon size={20}/></span>
      <span className="portal-toast-text">{message}</span>
      <AsyncButton type="button" aria-label="بستن پیام" onClick={onClose}><X size={15}/></AsyncButton>
    </div>,
    document.body,
  );
}
