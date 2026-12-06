import bcrypt from "bcryptjs";
import { z } from "zod";
import { clientIp } from "./clientIp";
import { db } from "./db";
import { startLoginAttempt } from "./loginLimit";

const schema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(200),
});

/**
 * Vérification des identifiants, appelée par `authorize` de NextAuth: tout essai de connexion passe par ici,
 * y compris un POST direct sur /api/auth/callback/credentials.
 */
export async function checkCredentials(raw: unknown, request: Request) {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return null;
  const email = parsed.data.email.toLowerCase();

  const attempt = startLoginAttempt(email, clientIp(request.headers));
  if (!attempt) return "rate-limited" as const;

  const user = await db.user.findUnique({ where: { email } });
  if (!user) return null;
  const ok = await bcrypt.compare(parsed.data.password, user.passwordHash);
  if (!ok) return null;
  attempt.succeeded();
  return { id: user.id, email: user.email, name: user.name };
}
