import Link from "next/link";
import { UnreadBadge } from "@/components/UnreadBadge";

/** Sous-onglets du Fil: activité des amis / notifications (cibles de 44 px). */
export function FeedTabs({ current, unread }: { current: "feed" | "notifications"; unread: number }) {
  const tab = (id: typeof current, href: string, label: string, badge = 0) => (
    <Link
      href={href}
      aria-current={current === id ? "page" : undefined}
      className={`flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg px-3 text-sm ${current === id ? "bg-surface font-medium text-foreground shadow-sm" : "text-muted"}`}
    >
      {label}
      <UnreadBadge count={badge} inline />
    </Link>
  );
  return (
    <nav aria-label="Sections du fil" className="mb-4 flex max-w-xl gap-1 rounded-xl bg-border/40 p-1">
      {tab("feed", "/feed", "Activité")}
      {tab("notifications", "/feed/notifications", "Notifications", unread)}
    </nav>
  );
}
