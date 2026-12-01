/** fetch JSON avec timeout et cache serveur d'1h (quotas + rapidité). */
export async function getJson<T>(url: string, revalidate = 3600): Promise<T> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(7000),
    next: { revalidate },
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return (await res.json()) as T;
}

export function toIsbn13(list: unknown): string | undefined {
  if (!Array.isArray(list)) return undefined;
  return list.find((x): x is string => typeof x === "string" && /^97[89]\d{10}$/.test(x));
}

export function yearOf(s: unknown): number | undefined {
  const m = typeof s === "string" ? s.match(/\d{4}/) : null;
  return m ? Number(m[0]) : undefined;
}
