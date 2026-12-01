import { NextResponse } from "next/server";
import { z } from "zod";
import { recordResults } from "@/lib/syncOps";
import { corsHeaders, userFromRequest } from "@/lib/syncToken";

const body = z.object({
  results: z
    .array(z.object({ id: z.string().max(40), status: z.number().int(), body: z.string().max(6000) }))
    .max(50),
});

export function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get("origin")) });
}

/** Le favori renvoie ce que Goodreads a répondu; le serveur décide si c'est réussi, à refaire ou refusé. */
export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  const headers = corsHeaders(origin);
  const userId = await userFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Jeton invalide ou révoqué" }, { status: 401, headers });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Requête invalide" }, { status: 400, headers });
  return NextResponse.json(await recordResults(userId, parsed.data.results), { headers });
}
