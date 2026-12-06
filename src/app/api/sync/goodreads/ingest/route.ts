import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { classifyGoodreadsUrl, redactHtml, redactRecording, redactSecrets } from "@/lib/goodreadsPages";
import { ingestBookPage, ingestShelfPage } from "@/lib/ingestGoodreads";
import { corsHeaders, extractBearer, userForToken } from "@/lib/syncToken";

const MAX_HTML = 6_000_000;
const body = z.object({
  kind: z.enum(["ping", "page", "recording"]),
  url: z.string().url().max(500),
  html: z.string().max(MAX_HTML).optional(),
  own: z.boolean().optional(), // page lue par la synchro complète
  calls: z
    .array(
      z.object({
        method: z.string().max(10),
        url: z.string().max(2000),
        body: z.string().max(8000).optional(),
        action: z.string().max(100).optional(),
        status: z.number().int().optional(),
        response: z.string().max(3000).optional(),
      }),
    )
    .max(150)
    .optional(),
  // Adresses des appels réseau vues par le navigateur (sans corps): montre où partent les actions.
  resources: z
    .array(
      z.object({
        url: z.string().max(1000),
        type: z.string().max(30).optional(),
        status: z.number().int().optional(),
        at: z.number().optional(),
      }),
    )
    .max(100)
    .optional(),
});

const json = (data: unknown, status: number, origin: string | null) =>
  NextResponse.json(data, { status, headers: corsHeaders(origin) });

// Pré-vérification CORS du navigateur (la requête avec Authorization en déclenche une).
export function OPTIONS(req: Request) {
  const headers = corsHeaders(req.headers.get("origin"));
  // Chrome exige cet en-tête quand une page publique appelle un serveur local (test sur localhost).
  if (req.headers.get("access-control-request-private-network") === "true" && headers["Access-Control-Allow-Origin"]) {
    headers["Access-Control-Allow-Private-Network"] = "true";
  }
  return new Response(null, { status: 204, headers });
}

/**
 * Mode développement: si GOODREADS_CAPTURE_DIR est défini, la page reçue est enregistrée (jetons CSRF retirés)
 * pour construire et tester les extracteurs sur de vraies pages. Désactivé en l'absence de la variable.
 */
async function capture(file: string, content: string): Promise<string | null> {
  const dir = process.env.GOODREADS_CAPTURE_DIR;
  if (!dir) return null;
  const abs = path.resolve(process.cwd(), dir);
  await mkdir(abs, { recursive: true });
  await writeFile(path.join(abs, file), content, "utf8");
  return file;
}

// L'adresse d'origine est notée en tête du fichier (sans jetons): utile pour comprendre une page inattendue.
const capturePage = (kind: string, html: string, url: string) =>
  capture(`${kind}-${Date.now()}.html`, `<!-- source: ${redactSecrets(url).replace(/-->/g, "")} -->\n${redactHtml(html)}`);

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  const token = extractBearer(req.headers.get("authorization"));
  const userId = token ? await userForToken(token) : null;
  if (!userId) return json({ error: "Jeton invalide ou révoqué" }, 401, origin);

  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Requête invalide" }, 400, origin);
  const { kind, url, html } = parsed.data;

  // Seules les adresses goodreads.com sont acceptées comme source.
  if (!/^https:\/\/([a-z0-9-]+\.)*goodreads\.com\//.test(url)) {
    return json({ error: "Source non autorisée" }, 400, origin);
  }

  await db.syncLink.update({
    where: { userId_provider: { userId, provider: "goodreads" } },
    data: { status: "connected", lastSyncAt: new Date() },
  });

  if (kind === "ping") return json({ ok: true }, 200, origin);

  // Enregistrement d'appels réseau (outil de développement): conservé uniquement si la capture est activée.
  if (kind === "recording") {
    const calls = redactRecording(parsed.data.calls ?? []);
    const resources = (parsed.data.resources ?? []).map((r) => ({ ...r, url: redactSecrets(r.url) }));
    const saved = await capture(`recording-${Date.now()}.json`, JSON.stringify({ page: url, calls, resources }, null, 2));
    return json(
      {
        ok: true,
        message: saved
          ? `${calls.length} appel(s) et ${resources.length} adresse(s) réseau enregistrés pour analyse.`
          : "Reçu, mais non conservé (le mode capture n'est pas activé sur ce serveur).",
      },
      200,
      origin,
    );
  }

  if (!html) return json({ error: "Page vide" }, 400, origin);
  const pageKind = classifyGoodreadsUrl(url);

  // Mode développement uniquement (variable d'environnement): garde une copie nettoyée de la page,
  // y compris les pages pas encore prises en charge (ex. formulaire d'avis) pour apprendre leur structure.
  const saved = await capturePage(pageKind, html, url);
  const note = saved ? ` · copie gardée (${saved})` : "";
  if (saved) console.log(`[goodreads] page «${pageKind}» reçue et capturée: ${saved}`);

  try {
    if (pageKind === "book") {
      return json({ ok: true, pageKind, message: (await ingestBookPage(userId, html)).message + note }, 200, origin);
    }
    if (pageKind === "shelf") {
      const { message, stats } = await ingestShelfPage(userId, html, url, parsed.data.own);
      return json({ ok: true, pageKind, message: message + note, stats }, 200, origin);
    }
    const message = saved ? "Page enregistrée pour analyse." : "Cette page n'est pas encore prise en charge.";
    return json({ ok: true, pageKind, message }, 200, origin);
  } catch (e) {
    // Message utile (page non reconnue après un changement de Goodreads) sans exposer de détail interne.
    const message = e instanceof Error ? e.message : "Erreur d'analyse";
    return json({ ok: false, pageKind, error: message + note }, 422, origin);
  }
}
