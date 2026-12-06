"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { primary,secondary,request } from "./client";
export function AcceptInvite({token,handle}:{token:string;handle:string|null}) {
  const router=useRouter();const [busy,setBusy]=useState(false);const [error,setError]=useState("");
  return <div className="mt-5 flex flex-wrap items-center gap-2">{handle?<button disabled={busy} className={primary} onClick={async()=>{setBusy(true);try{await request("/api/friends/accept","POST",{token});router.replace("/friends");router.refresh();}catch(e){setError((e as Error).message);setBusy(false);}}}>Accepter l’invitation</button>:
    <Link href={"/profile?invite="+token} className={primary}>Choisir mon pseudo</Link>}<Link className={secondary} href="/friends">Refuser</Link>{error&&<p role="alert" className="text-danger">{error}</p>}</div>;
}
