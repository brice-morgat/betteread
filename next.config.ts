import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Permet de construire/tester dans un dossier séparé sans écraser celui d'un `next dev` en cours.
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
