/** Pastille de messages non lus (point d'accroche du social, rien de branché pour l'instant). Par défaut posée en coin d'un parent `relative`; `inline` la place dans le flux (fin de ligne). */
export function UnreadBadge({ count, inline = false }: { count: number; inline?: boolean }) {
  if (!Number.isInteger(count) || count <= 0) return null;
  return (
    <span
      aria-label={`${count} message${count > 1 ? "s" : ""} non lu${count > 1 ? "s" : ""}`}
      className={`${inline ? "flex h-6 min-w-6 text-xs" : "absolute -right-1 -top-1 flex h-[18px] min-w-[18px] text-[10px]"} items-center justify-center rounded-full bg-accent px-1 font-semibold leading-none text-accent-foreground`}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}
