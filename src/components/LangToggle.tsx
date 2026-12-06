import { setLang } from "@/app/actions";
import type { Lang } from "@/lib/lang";

export function LangToggle({ lang }: { lang: Lang }) {
  const opt = (value: Lang, label: string) => (
    <form action={setLang.bind(null, value)}>
      <button
        aria-pressed={lang === value}
        className={`min-h-11 rounded-full px-4 py-1 text-sm ${
          lang === value ? "bg-accent text-accent-foreground" : "border border-border text-muted hover:text-foreground"
        }`}
      >
        {label}
      </button>
    </form>
  );
  return (
    <div className="flex gap-2" role="group" aria-label="Langue des livres">
      {opt("fr", "Français")}
      {opt("all", "Toutes les langues")}
    </div>
  );
}
