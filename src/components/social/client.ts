import { currentUser } from "@/lib/offlineClient";

export const field = "mt-1 min-h-11 w-full rounded-xl border border-border bg-background px-3 py-2 text-base";
export const primary = "inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 font-medium text-accent-foreground disabled:opacity-50";
export const secondary = "inline-flex min-h-11 items-center justify-center rounded-xl border border-border px-4 text-sm hover:border-accent disabled:opacity-50";
export async function request<T>(path: string, method = "GET", data?: unknown): Promise<T> {
  const blob = data instanceof Blob;
  const response = await fetch(path, { method, cache:"no-store", headers: {
    "Content-Type":blob ? "image/jpeg" : "application/json", "x-br-user":currentUser(),
  }, body:blob ? data : JSON.stringify(data) }).catch(() => { throw new Error("Reconnectez-vous pour continuer."); });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "Impossible de terminer cette action.");
  return result;
}
export async function avatarBlob(file: File): Promise<Blob> {
  if (file.size > 10 * 1024 * 1024) throw new Error("La photo doit peser moins de 10 Mo.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Impossible de préparer la photo.");
    const size = Math.min(image.naturalWidth, image.naturalHeight);
    ctx.drawImage(image,(image.naturalWidth-size)/2,(image.naturalHeight-size)/2,size,size,0,0,256,256);
    return await new Promise<Blob>((resolve,reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error("Photo illisible.")), "image/jpeg",.82));
  } finally { URL.revokeObjectURL(url); }
}
