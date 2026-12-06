"use client";
import { useState } from "react";
import Link from "next/link";
import { Portrait,type Person } from "./Portrait";
import { avatarBlob,field,primary,request,secondary } from "./client";

export function ProfileForm({initial, returnTo}:{initial:Person & { activityVisibility:string };returnTo?:string}) {
  const [person,setPerson] = useState(initial);
  const [bio,setBio] = useState(person.bio ?? "");
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [error,setError] = useState("");
  async function save(action:()=>Promise<void>, text:string) {
    setBusy(true);setError("");setMessage("");
    try { await action();setMessage(text); } catch(e) {setError((e as Error).message);} finally { setBusy(false); }
  }
  async function photo(file?:File) {
    await save(async () => {
      if(file) await request("/api/profile/avatar","POST",await avatarBlob(file));
      else await request("/api/profile/avatar","DELETE");
      setPerson(await request<typeof initial>("/api/profile"));
    },"Photo mise à jour.");
  }
  return <div className="max-w-xl space-y-5">
    <div className="flex items-center gap-4"><Portrait person={person} large/><div className="flex flex-wrap gap-2">
      <label className={secondary+" relative cursor-pointer focus-within:ring-2 focus-within:ring-accent"}>Changer la photo<input aria-label="Changer la photo" disabled={busy} type="file" accept="image/*" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)void photo(f);}}/></label>
      {person.avatar && <button className={secondary} disabled={busy} onClick={()=>void photo()}>Supprimer la photo</button>}
    </div></div>
    <form className="space-y-4 rounded-2xl border border-border bg-surface p-5" onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);
      void save(async()=>{setPerson(await request<typeof initial>("/api/profile","PUT",{handle:form.get("handle"), name:form.get("name"),bio,
        activityVisibility:form.has("activity")?"friends":"private"}));},"Profil enregistré.");}}>
      <label className="block font-medium">Pseudo<input className={field} name="handle" defaultValue={person.handle??""} required maxLength={24} minLength={3} pattern="[a-zA-Z0-9_]{3,24}" autoCapitalize="none" spellCheck={false} autoComplete="nickname"/></label>
      <label className="block font-medium">Nom affiché<input name="name" className={field} defaultValue={person.name??""} maxLength={60}/></label>
      <label className="block font-medium">À propos<textarea className={field} value={bio} onChange={e=>setBio(e.target.value)} maxLength={200} rows={3}/><span className="block text-right text-xs text-muted">{bio.length}/200</span></label>
      <label className="flex min-h-11 items-center gap-3"><input type="checkbox" name="activity" defaultChecked={person.activityVisibility==="friends"}/>Partager mes lectures commencées et terminées avec mes amis</label>
      <button className={primary} disabled={busy}>Enregistrer mon profil</button>
    </form>
    {error&&<p role="alert" className="text-danger">{error}</p>}{message&&<p role="status">{message}</p>}
    <Link href={returnTo || "/friends"} className={secondary}>{returnTo ? "Revenir à l’invitation" : "Mes amis"}</Link>
  </div>;
}
