import type { Metadata, Viewport } from "next";
import "./globals.css";
import { RegisterSW } from "@/components/RegisterSW";

export const metadata: Metadata = {
  title: "BetterRead",
  description: "Découvrez, suivez et critiquez vos lectures.",
  appleWebApp: { capable: true, title: "BetterRead", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: "#b4532a",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr">
      <body className="min-h-dvh">
        {children}
        <RegisterSW />
      </body>
    </html>
  );
}
