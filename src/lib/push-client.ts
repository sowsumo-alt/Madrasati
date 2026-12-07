/**
 * Côté téléphone : abonner ce téléphone aux alarmes du pointage (Web Push).
 * Le service worker (public/sw.js) affiche l'alarme, même téléphone verrouillé.
 *
 * Sur iPhone, les alarmes n'arrivent que si Madrasati est installé sur
 * l'écran d'accueil (iOS 16.4 et plus).
 */
export type PushState = "unsupported" | "ios-install" | "denied" | "off" | "on";

function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

function isStandalone(): boolean {
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
}

export function pushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  return (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js").catch(() => null)) ?? null;
}

export async function currentPushState(): Promise<{ state: PushState; endpoint: string | null }> {
  if (!pushSupported()) return { state: isIos() && !isStandalone() ? "ios-install" : "unsupported", endpoint: null };
  if (Notification.permission === "denied") return { state: "denied", endpoint: null };
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? { state: "on", endpoint: sub.endpoint } : { state: "off", endpoint: null };
}

function keyBytes(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Demande la permission et abonne ce téléphone. Renvoie l'abonnement à enregistrer côté serveur. */
export async function subscribePush(publicKey: string): Promise<PushSubscriptionJSON> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Notifications refusées : autorisez-les pour Madrasati dans les réglages du téléphone, puis réessayez.");
  }
  const reg = await registration();
  if (!reg) throw new Error("Ce navigateur ne peut pas recevoir d'alarmes.");
  await navigator.serviceWorker.ready;
  const existing = await reg.pushManager.getSubscription();
  const sub = existing ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  return sub.toJSON();
}

/** Coupe les alarmes sur ce téléphone ; renvoie l'adresse à oublier côté serveur. */
export async function unsubscribePush(): Promise<string | null> {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return null;
  const endpoint = sub.endpoint;
  await sub.unsubscribe().catch(() => {});
  return endpoint;
}
