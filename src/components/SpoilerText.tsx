"use client";
import {useState} from "react";
import {parseSpoilers} from "@/lib/spoilers";
function Passage({text}:{text:string}){
  const [shown,setShown]=useState(false);
  return <button type="button" aria-expanded={shown} aria-label={shown?undefined:"Spoiler masqué, activer pour révéler"} onClick={()=>setShown(!shown)} className="min-h-11 max-w-full whitespace-pre-wrap break-words rounded-lg border border-dashed border-accent/60 bg-accent/10 px-2 text-left text-sm">{shown?text:"Spoiler masqué"}</button>;
}
export function SpoilerText({text}:{text:string}){
  return <span className="whitespace-pre-wrap break-words">{parseSpoilers(text).map((s,i)=>s.kind==="spoiler"?<Passage key={i+s.value} text={s.value}/>:s.value)}</span>;
}
