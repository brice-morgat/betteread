"use client";

import { useEffect, useState } from "react";
import { subscribePush, unsubscribePush } from "@/app/actions";

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const base64Safe = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64Safe);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

type Support = "checking" | "unsupported" | "ios-not-installed" | "ready";

function detectSupport(): Support {
  if (typeof window === "undefined" || !("serviceWorker" in navigator) || !("PushManager" in window)) return "unsupported";
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isStandalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  if (isIos && !isStandalone) return "ios-not-installed";
  return "ready";
}

/** Bascule les notifications push. Sur iOS, Safari ne les permet qu'une fois l'app ajoutée à l'écran d'accueil. */
export function PushNotifications({ publicKey }: { publicKey: string | null }) {
  const [support, setSupport] = useState<Support>("checking");
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSupport(detectSupport());
    navigator.serviceWorker?.getRegistration().then(async (reg) => {
      const sub = await reg?.pushManager.getSubscription();
      setSubscribed(!!sub);
    });
  }, []);

  async function enable() {
    if (!publicKey) return setError("Les notifications ne sont pas configurées sur ce serveur.");
    setBusy(true);
    setError(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setError("Autorisation refusée. Activez les notifications dans les réglages du navigateur.");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });
      const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
      const res = await subscribePush({ endpoint: json.endpoint, keys: json.keys });
      if (res.error) setError(res.error);
      else setSubscribed(true);
    } catch {
      setError("Impossible d'activer les notifications sur cet appareil.");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setError(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await unsubscribePush(sub.endpoint);
        await sub.unsubscribe();
      }
      setSubscribed(false);
    } finally {
      setBusy(false);
    }
  }

  if (support === "checking") return null;

  if (support === "unsupported") {
    return <p className="text-sm text-muted">Les notifications ne sont pas prises en charge par ce navigateur.</p>;
  }

  if (support === "ios-not-installed") {
    return (
      <p className="text-sm text-muted">
        Sur iPhone, ajoutez d&apos;abord BetterRead à l&apos;écran d&apos;accueil (partager → « Sur l&apos;écran d&apos;accueil ») pour pouvoir
        recevoir des notifications.
      </p>
    );
  }

  return (
    <div className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4">
      <span className="text-sm">
        Notifications
        <span className="block text-muted">Avis d&apos;amis, réponses et nouveautés.</span>
      </span>
      <div className="flex flex-col items-end gap-1">
        <button
          role="switch"
          aria-checked={subscribed}
          aria-label="Activer les notifications"
          disabled={busy}
          onClick={() => (subscribed ? disable() : enable())}
          className={`relative h-11 w-16 shrink-0 rounded-full border border-border disabled:opacity-60 ${subscribed ? "bg-accent" : "bg-background"}`}
        >
          <span aria-hidden className={`absolute top-1.5 h-7 w-7 rounded-full bg-surface shadow transition-[left] motion-reduce:transition-none ${subscribed ? "left-7" : "left-1.5"}`} />
        </button>
        {error && (
          <span role="alert" className="max-w-48 text-right text-xs text-danger">
            {error}
          </span>
        )}
      </div>
    </div>
  );
}
