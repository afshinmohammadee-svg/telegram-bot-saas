import {useCallback,useEffect,useRef,useState,type ButtonHTMLAttributes,type MouseEvent,type ReactNode} from "react";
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

type AsyncButtonProps=Omit<ButtonHTMLAttributes<HTMLButtonElement>,"onClick">&{
  busy?:boolean;
  busyLabel?:string;
  /** May return a promise; the button stays locked until it settles. */
  onClick?:(event:MouseEvent<HTMLButtonElement>)=>unknown;
  children?:ReactNode;
  /** Intentional repeat controls (quantity steppers): no click lock. */
  allowRepeat?:boolean;
};

const MIN_LOCK_MS=400;

/**
 * Every panel button goes through here so multi-click is impossible:
 * - first click locks synchronously (ref guard, before any re-render);
 * - if the handler returns a promise, the lock + spinner last until it
 *   settles (handlers must return their async work, not `void` it);
 * - sync handlers still lock for a short minimum so double-taps, toggle
 *   spam and duplicate navigation cannot fire twice;
 * - submit buttons lock on the next frame so the form submission that
 *   the first click started is never cancelled by disabling the button,
 *   while a second click is preventDefault-ed by the ref guard.
 */
export default function AsyncButton({busy=false,busyLabel="در حال انجام…",children,disabled,className,onClick,type,allowRepeat=false,...rest}:AsyncButtonProps){
  const [pending,setPending]=useState(false);
  const [asyncPending,setAsyncPending]=useState(false);
  const lockedRef=useRef(false);
  const timerRef=useRef<number|undefined>(undefined);
  useEffect(()=>()=>{if(timerRef.current)window.clearTimeout(timerRef.current)},[]);

  const handleClick=(event:MouseEvent<HTMLButtonElement>)=>{
    if(busy||disabled||lockedRef.current){
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if(allowRepeat){onClick?.(event);return}
    lockedRef.current=true;
    const startedAt=Date.now();
    const isSubmit=type==="submit"||type===undefined;
    if(isSubmit){
      // Let this click submit its form; disable from the next frame on.
      requestAnimationFrame(()=>{if(lockedRef.current)setPending(true)});
    }else{
      setPending(true);
    }
    const unlock=()=>{
      const wait=Math.max(0,MIN_LOCK_MS-(Date.now()-startedAt));
      timerRef.current=window.setTimeout(()=>{
        lockedRef.current=false;
        setPending(false);
        setAsyncPending(false);
      },wait);
    };
    try{
      const result=onClick?.(event);
      if(result&&typeof (result as Promise<unknown>).then==="function"){
        setAsyncPending(true);
        (result as Promise<unknown>).then(unlock,unlock);
      }else{
        unlock();
      }
    }catch(error){
      unlock();
      throw error;
    }
  };

  const locked=busy||pending;
  const showBusy=busy||asyncPending;
  return <button {...rest} type={type} className={(className||"")+(showBusy?" is-busy":"")+(locked&&!showBusy?" is-click-locked":"")}
    disabled={disabled||locked} aria-busy={showBusy} data-click-locked={locked||undefined}
    onClick={handleClick}>
    {busy?<><Loader2 size={16} className="btn-spinner" aria-hidden="true"/>{busyLabel}</>
      :asyncPending?<><Loader2 size={16} className="btn-spinner" aria-hidden="true"/>{children}</>
      :children}
  </button>;
}

export function ButtonSpinner(){return <Loader2 size={16} className="btn-spinner" aria-hidden="true"/>}
