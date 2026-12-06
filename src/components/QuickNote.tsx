"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Sheet } from "./Sheet";
import { NoteComposer } from "./NoteComposer";

export function QuickNote({ bookRef, currentPage, chapterTotal }: {
  bookRef: string;
  currentPage?: number | null;
  chapterTotal?: number | null;
}) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();
  return (
    <div>
      <button type="button" aria-haspopup="dialog" onClick={() => { setOpen(true); setMessage(""); }}
        className="min-h-11 rounded-lg bg-accent px-3 text-sm font-medium text-accent-foreground">+ Note</button>
      <span role="status" className="sr-only">{message}</span>
      <Sheet open={open} onClose={() => setOpen(false)} title="Ajouter une note" fullHeight>
        <NoteComposer bookRef={bookRef} defaultPage={currentPage} chapterTotal={chapterTotal}
          onSaved={(notes) => {
            setOpen(false);
            setMessage(notes ? "Note ajoutée." : "Note enregistrée sur cet appareil.");
            if (notes) router.refresh();
          }} />
      </Sheet>
    </div>
  );
}
