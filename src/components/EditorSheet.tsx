"use client";

import { useState } from "react";
import { Sheet } from "./Sheet";

export function EditorSheet({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}
        className="min-h-11 rounded-lg bg-accent px-4 font-medium text-accent-foreground">{title}</button>
      <Sheet open={open} onClose={() => setOpen(false)} title={title} fullHeight>{children}</Sheet>
    </>
  );
}
