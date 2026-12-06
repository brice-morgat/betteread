import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { ProfileForm } from "@/components/social/ProfileForm";
import { ownProfile } from "@/lib/social/profiles";
export default async function Profile({searchParams}:{searchParams:Promise<{invite?:string}>}) {
  const id=(await auth())?.user?.id;
  if(!id) redirect("/login");
  const token=(await searchParams).invite;
  return <><AppHeader title="Mon profil" backHref="/settings"/><ProfileForm initial={await ownProfile(id)} returnTo={token && /^[a-zA-Z0-9_-]{43}$/.test(token) ? "/invite/"+token:undefined}/></>;
}
