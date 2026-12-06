export const USER_HEADER = "x-br-user";

/** L'écriture vient d'une page ouverte par un autre compte que celui de la session (onglet resté ouvert). */
export function isOtherUser(req: Request, sessionUserId: string): boolean {
  const claimed = req.headers.get(USER_HEADER);
  return claimed !== null && claimed !== sessionUserId;
}
