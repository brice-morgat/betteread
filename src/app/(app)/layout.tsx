import { auth } from "@/auth";
import { AutoServerSync } from "@/components/AutoServerSync";
import { Nav } from "@/components/Nav";
import { SyncManager } from "@/components/SyncManager";
import { hasSession } from "@/lib/goodreadsSession";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  const direct = !!session?.user?.id && (await hasSession(session.user.id));
  return (
    <div className="md:pl-56">
      <SyncManager userId={session?.user?.id ?? ""} />
      {direct && <AutoServerSync />}
      <Nav />
      <main className="mx-auto max-w-6xl px-5 pt-6 pb-24 md:pb-10">{children}</main>
    </div>
  );
}
