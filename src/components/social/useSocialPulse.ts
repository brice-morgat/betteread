"use client";
import { useEffect, useState } from "react";
import { currentUser } from "@/lib/offlineClient";
import { nextDelay, PULSE_EVENT } from "@/lib/social/pulse";

/** Nombre de notifications non lues, sondé toutes les 45 s quand l'onglet est visible et en ligne (un seul, dans AppNav). */
export function useSocialPulse(initial: number, enabled = true): number {
  const [unread, setUnread] = useState(initial);
  useEffect(() => {
    if (!enabled) return;
    let etag: string | null = null;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const schedule = () => {
      clearTimeout(timer);
      const delay = nextDelay(failures, document.visibilityState === "visible", navigator.onLine);
      if (delay !== null && !stopped) timer = setTimeout(() => void poll(), delay);
    };
    const poll = async () => {
      clearTimeout(timer);
      try {
        const res = await fetch("/api/notifications/pulse", {
          cache: "no-store",
          headers: { "x-br-user": currentUser(), ...(etag ? { "If-None-Match": etag } : {}) },
        });
        if (res.status === 200) {
          etag = res.headers.get("ETag");
          const data = (await res.json()) as { unread: number };
          if (!stopped) setUnread(data.unread);
        } else if (res.status !== 304) throw new Error(String(res.status));
        failures = 0;
      } catch {
        failures++;
      }
      schedule();
    };
    const now = () => {
      if (document.visibilityState === "visible" && navigator.onLine) void poll();
      else clearTimeout(timer);
    };
    document.addEventListener("visibilitychange", now);
    window.addEventListener("online", now);
    window.addEventListener("offline", now);
    window.addEventListener(PULSE_EVENT, now);
    schedule();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", now);
      window.removeEventListener("online", now);
      window.removeEventListener("offline", now);
      window.removeEventListener(PULSE_EVENT, now);
    };
  }, [enabled]);
  return unread;
}
