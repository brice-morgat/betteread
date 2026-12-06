import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { checkCredentials } from "@/lib/credentials";
import { authConfig } from "./auth.config";

/** Le code est renvoyé au formulaire (`result.code`). */
class TooManyAttempts extends CredentialsSignin {
  code = "rate_limited";
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      async authorize(raw, request) {
        const result = await checkCredentials(raw, request);
        if (result === "rate-limited") throw new TooManyAttempts();
        return result;
      },
    }),
  ],
});
