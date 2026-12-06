import { notFound,redirect } from "next/navigation";
import { auth } from "@/auth";
import { previewInvite,ownProfile } from "@/lib/social/profiles";
import { SocialError,limit } from "@/lib/social/http";
import { AcceptInvite } from "@/components/social/AcceptInvite";
import { AppHeader } from "@/components/AppHeader";
export default async function Invite({params}:{params:Promise<{token:string}>}){
  const {token}=await params;
  if(!/^[a-zA-Z0-9_-]{43}$/.test(token))notFound();
  const id=(await auth())?.user?.id;if(!id)redirect("/login?callbackUrl="+encodeURIComponent("/invite/"+token));
  limit("preview:"+id,120);
  const [inviter,profile]=await Promise.all([previewInvite(token,id).catch(e=>{if(e instanceof SocialError&&e.status===404)notFound();throw e;}),ownProfile(id)]);
  return <><AppHeader title="Invitation" backHref="/friends"/><section className="max-w-lg rounded-2xl border border-border bg-surface p-6"><h2 className="font-serif text-2xl">{inviter.name||inviter.handle} vous invite à lire ensemble.</h2><p className="mt-2 text-muted">@{inviter.handle}</p><AcceptInvite token={token} handle={profile.handle}/></section></>;
}
