import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { db } from "@/lib/db";

const schema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  email: z.string().email(),
  password: z.string().min(8).max(200),
});

export async function POST(req: Request) {
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Email valide et mot de passe de 8 caractères minimum requis." },
      { status: 400 },
    );
  }
  const email = parsed.data.email.toLowerCase();
  if (await db.user.findUnique({ where: { email } })) {
    return NextResponse.json({ error: "Un compte existe déjà avec cet email." }, { status: 409 });
  }
  const passwordHash = await bcrypt.hash(parsed.data.password, 12);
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
  return NextResponse.json({ ok: true }, { status: 201 });
}
