import bcrypt from "bcryptjs";
import { z } from "zod";
import { clientIp } from "./clientIp";
import { db } from "./db";
import { inviteMatches, registrationMode } from "./invite";
import { RateLimiter } from "./rateLimit";

const schema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  email: z.string().email().max(254),
  password: z.string().min(8).max(200),
});

// Sur une heure. Compte aussi les codes d'invitation faux: c'est ce qui empêche de les essayer en boucle.
// Sans adresse client fiable (voir clientIp), le compteur est commun à tous, donc plus large.
const limiter = new RateLimiter(60 * 60_000);
const PER_IP = 10;
const SHARED = 60;

const fail = (error: string, status: number) => Response.json({ error }, { status });
const duplicate = () => fail("Un compte existe déjà avec cet email.", 409);

/** POST /api/register (dans lib pour être testé sans Next). */
export async function register(req: Request) {
  const mode = registrationMode();
  if (mode === "closed") return fail("Les inscriptions sont fermées.", 403);

  const ip = clientIp(req.headers);
  const key = ip ?? "shared";
  if (limiter.isBlocked(key, ip ? PER_IP : SHARED)) {
    return fail("Trop d'essais. Réessayez dans une heure.", 429);
  }
  limiter.add(key);

  const body: unknown = await req.json().catch(() => null);
  // Le code est vérifié avant tout le reste: sans lui, on n'apprend rien (pas même si un email a un compte).
  if (mode === "invite" && !inviteMatches((body as { invite?: unknown } | null)?.invite)) {
    return fail("Code d'invitation incorrect.", 403);
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) return fail("Email valide et mot de passe de 8 caractères minimum requis.", 400);

  const email = parsed.data.email.toLowerCase();
  if (await db.user.findUnique({ where: { email } })) return duplicate();
  const passwordHash = await bcrypt.hash(parsed.data.password, 12);
  try {
    await db.user.create({
      data: {
        email,
        name: parsed.data.name,
        passwordHash,
        // Étagères par défaut
        shelves: {
          create: [
            { name: "À lire", kind: "to-read" },
            { name: "En cours", kind: "reading" },
            { name: "Lus", kind: "read" },
          ],
        },
      },
    });
  } catch (e) {
    // Deux inscriptions simultanées avec le même email: la contrainte d'unicité tranche (code Prisma P2002).
    if ((e as { code?: string }).code === "P2002") return duplicate();
    throw e;
  }
  return Response.json({ ok: true }, { status: 201 });
}
