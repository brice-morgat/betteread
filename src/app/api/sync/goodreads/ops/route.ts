import { NextResponse } from "next/server";
import { pendingWork } from "@/lib/syncOps";
import { corsHeaders, userFromRequest } from "@/lib/syncToken";

// Pré-vérification CORS (la requête avec Authorization en déclenche une).
export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get("origin")) });
}

/** Ce que le favori doit faire maintenant: pages à renvoyer, puis requêtes à exécuter dans le navigateur. */
export async function GET(req: Request) {
  const origin = req.headers.get("origin");
  const userId = await userFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Jeton invalide ou révoqué" }, { status: 401, headers: corsHeaders(origin) });
  return NextResponse.json(await pendingWork(userId), { headers: { ...corsHeaders(origin), "Cache-Control": "no-store" } });
}
