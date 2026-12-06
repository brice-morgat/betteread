/** Seule la route d'invitation est reprise après connexion ou création du compte. */
export function inviteDestination(callback: string | string[] | undefined) {
  if (typeof callback !== "string") return "/";
  try {
    const { pathname } = new URL(callback, "https://betterread.invalid");
    return /^\/invite\/[A-Za-z0-9_-]{43}$/.test(pathname) ? pathname : "/";
  } catch {
    return "/";
  }
}
