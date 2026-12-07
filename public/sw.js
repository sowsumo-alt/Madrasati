// Service worker de Madrasati.
//
// Portée volontairement restreinte pour rester fiable :
// - Les fichiers statiques versionnés par Next.js (JS/CSS/icônes) sont mis en
//   cache : chargement quasi instantané dès la deuxième visite, précieux sur
//   une connexion 3G.
// - Les pages sont toujours servies depuis le réseau en priorité (données à
//   jour) ; une page de secours hors-ligne s'affiche seulement si le réseau
//   est injoignable — jamais de présence/note/paiement périmé affiché comme
//   s'il était à jour.
// - Toute requête qui n'est pas un GET (server actions Next.js, envoi de
//   formulaire) n'est JAMAIS interceptée : elle part directement au réseau,
//   exactement comme si ce service worker n'existait pas. Impossible donc de
//   dupliquer ou perdre un enregistrement d'appel, de note ou de paiement à
//   cause du cache.

// Changer ce nom purge l'ancien cache à l'activation (voir « activate »).
// v4 : purge des fichiers de style qui auraient été remplacés par une page
// de l'opérateur (crédit épuisé, réseau coupé) — voir isExpectedType.
const CACHE_NAME = "madrasati-shell-v4";
const OFFLINE_URL = "/offline.html";

const PRECACHE_URLS = [
  OFFLINE_URL,
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/apple-touch-icon.png",
  "/favicon.ico",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Un fichier .css ou .js n'est gardé que s'il en est vraiment un. Sans cela,
// une page HTML renvoyée à sa place par l'opérateur mobile (crédit épuisé,
// portail Wi-Fi) serait gardée et resservie pour toujours : l'application
// s'afficherait en texte brut, sans style, même après rechargement.
function isExpectedType(url, response) {
  const type = (response.headers.get("content-type") || "").toLowerCase();
  if (url.pathname.endsWith(".css")) return type.includes("text/css");
  if (url.pathname.endsWith(".js")) return type.includes("javascript");
  return true;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;

  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            // Seules les réponses valides sont gardées : une erreur passagère
            // (404 pendant une mise en ligne, panne du serveur) mise en cache
            // serait resservie pour toujours, et la page qui a besoin de ce
            // fichier ne se chargerait plus jamais sur cet appareil.
            if (response.ok && response.type === "basic" && isExpectedType(url, response)) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match(OFFLINE_URL)));
  }
});

// — Alarmes du pointage (notifications push) ——————————————————————————
// Le serveur envoie l'alarme à l'heure d'ouverture du pointage d'un cours :
// le téléphone sonne et vibre même verrouillé. Toucher la notification ouvre
// Madrasati sur « Mes séances d'aujourd'hui ».
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Madrasati", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Madrasati — pointage";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      tag: data.tag || "pointage",
      // Une nouvelle alarme pour le même cours sonne à nouveau.
      renotify: true,
      // Reste affichée jusqu'à ce que l'enseignant la touche.
      requireInteraction: true,
      // Vibration longue, comme une alarme.
      vibrate: [500, 200, 500, 200, 500, 200, 800],
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: data.url || "/enseignant", kind: data.kind || "OPEN" },
      actions: [{ action: "open", title: "Pointer maintenant" }],
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/enseignant", self.location.origin);
  url.searchParams.set("alarme", "1");
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const w of windows) {
        if (new URL(w.url).origin === self.location.origin && "focus" in w) {
          w.navigate(url.href).catch(() => {});
          return w.focus();
        }
      }
      return self.clients.openWindow(url.href);
    }),
  );
});
