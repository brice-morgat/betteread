/** Barre de progression d'un objectif: la valeur est plafonnée à 100, le texte visible porte le pourcentage réel. */
export function GoalBar({ percent, barPercent, label }: { percent: number; barPercent: number; label: string }) {
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={barPercent}
      aria-valuetext={`${percent} %`}
      aria-label={label}
      className="h-2.5 w-full overflow-hidden rounded-full bg-border"
    >
      <div
        className="h-full rounded-full bg-accent transition-[width] motion-reduce:transition-none"
        style={{ width: `${barPercent}%` }}
      />
    </div>
  );
}
