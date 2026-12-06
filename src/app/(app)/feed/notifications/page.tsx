import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { AppHeader } from "@/components/AppHeader";
import { FeedTabs } from "@/components/social/FeedTabs";
import { NotificationList } from "@/components/social/NotificationList";
import { listNotifications, unreadCount } from "@/lib/social/notifications";

export const dynamic = "force-dynamic";

export default async function Notifications() {
  const id = (await auth())?.user?.id;
  if (!id) redirect("/login");
  const page = await listNotifications(id);
  const unread = await unreadCount(id);
  return (
    <>
      <AppHeader title="Notifications" backHref="/feed" />
      <FeedTabs current="notifications" unread={unread} />
      <div className="max-w-xl">
        <NotificationList initial={page} />
      </div>
    </>
  );
}
