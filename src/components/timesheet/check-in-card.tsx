"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlarmClock, CheckCircle2, Loader2, MapPin, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SessionStatusBadge } from "@/components/timesheet/status-badge";
import { AlarmSettings } from "@/components/timesheet/alarm-settings";
import { checkIn } from "@/app/enseignant/pointage/actions";
import { dueCheckInSound, isSoundEnabled, playCheckInSound, setSoundEnabled, unlockSound } from "@/lib/check-in-sound";
import { checkInPhase, checkInWindow, countdownLabel, DEFAULT_CHECK_IN_RULE, describeCheckInRule, effectiveStatus, hm, isCheckInOpen, type CheckInRule, type SessionStatus } from "@/lib/timesheet";

export interface TodaySession {
  id: string;
  startsAt: string;
  endsAt: string;
  className: string;
  subjectName: string;
  status: SessionStatus;
  lateMinutes: number;
  checkedInAt: string | null;
}

/** La position du téléphone, ou un message clair si elle est refusée. */
function currentPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new Error("Ce téléphone ne donne pas sa position : pointage impossible ici."));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, (error) => {
      reject(
        new Error(
          error.code === error.PERMISSION_DENIED
            ? "Autorisez la localisation pour Madrasati (réglages du navigateur), puis réessayez."
            : "Position introuvable : activez la localisation du téléphone et réessayez.",
        ),
      );
    }, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 });
  });
}

/**
 * Séances du jour de l'enseignant, avec le bouton « Je suis en classe »,
 * actif selon les minutes réglées par l'école (par défaut de 10 min avant à
 * 15 min après le début). L'heure affichée suit celle
 * du serveur (décalage mesuré au chargement) ; le serveur revérifie tout.
 */
