import { auth } from "@/auth";
import { notFound } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { Portrait } from "@/components/social/Portrait";
import { db } from "@/lib/db";
import { profileFields } from "@/lib/social/profiles";
import { canSeeProfile } from "@/lib/social/access";
export default async function PublicProfile({params}:{params:Promise<{handle:string}>}) {
  const id=(await auth())?.user?.id;
  const person=await db.user.findUnique({where:{handle:(await params).handle},select:profileFields});
  if(!id||!person||!await canSeeProfile(id,person.id))notFound();
  return <><AppHeader title="Profil de lecture" backHref="/friends"/><article className="max-w-xl rounded-2xl border border-border bg-surface p-6">
    <Portrait person={person} large/><h2 className="mt-4 break-words font-serif text-3xl">{person.name || person.handle}</h2><p className="text-muted">@{person.handle}</p><p className="mt-4 whitespace-pre-wrap break-words">{person.bio}</p></article></>;
}
