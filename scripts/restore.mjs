// Remet une sauvegarde à la place de la base. L'APPLICATION DOIT ÊTRE ARRÊTÉE (voir docs/DEPLOIEMENT.md).
// Usage: node scripts/restore.mjs <fichier>      (sans fichier: liste les sauvegardes)
// La base remplacée est d'abord mise de côté dans le dossier des sauvegardes.
import { copyFile, mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const dir = path.resolve(process.env.BACKUP_DIR || "sauvegardes");
const url = process.env.DATABASE_URL ?? "";
if (!url.startsWith("file:")) throw new Error("DATABASE_URL doit désigner un fichier SQLite (file:…).");
// Comme Prisma: un chemin relatif part du dossier prisma/.
const target = path.resolve("prisma", url.slice(5).split("?")[0]);

const exists = (f) => stat(f).then(() => true, () => false);

const arg = process.argv[2];
if (!arg) {
  const files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith(".db")).sort();
  console.log(files.length ? files.join("\n") : `Aucune sauvegarde dans ${dir}`);
  process.exit(0);
}

const source = path.resolve(dir, arg);
if (!(await exists(source))) throw new Error(`Sauvegarde introuvable: ${source}`);
const check = new PrismaClient({ datasourceUrl: `file:${source}` });
try {
  const rows = await check.$queryRawUnsafe("PRAGMA integrity_check");
  if (rows[0]?.integrity_check !== "ok") throw new Error("Cette sauvegarde est abîmée: rien n'a été modifié.");
  await check.$queryRawUnsafe('SELECT count(*) FROM "User"'); // bien une base BetterRead
} finally {
  await check.$disconnect();
}

await mkdir(dir, { recursive: true });
const aside = path.join(dir, `avant-restauration-${Date.now()}`);
// Le journal éventuel suit sa base: il fait partie de l'état mis de côté, et ne doit pas s'appliquer à la nouvelle.
for (const suffix of ["", "-journal", "-wal", "-shm"]) {
  if (!(await exists(target + suffix))) continue;
  await copyFile(target + suffix, `${aside}.db${suffix}`);
  await rm(target + suffix);
}
await copyFile(source, target);
console.log(`Base restaurée depuis ${source}`);
console.log(`Ancienne base conservée: ${aside}.db`);
