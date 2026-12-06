"use client";
import {useRef,useState,type TextareaHTMLAttributes} from "react";
import {toggleSpoiler} from "@/lib/spoilers";
import {SpoilerText} from "./SpoilerText";
export function MessageField({value,onValue,...props}:Omit<TextareaHTMLAttributes<HTMLTextAreaElement>,"onChange"|"value">&{value:string;onValue:(s:string)=>void}){
  const input=useRef<HTMLTextAreaElement>(null);
  const [preview,setPreview]=useState(false);
  function toggle() {
    const field=input.current;if(!field)return;
    const next=toggleSpoiler(value,field.selectionStart,field.selectionEnd);
    if(props.maxLength && next.text.length>props.maxLength)return;
    onValue(next.text);
    requestAnimationFrame(()=>{field.focus();field.setSelectionRange(next.selStart,next.selEnd);});
  }
  return <div><div role="toolbar" aria-label="Mise en forme du message" className="flex items-center gap-1">
    <button type="button" disabled={preview} onPointerDown={e=>e.preventDefault()} onClick={toggle} className="min-h-11 rounded-lg px-3 text-sm text-accent">Spoiler</button>
    <button type="button" aria-pressed={preview} onClick={()=>setPreview(!preview)} className="min-h-11 rounded-lg px-3 text-sm text-muted">{preview?"Modifier":"Aperçu"}</button>
    </div>{preview?<div className="min-h-20 rounded-lg border border-border p-3"><SpoilerText text={value}/></div>:
    <textarea {...props} ref={input} value={value} onChange={e=>onValue(e.target.value)}/>}</div>;
}
