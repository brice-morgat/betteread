"use client";

/* eslint-disable @next/next/no-img-element */
import { useState } from "react";

export function BookCover({
  src,
  title,
  className = "",
}: {
  src?: string;
  title: string;
  className?: string;
}) {
  // Couverture introuvable (ex. livre importé sans image): on affiche le titre à la place.
  const [failed, setFailed] = useState(false);

  return src && !failed ? (
    <img
      src={src}
      alt={`Couverture de ${title}`}
      loading="lazy"
      onError={() => setFailed(true)}
      className={`aspect-[2/3] rounded-lg bg-border object-cover shadow-sm ${className}`}
    />
  ) : (
    <div
      className={`flex aspect-[2/3] items-center justify-center rounded-lg bg-border p-3 text-center font-serif text-sm text-muted ${className}`}
    >
      {title}
    </div>
  );
}