export function CheckInCard({
  sessions,
  serverNow,
  rule = DEFAULT_CHECK_IN_RULE,
  pushKey = null,
  alarmOnLoad = false,
}: {
  sessions: TodaySession[];
  serverNow: string;
  rule?: CheckInRule;
  /** Clé publique des alarmes (Web Push) ; null : alarmes non configurées. */
  pushKey?: string | null;
  /** Ouvert depuis une alarme (notification touchée) : l'écran d'alarme s'affiche. */
  alarmOnLoad?: boolean;
}) {
  const router = useRouter();
  const [offset] = useState(() => new Date(serverNow).getTime() - Date.now());
  const [now, setNow] = useState(() => new Date(serverNow));
  const [busy, setBusy] = useState<string | null>(null);
  // Pointage réussi : affiché tout de suite, sans attendre que la page se recharge (3G).
  const [done, setDone] = useState<Record<string, Pick<TodaySession, "status" | "lateMinutes" | "checkedInAt">>>({});

  // Horloge locale (aucun appel au serveur) : le bouton s'active et se ferme à l'heure.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date(Date.now() + offset)), 1_000);
    return () => clearInterval(timer);
  }, [offset]);

  // Son : coupé ou non sur ce téléphone ; le navigateur ne joue qu'après un premier appui sur la page.
  const [soundOn, setSoundOn] = useState(true);
  useEffect(() => {
    setSoundOn(isSoundEnabled());
    const unlock = () => unlockSound();
    window.addEventListener("pointerdown", unlock);
    return () => window.removeEventListener("pointerdown", unlock);
  }, []);
  function toggleSound() {
    const on = !soundOn;
    setSoundEnabled(on);
    setSoundOn(on);
    unlockSound();
    if (on) playCheckInSound("success");
  }

  // Écran d'alarme : le cours dont le pointage vient de s'ouvrir (ou va fermer).
  const [alarm, setAlarm] = useState<{ sessionId: string; kind: "open" | "closing" } | null>(null);
  useEffect(() => {
    if (!alarmOnLoad) return;
    // Ouvert depuis la notification : le cours à pointer maintenant, s'il y en a un.
    const open = sessions.find((s) => s.status === "PENDING" && isCheckInOpen(new Date(s.startsAt), new Date(serverNow), rule));
    if (open) setAlarm({ sessionId: open.id, kind: "open" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // L'alarme sonne toutes les 4 s pendant 1 min au plus, tant qu'elle est affichée.
  useEffect(() => {
    if (!alarm) return;
    playCheckInSound("alarm");
    let rings = 1;
    const timer = setInterval(() => {
      if (++rings > 15) {
        clearInterval(timer);
        return;
      }
      playCheckInSound("alarm");
    }, 4_000);
    return () => clearInterval(timer);
  }, [alarm]);

  // À chaque battement : son quand le pointage d'une séance s'ouvre, puis 5 min avant qu'il ferme.
  const previousTick = useRef(now);
  useEffect(() => {
    const previous = previousTick.current;
    previousTick.current = now;
    for (const given of sessions) {
      const s = { ...given, ...done[given.id] };
      if (s.status !== "PENDING") continue;
      const startsAt = new Date(s.startsAt);
      const sound = dueCheckInSound(checkInWindow(startsAt, rule), previous, now);
      if (!sound) continue;
      // L'écran d'alarme s'ouvre et sonne jusqu'à ce que l'enseignant pointe ou l'arrête.
      setAlarm({ sessionId: s.id, kind: sound });
      const { closesAt } = checkInWindow(startsAt, rule);
      toast(
        sound === "open"
          ? `Pointage ouvert : ${s.className} à ${hm(startsAt)}. Appuyez sur « Je suis en classe ».`
          : `Le pointage de ${hm(startsAt)} ferme à ${hm(closesAt)}. Pointez maintenant.`,
        { duration: 15_000 },
      );
      break;
    }
  }, [now, sessions, done, rule]);

  async function pointer(session: TodaySession) {
    setBusy(session.id);
    try {
      const position = await currentPosition();
      const result = await checkIn(session.id, {
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: position.coords.accuracy,
      });
      if (!result.ok) {
        playCheckInSound("error");
        toast.error(result.error, { duration: 8000 });
        return;
      }
      playCheckInSound("success");
      setDone((d) => ({ ...d, [session.id]: { status: result.status, lateMinutes: result.lateMinutes, checkedInAt: result.at } }));
      setAlarm(null);
      toast.success(
        result.status === "LATE"
          ? `Pointé à ${hm(new Date(result.at))} — retard de ${result.lateMinutes} min.`
          : `Pointé à ${hm(new Date(result.at))}. Bon cours !`,
      );
      router.refresh();
    } catch (e) {
      playCheckInSound("error");
      toast.error(e instanceof Error ? e.message : "Le pointage n'a pas abouti. Réessayez.", { duration: 8000 });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="rounded-2xl border border-border bg-surface p-4 shadow-soft sm:p-5" data-testid="check-in-card">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-foreground">Mes séances d&apos;aujourd&apos;hui</h2>
        <span className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleSound}
            className="flex h-8 items-center gap-1 rounded-lg border border-border px-2 text-xs text-foreground/70 hover:bg-surface-muted"
            aria-pressed={soundOn}
            title={soundOn ? "Un son vous prévient quand le pointage s'ouvre. Appuyez pour le couper." : "Son coupé. Appuyez pour le remettre."}
            data-testid="check-in-sound"
          >
            {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            {soundOn ? "Son" : "Muet"}
          </button>
          <span className="text-sm tabular-nums text-foreground/60">{hm(now)}</span>
        </span>
      </div>
      {sessions.length === 0 ? (
        <p className="py-4 text-center text-sm text-foreground/60">Aucune séance prévue aujourd&apos;hui.</p>
      ) : (
        <ul className="space-y-3">
          {sessions.map((given) => {
            const s = { ...given, ...done[given.id] };
            const startsAt = new Date(s.startsAt);
            const status = effectiveStatus({ status: s.status, endsAt: new Date(s.endsAt) }, now);
            const { opensAt, closesAt } = checkInWindow(startsAt, rule);
            const open = status === "PENDING" && isCheckInOpen(startsAt, now, rule);
            return (
              <li key={s.id} className="rounded-xl border border-border p-3" data-testid="today-session" data-session-id={s.id}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-lg font-semibold tabular-nums text-foreground">
                      {hm(startsAt)} – {hm(new Date(s.endsAt))}
                    </p>
                    <p className="truncate text-sm text-foreground/70">
                      {s.className} · {s.subjectName}
                    </p>
                  </div>
                  <SessionStatusBadge status={status} lateMinutes={s.lateMinutes} />
                </div>
                {status === "PENDING" && (
                  <div className="mt-3">
                    <Button
                      className="h-14 w-full text-base"
                      disabled={!open || busy !== null}
                      onClick={() => pointer(s)}
                      data-testid="check-in-button"
                    >
                      {busy === s.id ? <Loader2 className="h-5 w-5 animate-spin" /> : <MapPin className="h-5 w-5" />}
                      Je suis en classe
                    </Button>
                    <Countdown startsAt={startsAt} now={now} rule={rule} />
                    <p className="mt-1 text-center text-xs text-foreground/60">
                      {open
                        ? `Ouvert jusqu'à ${hm(closesAt)} · depuis l'école seulement`
                        : now < opensAt
                          ? `Le pointage ouvre à ${hm(opensAt)}`
                          : `Pointage fermé depuis ${hm(closesAt)}`}
                    </p>
                  </div>
                )}
                {(status === "PRESENT" || status === "LATE") && s.checkedInAt && (
                  <p className="mt-2 flex items-center gap-1.5 text-sm text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" />
                    Pointé à {hm(new Date(s.checkedInAt))}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <AlarmSettings publicKey={pushKey} />
      <p className="mt-3 text-xs text-foreground/55" data-testid="check-in-rule">{describeCheckInRule(rule)}</p>
      {alarm &&
        (() => {
          const given = sessions.find((x) => x.id === alarm.sessionId);
          if (!given) return null;
          const s = { ...given, ...done[given.id] };
          const startsAt = new Date(s.startsAt);
          const { closesAt } = checkInWindow(startsAt, rule);
          const open = s.status === "PENDING" && isCheckInOpen(startsAt, now, rule);
          // Par-dessus toute la page (barre du haut comprise), hors de la carte.
          return createPortal(
            <div
              className="fixed inset-0 z-[1000] flex flex-col items-center justify-center gap-4 overflow-y-auto bg-primary-900 p-6 text-center text-white"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="alarm-title"
              data-testid="check-in-alarm"
            >
              <AlarmClock className="h-16 w-16 shrink-0 animate-bounce" />
              <div>
                <p id="alarm-title" className="text-2xl font-bold">
                  {alarm.kind === "open" ? "C'est l'heure de pointer" : "Le pointage va fermer"}
                </p>
                <p className="mt-2 text-lg text-white/85">
                  {s.className} · {s.subjectName} · {hm(startsAt)}
                </p>
                <p className="mt-1 text-sm text-white/70">Pointage ouvert jusqu&apos;à {hm(closesAt)}</p>
              </div>
              <div className="w-full max-w-sm rounded-xl bg-white/10 px-4 py-2">
                <Countdown startsAt={startsAt} now={now} rule={rule} />
              </div>
              <div className="flex w-full max-w-sm flex-col gap-3">
                <Button
                  className="h-16 w-full bg-white text-lg font-bold text-primary-900 hover:bg-white/90"
                  disabled={!open || busy !== null}
                  onClick={() => pointer(s)}
                  data-testid="alarm-check-in"
                >
                  {busy === s.id ? <Loader2 className="h-5 w-5 animate-spin" /> : <MapPin className="h-5 w-5" />}
                  Je suis en classe
                </Button>
                <button type="button" className="h-12 rounded-xl border border-white/40 text-base font-medium" onClick={() => setAlarm(null)} data-testid="alarm-stop">
                  Arrêter l&apos;alarme
                </button>
              </div>
            </div>,
            document.body,
          );
        })()}
    </section>
  );
}

/** Le chronomètre sous le bouton : avant l'ouverture, à l'heure, en retard (orange), fermé. */
function Countdown({ startsAt, now, rule }: { startsAt: Date; now: Date; rule: CheckInRule }) {
  const { phase, remainingMs } = checkInPhase(startsAt, now, rule);
  if (phase === "CLOSED") return null;
  const time = countdownLabel(remainingMs);
  const [label, tone] =
    phase === "BEFORE"
      ? ["Le pointage ouvre dans", "bg-surface-muted text-foreground/80"]
      : phase === "ON_TIME"
        ? ["À l'heure encore", "bg-emerald-50 text-emerald-800"]
        : ["En retard · fermeture dans", "bg-amber-50 text-amber-800"];
  return (
    <p
      className={`mt-2 flex items-baseline justify-center gap-2 rounded-lg px-3 py-1.5 text-sm font-medium ${tone}`}
      role="timer"
      aria-live="off"
      data-testid="check-in-countdown"
      data-phase={phase}
    >
      {label}
      <span className="text-xl font-bold tabular-nums">{time}</span>
    </p>
  );
}
