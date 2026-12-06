"use client";

import { useState } from "react";
import Link from "next/link";
import { signIn } from "next-auth/react";
import type { RegistrationMode } from "@/lib/invite";

export function AuthForm({
  mode,
  registration = "open",
  destination = "/",
}: {
  mode: "login" | "register";
  registration?: RegistrationMode;
  destination?: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [visible, setVisible] = useState(false);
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
    window.location.assign(destination);
  }

  const input =
    "w-full rounded-lg border border-border bg-surface px-3 py-2.5 text-base outline-none focus:border-accent";

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-6 py-[max(2rem,var(--safe-t))]">
      <h1 className="font-serif text-3xl font-semibold">BetterRead</h1>
      <p className="mt-1 mb-8 text-muted">
        {isLogin ? "Content de vous revoir." : "Créez votre bibliothèque."}
      </p>
      {!isLogin && registration === "closed" ? (
        <p className="text-muted">Les inscriptions sont fermées. Demandez à la personne qui gère ce site.</p>
      ) : (
        <form onSubmit={onSubmit} className="space-y-3">
          {!isLogin && <input name="name" placeholder="Prénom" className={input} autoComplete="name" />}
          <input name="email" type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" enterKeyHint="next" aria-label="Adresse e-mail" required placeholder="Adresse e-mail" className={input} autoComplete="email" />
          <div className="relative">
          <input
            name="password"
            type={visible ? "text" : "password"}
            aria-label="Mot de passe"
            required
            minLength={8}
            placeholder="Mot de passe"
            className={`${input} pr-24`}
            autoComplete={isLogin ? "current-password" : "new-password"}
          />
          <button type="button" onClick={() => setVisible(!visible)} aria-pressed={visible} aria-label="Afficher le mot de passe"
            className="absolute inset-y-0 right-1 min-h-11 rounded-lg px-3 text-sm text-accent">{visible ? "Masquer" : "Afficher"}</button>
          </div>
          {!isLogin && registration === "invite" && (
            <input name="invite" required placeholder="Code d'invitation" className={input} autoComplete="off" />
          )}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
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
        <Link href={`${isLogin ? "/register" : "/login"}${destination === "/" ? "" : `?callbackUrl=${encodeURIComponent(destination)}`}`} className="inline-flex min-h-11 items-center text-accent underline">
          {isLogin ? "S'inscrire" : "Se connecter"}
        </Link>
      </p>
    </main>
  );
}
