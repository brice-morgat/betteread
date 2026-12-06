import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { AppHeader } from "@/components/AppHeader";
import { FeedList } from "@/components/social/FeedList";
import { FeedTabs } from "@/components/social/FeedTabs";
import { listFeed } from "@/lib/social/activity";
import { unreadCount } from "@/lib/social/notifications";

export const dynamic = "force-dynamic";

export default async function Feed() {
  const id = (await auth())?.user?.id;
  if (!id) redirect("/login");
  const [page, unread] = await Promise.all([listFeed(id), unreadCount(id)]);
  return (
    <>
      <AppHeader title="Fil" />
      <FeedTabs current="feed" unread={unread} />
      <div className="max-w-xl">
        <FeedList initial={page} />
      </div>
    </>
  );
}
