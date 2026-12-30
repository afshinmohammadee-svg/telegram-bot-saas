import {useCallback,useRef,useState,type ButtonHTMLAttributes,type ReactNode} from "react";
import {Loader2} from "lucide-react";

/** Tracks in-flight actions by key; run() ignores re-entry while busy. */
export function useBusyActions(){
  const [busy,setBusy]=useState<Record<string,boolean>>({});
  const busyRef=useRef<Record<string,boolean>>({});
  const run=useCallback(async<T,>(key:string,fn:()=>Promise<T>):Promise<T|undefined>=>{
    if(busyRef.current[key])return undefined;
    busyRef.current[key]=true;
    setBusy(prev=>({...prev,[key]:true}));
    try{return await fn()}
    finally{
      delete busyRef.current[key];
      setBusy(prev=>{const next={...prev};delete next[key];return next});
    }
  },[]);
  const isBusy=useCallback((key:string)=>!!busy[key],[busy]);
  return {busy,run,isBusy};
}

type AsyncButtonProps=ButtonHTMLAttributes<HTMLButtonElement>&{
  busy?:boolean;
  busyLabel?:string;
  children:ReactNode;
};

/** Button with immediate spinner + loading text, disabled while busy. */
export default function AsyncButton({busy=false,busyLabel="در حال انجام…",children,disabled,className,onClick,...rest}:AsyncButtonProps){
  return <button {...rest} className={(className||"")+(busy?" is-busy":"")} disabled={disabled||busy} aria-busy={busy}
    onClick={busy?undefined:onClick}>
    {busy?<><Loader2 size={16} className="btn-spinner" aria-hidden="true"/>{busyLabel}</>:children}
  </button>;
}

export function ButtonSpinner(){return <Loader2 size={16} className="btn-spinner" aria-hidden="true"/>}
