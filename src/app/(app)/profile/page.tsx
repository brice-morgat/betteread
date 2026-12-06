import { auth } from "@/auth";
import { redirect } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { ProfileForm } from "@/components/social/ProfileForm";
import { ownProfile } from "@/lib/social/profiles";
export default async function Profile({searchParams}:{searchParams:Promise<{invite?:string}>}) {
  const id=(await auth())?.user?.id;
  if(!id) redirect("/login");
  const token=(await searchParams).invite;
  return <><AppHeader title="Mon profil" backHref="/settings"/><ProfileForm initial={await ownProfile(id)} returnTo={token && /^[a-zA-Z0-9_-]{43}$/.test(token) ? "/invite/"+token:undefined}/>
    <p className="mt-4 max-w-xl text-sm text-muted">Partager mon activité avec mes amis: ils voient dans leur Fil les livres que vous commencez ou terminez depuis l’application (avec votre note en étoiles) et votre objectif de lecture atteint. Jamais le texte de vos avis, vos notes de lecture, vos chapitres ni votre progression (un avis n’y figure que si vous le partagez vous-même); rien de ce qui vient de Goodreads; rien d’antérieur à l’activation. Désactivé par défaut.</p></>;
}
