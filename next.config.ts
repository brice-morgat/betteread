import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Permet de construire/tester dans un dossier séparé sans écraser celui d'un `next dev` en cours.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  poweredByHeader: false,
  // En-têtes de sécurité prudents. Volontairement absents: CSP, Cross-Origin-Opener-Policy et
  // Cross-Origin-Resource-Policy, qui casseraient la fenêtre Goodreads ou les envois depuis goodreads.com.
  // HSTS est posé par le proxy HTTPS (Caddyfile).
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
