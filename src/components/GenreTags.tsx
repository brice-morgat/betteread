export function GenreTags({ genres }: { genres?: string[] }) {
  if (!genres?.length) return null;
  return (
    <ul aria-label="Genres" className="mt-3 flex gap-2 overflow-x-auto pb-2">
      {genres.map((genre) => (
        <li key={genre} className="shrink-0 rounded-full border border-border bg-surface px-3 py-1 text-xs text-muted">{genre}</li>
      ))}
    </ul>
  );
}
