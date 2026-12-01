import { Nav } from "@/components/Nav";
import { SyncManager } from "@/components/SyncManager";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="md:pl-56">
      <SyncManager />
      <Nav />
      <main className="mx-auto max-w-6xl px-5 pt-6 pb-24 md:pb-10">{children}</main>
    </div>
  );
}
