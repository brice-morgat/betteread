import { auth } from "@/auth";
import { AppNav } from "@/components/AppNav";
import { AutoServerSync } from "@/components/AutoServerSync";
import { SyncManager } from "@/components/SyncManager";
import { hasSession } from "@/lib/goodreadsSession";
import { getNavItems } from "@/lib/navItems";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  const direct = !!session?.user?.id && (await hasSession(session.user.id));
  // Items futurs (Fil, Progrès): s'activent ici quand leur lot est livré, ex. getNavItems({ feed: true }); pastilles: badges={{ feed: n }}.
  const items = getNavItems({ stats: true });
  return (
    // Décalage du contenu selon la famille: téléphone = barre basse, tablette = rail 80 px, bureau = barre latérale 224 px.
    <div className="md:pl-[calc(5rem+var(--safe-l))] xl:pl-[calc(14rem+var(--safe-l))]">
      <SyncManager userId={session?.user?.id ?? ""} />
      {direct && <AutoServerSync />}
      <AppNav items={items} />
      <main className="mx-auto max-w-6xl pl-[max(1.25rem,var(--safe-l))] pr-[max(1.25rem,var(--safe-r))] pt-[calc(var(--safe-t)+1.5rem)] pb-[calc(3.5rem+var(--safe-b)+1.5rem)] md:pl-8 md:pr-[max(2rem,var(--safe-r))] md:pb-10 xl:px-10">
        {children}
      </main>
    </div>
  );
}
