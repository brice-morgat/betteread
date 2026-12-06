import type { Metadata, Viewport } from "next";
import "./globals.css";
import { RegisterSW } from "@/components/RegisterSW";
import { THEME_COLOR_HEX, getAccent, getTheme } from "@/lib/theme";

export const metadata: Metadata = {
  title: "BetterRead",
  description: "Découvrez, suivez et critiquez vos lectures.",
  icons: { apple: "/icons/180" },
  appleWebApp: { capable: true, title: "BetterRead", statusBarStyle: "default" },
};

export async function generateViewport(): Promise<Viewport> {
  const theme = await getTheme();
  return {
    themeColor:
      theme === "auto"
        ? [
            { media: "(prefers-color-scheme: light)", color: THEME_COLOR_HEX.light },
            { media: "(prefers-color-scheme: dark)", color: THEME_COLOR_HEX.dark },
          ]
        : THEME_COLOR_HEX[theme],
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
  };
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const [theme, accent] = await Promise.all([getTheme(), getAccent()]);
  return (
    <html lang="fr" data-theme={theme} data-accent={accent}>
      <body className="min-h-dvh">
        {children}
        <RegisterSW />
      </body>
    </html>
  );
}
