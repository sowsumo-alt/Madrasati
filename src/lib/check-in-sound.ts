/**
 * Sons du pointage, pour l'enseignant qui a Madrasati ouvert sur son
 * téléphone : le pointage de son cours s'ouvre, va bientôt fermer, est bien
 * enregistré, ou a échoué. Joués par le téléphone lui-même (Web Audio, aucun
 * fichier à télécharger, rien en 3G), avec une vibration quand le téléphone
 * le permet.
 *
 * Les navigateurs ne jouent un son qu'après un premier appui sur la page :
 * unlockSound() est appelé au premier toucher, et par le bouton « Son ».
 * L'enseignant peut couper le son ; le choix reste sur ce téléphone.
 */
export type CheckInSound = "open" | "closing" | "success" | "error" | "alarm";

const STORAGE_KEY = "madrasati-check-in-sound";

/** Notes (Hz, durée en s) de chaque son, et la vibration qui l'accompagne (ms). */
const SOUNDS: Record<CheckInSound, { notes: [number, number][]; vibrate: number[] }> = {
  // Trois notes montantes : « c'est l'heure de pointer ».
  open: { notes: [[660, 0.16], [880, 0.16], [1175, 0.3]], vibrate: [200, 100, 200, 100, 300] },
  // Deux notes répétées : « le pointage va fermer ».
  closing: { notes: [[988, 0.14], [784, 0.14], [988, 0.14], [784, 0.24]], vibrate: [300, 150, 300] },
  // Deux notes claires : « pointé ».
  success: { notes: [[784, 0.12], [1319, 0.28]], vibrate: [120] },
  // Note grave : « pas pointé ».
  error: { notes: [[220, 0.18], [196, 0.32]], vibrate: [400] },
  // Alarme : bips rapides, répétés tant que l'enseignant ne l'arrête pas (0 = silence).
  alarm: {
    notes: [[988, 0.11], [0, 0.06], [988, 0.11], [0, 0.06], [988, 0.11], [0, 0.06], [1319, 0.22], [0, 0.35], [988, 0.11], [0, 0.06], [988, 0.11], [0, 0.06], [988, 0.11], [0, 0.06], [1319, 0.22]],
    vibrate: [500, 150, 500, 150, 800],
  },
};

let context: AudioContext | null = null;

function audioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  context ??= new Ctor();
  return context;
}

export function isSoundEnabled(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundEnabled(on: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
  } catch {
    // Stockage indisponible (navigation privée) : le choix vaut pour cette page.
  }
}

/** À appeler sur un appui de l'enseignant : le navigateur autorise alors les sons suivants. */
export function unlockSound() {
  const ctx = audioContext();
  if (ctx && ctx.state === "suspended") void ctx.resume().catch(() => {});
}

/** Joue un son (si l'enseignant ne l'a pas coupé) et fait vibrer le téléphone. */
export function playCheckInSound(kind: CheckInSound) {
  if (typeof window === "undefined" || !isSoundEnabled()) return;
  const { notes, vibrate } = SOUNDS[kind];
  try {
    navigator.vibrate?.(vibrate);
  } catch {
    // Vibration refusée : le son suffit.
  }
  const ctx = audioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  let t = ctx.currentTime + 0.02;
  for (const [frequency, duration] of notes) {
    if (frequency === 0) {
      t += duration;
      continue;
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = kind === "alarm" ? "square" : "sine";
    osc.frequency.value = frequency;
    // Attaque et fin douces : pas de « clic » au début ni à la fin de la note.
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(kind === "alarm" ? 0.22 : 0.35, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
    t += duration + 0.04;
  }
}

/**
 * Le son à jouer entre deux battements de l'horloge de la page : à
 * l'ouverture du pointage d'une séance pas encore pointée, puis 5 min avant
 * sa fermeture. Rien si la séance est déjà pointée ou fermée.
 */
export function dueCheckInSound(
  window: { opensAt: Date; closesAt: Date },
  previous: Date,
  now: Date,
): "open" | "closing" | null {
  const crossed = (at: Date) => previous < at && now >= at;
  if (now > window.closesAt) return null;
  const closingAt = new Date(window.closesAt.getTime() - 5 * 60_000);
  if (closingAt > window.opensAt && crossed(closingAt)) return "closing";
  if (crossed(window.opensAt)) return "open";
  return null;
}
