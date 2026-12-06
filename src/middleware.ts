import NextAuth from "next-auth";
import { authConfig } from "./auth.config";

export default NextAuth(authConfig).auth;

export const config = {
  // Exclut l'API auth, les fichiers statiques, le manifest, le service worker et les icônes PWA.
  matcher: [
    "/((?!api/auth|api/health|api/register|api/sync/goodreads/ingest|api/sync/goodreads/ops|api/sync/goodreads/session|_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|icons).*)",
  ],
};
