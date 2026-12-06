import { GoalBar } from "@/components/GoalBar";

/** « Niveau 12 · Rat de bibliothèque » + barre vers le niveau suivant; tout est aussi dit en texte. */
export function LevelBar({ level }: { level: { level: number; title: string; totalXp: number; toNext: number; percent: number } }) {
  return (
    <div>
      <p className="font-serif text-2xl">Niveau {level.level} · {level.title}</p>
      <div className="mt-2">
        <GoalBar percent={level.percent} barPercent={Math.min(100, level.percent)} label={`Progression vers le niveau ${level.level + 1}`} />
      </div>
      <p className="mt-1 text-sm text-muted">
        {level.totalXp.toLocaleString("fr-FR")} XP · {level.toNext.toLocaleString("fr-FR")} XP avant le niveau {level.level + 1}
      </p>
    </div>
  );
}
