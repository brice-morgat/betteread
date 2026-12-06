// Sauvegarde de la base SQLite, sûre pendant que l'application tourne (VACUUM INTO produit une copie cohérente).
// Usage: node scripts/backup.mjs            une sauvegarde
//        node scripts/backup.mjs --daily    une sauvegarde maintenant puis toutes les 24 h
// Variables: DATABASE_URL, BACKUP_DIR (défaut ./sauvegardes), BACKUP_KEEP (défaut 14).
import { mkdir, readdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const dir = path.resolve(process.env.BACKUP_DIR || "sauvegardes");
const keep = Math.max(1, Number.parseInt(process.env.BACKUP_KEEP ?? "", 10) || 14);
// Seuls ces fichiers sont purgés: les copies «avant-restauration» sont conservées.
const NAME = /^betterread-\d{8}-\d{6}\.db$/;

async function backup() {
  await mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const file = path.join(dir, `betterread-${stamp}.db`);
  const partial = `${file}.partiel`;
  await rm(partial, { force: true });

  const db = new PrismaClient();
  try {
    await db.$executeRawUnsafe("VACUUM INTO ?", partial);
  } finally {
    await db.$disconnect();
  }

  const copy = new PrismaClient({ datasourceUrl: `file:${partial}` });
  try {
    const rows = await copy.$queryRawUnsafe("PRAGMA integrity_check");
    if (rows[0]?.integrity_check !== "ok") throw new Error("la copie ne passe pas le contrôle d'intégrité");
  } finally {
    await copy.$disconnect();
  }
  await rename(partial, file); // le nom définitif n'apparaît qu'une fois la copie vérifiée
  console.log(`Sauvegarde écrite: ${file}`);

  const old = (await readdir(dir)).filter((f) => NAME.test(f)).sort().slice(0, -keep);
  for (const f of old) await rm(path.join(dir, f));
}

if (process.argv.includes("--daily")) {
  for (;;) {
    let delay = 24 * 3600_000;
    try {
      await backup();
    } catch (e) {
      console.error("Sauvegarde échouée, nouvel essai dans une heure:", e);
      delay = 3600_000;
    }
    await new Promise((r) => setTimeout(r, delay));
  }
} else {
  await backup();
}
