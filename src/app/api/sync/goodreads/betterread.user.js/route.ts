import { auth } from "@/auth";
import { publicOrigin } from "@/lib/appUrl";
import { buildUserscript } from "@/lib/bookmarklet";
import { currentSyncToken } from "@/lib/syncToken";

/**
 * Script automatique personnalisé (contient votre jeton). Réservé à l'utilisateur connecté.
 * Le nom se termine par «.user.js»: Tampermonkey, Violentmonkey et Userscripts proposent alors de l'installer.
 */
export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user?.id) return new Response("Non connecté", { status: 401 });
  const token = await currentSyncToken(session.user.id);
  if (!token) {
    return new Response("Générez d'abord un jeton dans Réglages → Goodreads.", { status: 404 });
  }
  return new Response(buildUserscript(publicOrigin(req), token), {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "no-store", // contient un secret
    },
  });
}
