"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Portrait,type Person } from "./Portrait";
import { primary,secondary,request,field } from "./client";
import { Sheet } from "../Sheet";

type Invite = {id:string;expiresAt:string|Date};
export function FriendList({initial,active,handle,blocked}:{initial:{items:Person[];next:string|null};active:Invite[];handle:string|null;blocked:{id:string;handle:string|null}[]}) {
  const router=useRouter();
  const [page,setPage]=useState(initial);
  const [invites,setInvites]=useState(active);
  const [url,setUrl]=useState("");
  const [inviteOpen,setInviteOpen]=useState(false);
  const [selected,setSelected]=useState<Person|null>(null);
  const [busy,setBusy]=useState(false);
  const [info,setInfo]=useState("");
  const [error,setError]=useState("");
  async function run(fn:()=>Promise<void>) {
    setBusy(true);setError("");setInfo("");
    try { await fn(); } catch(e){setError((e as Error).message);} finally{setBusy(false);}
  }
  const feedback=<>{error&&<p role="alert" className="text-danger">{error}</p>}{info&&<p role="status">{info}</p>}</>;
  async function remove(block:boolean) {
    if(!selected || !confirm((block?"Bloquer":"Retirer")+" @"+selected.handle+" ?")) return;
    await run(async()=>{await request(block?"/api/blocks":"/api/friends/"+selected.id,block?"POST":"DELETE",block?{userId:selected.id}:undefined);
      setPage(old=>({...old,items:old.items.filter(p=>p.id!==selected.id)}));setSelected(null);router.refresh();});
  }
  return <div className="max-w-xl space-y-5">
    <div className="flex flex-wrap gap-2">{handle ? <button className={primary} onClick={()=>{setError("");setInfo("");setInviteOpen(true);}}>Inviter un proche</button>:<Link href="/profile" className={primary}>Choisir mon pseudo</Link>}
    </div>
    {page.items.length ? <ul className="divide-y divide-border rounded-2xl border border-border bg-surface px-4">{page.items.map(p=><li key={p.id} className="flex min-h-16 items-center gap-2">
      <Link href={"/u/"+p.handle} className="flex min-h-14 min-w-0 flex-1 items-center gap-3"><Portrait person={p}/><span className="min-w-0"><strong className="block truncate">{p.name || p.handle}</strong><span className="text-sm text-muted">@{p.handle}</span></span></Link>
      <button className="h-11 w-11" aria-label={"Gérer l’amitié avec "+p.handle} onClick={()=>setSelected(p)}>•••</button></li>)}</ul>:
      <p className="rounded-2xl border border-border bg-surface p-5 text-muted">Invitez un ami pour échanger sur vos lectures.</p>}
    {page.next&&<button className={secondary} disabled={busy} onClick={()=>void run(async()=>{const more=await request<typeof initial>("/api/friends?cursor="+page.next);setPage({...more,items:[...page.items,...more.items]});})}>Afficher la suite</button>}
    {blocked.length>0&&<details><summary className="min-h-11 cursor-pointer">Comptes bloqués</summary>{blocked.map(p=><div key={p.id} className="flex items-center justify-between gap-2"><span>@{p.handle}</span><button className={secondary} disabled={busy} onClick={()=>void run(async()=>{await request("/api/blocks/"+p.id,"DELETE");router.refresh();})}>Débloquer</button></div>)}</details>}
    {!inviteOpen&&!selected&&feedback}
    <Sheet open={inviteOpen} title="Inviter un proche" onClose={()=>setInviteOpen(false)}><div className="space-y-3"><p>Chaque lien est valable sept jours pour une seule personne.</p>
      <button disabled={busy} className={primary} onClick={()=>void run(async()=>{const result=await request<{path:string}>("/api/friends/invite","POST");setUrl(new URL(result.path,location.origin).href);setInvites(await request<Invite[]>("/api/friends/invite"));})}>Créer un lien</button>
      {url&&<><input aria-label="Lien d’invitation" readOnly value={url} onFocus={e=>e.target.select()} className={field}/><div className="flex flex-wrap gap-2"><button className={secondary} onClick={()=>void run(async()=>{await navigator.clipboard.writeText(url);setInfo("Lien copié.");})}>Copier</button>
      {typeof navigator!=="undefined"&&!!navigator.share&&<button className={secondary} onClick={()=>void run(()=>navigator.share({url,title:"Invitation BetterRead"}))}>Partager</button>}</div></>}
      {invites.map(i=><div key={i.id} className="flex items-center justify-between gap-3"><span className="text-sm">Expire le {new Date(i.expiresAt).toLocaleDateString("fr-FR")}</span><button disabled={busy} className={secondary} onClick={()=>void run(async()=>{await request("/api/friends/invite/"+i.id,"DELETE");setInvites(invites.filter(x=>x.id!==i.id));setUrl("");})}>Révoquer</button></div>)}{feedback}</div></Sheet>
    <Sheet open={!!selected} title={"Gérer @"+(selected?.handle??"")} onClose={()=>setSelected(null)}><div className="flex flex-col gap-2"><button disabled={busy} className={secondary} onClick={()=>void remove(false)}>Retirer de mes amis</button><button disabled={busy} className={secondary+" text-danger"} onClick={()=>void remove(true)}>Bloquer</button>{feedback}</div></Sheet>
  </div>;
}
