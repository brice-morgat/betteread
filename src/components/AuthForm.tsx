"use client";

import { useState } from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import type { RegistrationMode } from "@/lib/invite";

export function AuthForm({
  mode,
  registration = "open",
}: {
  mode: "login" | "register";
  registration?: RegistrationMode;
}) {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const isLogin = mode === "login";

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));

    if (!isLogin) {
      const res = await fetch("/api/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: String(form.get("name") || "") || undefined,
          email,
          password,
          invite: String(form.get("invite") || "") || undefined,
        }),
      });
      if (!res.ok) {
        setError((await res.json().catch(() => null))?.error ?? "Inscription impossible.");
        setLoading(false);
        return;
      }
    }

    const result = await signIn("credentials", { email, password, redirect: false });
    if (result?.error) {
      setError(
        result.code === "rate_limited"
          ? "Trop d'essais. Réessayez dans 15 minutes."
          : "Email ou mot de passe incorrect.",
      );
      setLoading(false);
      return;
    }
    window.location.href = "/";
  }

  const input =
    "w-full rounded-lg border border-border bg-surface px-3 py-2.5 text-base outline-none focus:border-accent";

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6">
      <h1 className="font-serif text-3xl font-semibold">BetterRead</h1>
      <p className="mt-1 mb-8 text-muted">
        {isLogin ? "Content de vous revoir." : "Créez votre bibliothèque."}
      </p>
      {!isLogin && registration === "closed" ? (
        <p className="text-muted">Les inscriptions sont fermées. Demandez à la personne qui gère ce site.</p>
      ) : (
        <form onSubmit={onSubmit} className="space-y-3">
          {!isLogin && <input name="name" placeholder="Prénom" className={input} autoComplete="name" />}
          <input name="email" type="email" required placeholder="Email" className={input} autoComplete="email" />
          <input
            name="password"
            type="password"
            required
            minLength={8}
            placeholder="Mot de passe (8 caractères min.)"
            className={input}
            autoComplete={isLogin ? "current-password" : "new-password"}
          />
          {!isLogin && registration === "invite" && (
            <input name="invite" required placeholder="Code d'invitation" className={input} autoComplete="off" />
          )}
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <button
            disabled={loading}
            className="w-full rounded-lg bg-accent px-3 py-2.5 font-medium text-accent-foreground disabled:opacity-60"
          >
            {loading ? "…" : isLogin ? "Se connecter" : "Créer mon compte"}
          </button>
        </form>
      )}
      <p className="mt-6 text-sm text-muted">
        {isLogin ? "Pas encore de compte ? " : "Déjà inscrit ? "}
        <Link href={isLogin ? "/register" : "/login"} className="text-accent underline">
          {isLogin ? "S'inscrire" : "Se connecter"}
        </Link>
      </p>
    </main>
  );
}
