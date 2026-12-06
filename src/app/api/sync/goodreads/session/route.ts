import { NextResponse } from "next/server";
import { z } from "zod";
import { GoodreadsError } from "@/lib/goodreadsClient";
import { saveSession, SessionRejected } from "@/lib/goodreadsServerSync";
import { userFromRequest } from "@/lib/syncToken";

// Noms et valeurs sans séparateur ni retour à la ligne: ils sont recopiés dans l'en-tête «Cookie».
const body = z.object({
  cookies: z
    .array(
      z.object({
        name: z.string().regex(/^[^\s;=,]{1,100}$/),
        value: z.string().regex(/^[\x21\x23-\x3a\x3c-\x7e"]{0,4000}$/),
      }),
    )
    .min(1)
    .max(80),
});

const json = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

/** Réception de la session Goodreads envoyée par l'extension (jeton de synchro, sans en-têtes CORS). */
export async function POST(req: Request) {
  const userId = await userFromRequest(req);
  if (!userId) return json({ error: "Code de connexion invalide ou révoqué." }, 401);
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Cookies illisibles." }, 400);

  try {
    const cookies = Object.fromEntries(parsed.data.cookies.map((c) => [c.name, c.value]));
    const { confirmed } = await saveSession(userId, cookies);
    return json({
      ok: true,
      message: confirmed
        ? "Session enregistrée. Lancez « Synchroniser » dans BetterRead."
        : "Session enregistrée. Confirmez votre compte Goodreads dans les Réglages de BetterRead.",
    });
  } catch (e) {
    if (e instanceof SessionRejected) return json({ error: e.message }, e.status);
    if (e instanceof GoodreadsError) return json({ error: e.message }, 502);
    console.error("[goodreads] enregistrement de session:", e instanceof Error ? e.message : "erreur inconnue");
    return json({ error: "Enregistrement impossible." }, 500);
  }
}
