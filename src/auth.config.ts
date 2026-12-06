import type { NextAuthConfig } from "next-auth";

// Config sans accès base de données: utilisable dans le middleware (edge).
export const authConfig = {
  pages: { signIn: "/login" },
  session: { strategy: "jwt" },
  providers: [],
  callbacks: {
    authorized({ auth, request: { nextUrl } }) {
      const loggedIn = !!auth?.user;
      const isPublic =
        nextUrl.pathname === "/login" || nextUrl.pathname === "/register";
      if (isPublic) {
        return loggedIn ? Response.redirect(new URL("/", nextUrl)) : true;
      }
      // Une API doit répondre 401, pas rediriger: la file hors ligne prendrait la page /login pour un envoi réussi.
      if (!loggedIn && nextUrl.pathname.startsWith("/api/")) {
        return Response.json({ error: "Non connecté" }, { status: 401 });
      }
      return loggedIn;
    },
    jwt({ token, user }) {
      if (user?.id) token.id = user.id;
      return token;
    },
    session({ session, token }) {
      if (token.id && session.user) session.user.id = token.id as string;
      return session;
    },
  },
} satisfies NextAuthConfig;
