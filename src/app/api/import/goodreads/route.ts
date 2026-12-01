import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import { parseGoodreadsExport, type GoodreadsRow } from "@/lib/goodreadsCsv";
import { importGoodreadsRows } from "@/lib/importGoodreads";

const MAX_ROWS = 5000;
const body = z.object({ csv: z.string().min(10).max(8_000_000), dryRun: z.boolean().optional() });

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: "Non connecté" }, { status: 401 });

  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Fichier manquant ou trop volumineux." }, { status: 400 });

  let rows: GoodreadsRow[];
  try {
    rows = parseGoodreadsExport(parsed.data.csv);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Fichier illisible" }, { status: 400 });
  }
  if (rows.length === 0) return NextResponse.json({ error: "Aucun livre trouvé dans ce fichier." }, { status: 400 });
  if (rows.length > MAX_ROWS) {
    return NextResponse.json({ error: `Trop de livres (${rows.length}). Maximum ${MAX_ROWS}.` }, { status: 400 });
  }

  // Aperçu sans écriture: permet de confirmer avant d'importer.
  if (parsed.data.dryRun) {
    const count = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).length;
    return NextResponse.json({
      preview: {
        total: rows.length,
        read: count((r) => r.status === "read"),
        reading: count((r) => r.status === "reading"),
        toRead: count((r) => r.status === "to-read"),
        withReview: count((r) => r.rating !== null || !!r.review),
        customShelves: [...new Set(rows.flatMap((r) => r.customShelves))].length,
      },
    });
  }

  return NextResponse.json({ summary: await importGoodreadsRows(session.user.id, rows) });
}
