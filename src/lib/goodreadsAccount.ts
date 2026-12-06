/** Identifiant d'un compte Goodreads, depuis l'adresse du profil, d'une étagère, ou le numéro seul. */
export function parseGoodreadsUserId(input: string): string | null {
  const m = input.trim().match(/^(?:(?:https?:\/\/)?(?:www\.)?goodreads\.com\/(?:user\/show|review\/list)\/)?(\d+)(?:$|[-/?#.])/);
  return m ? m[1] : null;
}

/**
 * N'importer que l'étagère du compte que l'utilisateur a confirmé dans les Réglages. Un identifiant seulement repéré
 * (y compris par une ancienne version, depuis n'importe quelle étagère visitée) ne suffit pas.
 * `own`: page lue par la synchro complète; tant qu'aucun compte n'est connu, il est proposé à la confirmation.
 */
export function checkShelfOwner(
  account: { id: string | null; confirmed: boolean },
  url: string,
  own: boolean,
): { ok: true } | { ok: false; error: string; suggest: string | null } {
  const id = new URL(url).pathname.match(/^\/review\/list\/(\d+)/)?.[1] ?? null;
  if (account.id && account.confirmed) {
    if (id === account.id) return { ok: true };
    return { ok: false, suggest: null, error: "Étagère non importée: ce n'est pas celle de votre compte Goodreads (voir Réglages)." };
  }
  return {
    ok: false,
    suggest: own && !account.id ? id : null,
    error: "Étagère non importée: confirmez d'abord votre compte Goodreads dans les Réglages.",
  };
}
