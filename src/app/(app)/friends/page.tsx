import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { db } from "@/lib/db";
import { AppHeader } from "@/components/AppHeader";
import { FriendList } from "@/components/social/FriendList";
import { friendsPage, activeInvites, ownProfile } from "@/lib/social/profiles";
export default async function Friends(){
  const id=(await auth())?.user?.id;if(!id)redirect("/login");
  const [friends,profile,invites,blocks]=await Promise.all([friendsPage(id),ownProfile(id),
    db.friendInvite.findMany({where:activeInvites(id),select:{id:true,expiresAt:true},take:5}),
    db.block.findMany({where:{blockerId:id},select:{blocked:{select:{id:true,handle:true}}},orderBy:{id:"asc"},take:50})]);
  return <><AppHeader title="Mes amis" backHref="/profile"/><FriendList handle={profile.handle} initial={friends} active={invites} blocked={blocks.map(b=>b.blocked)}/></>;
}
