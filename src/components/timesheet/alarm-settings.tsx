"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { BellOff, BellRing, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { currentPushState, subscribePush, unsubscribePush, type PushState } from "@/lib/push-client";
import { removePushSubscription, savePushSubscription, sendTestAlarm } from "@/app/enseignant/pointage/actions";
import { playCheckInSound, unlockSound } from "@/lib/check-in-sound";

/**
 * « Alarmes sur ce téléphone » : le téléphone sonne à l'ouverture du
 * pointage de chaque cours, même verrouillé, puis 5 min avant la fermeture
 * si l'enseignant n'a pas pointé.
 */
export function AlarmSettings({ publicKey }: { publicKey: string | null }) {
  const [state, setState] = useState<PushState | null>(null);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void currentPushState().then((s) => {
      setState(s.state);
      setEndpoint(s.endpoint);
    });
  }, []);

  if (!publicKey || state === null || state === "unsupported") return null;

  async function enable() {
    setBusy(true);
    unlockSound();
    try {
      const sub = await subscribePush(publicKey!);
      const result = await savePushSubscription(sub);
      if (!result.ok) throw new Error(result.error);
      setState("on");
      setEndpoint(sub.endpoint ?? null);
      playCheckInSound("success");
      toast.success("Alarmes activées sur ce téléphone. Appuyez sur « Tester l'alarme » pour l'entendre.");
    } catch (e) {
      const s = await currentPushState();
      setState(s.state);
      toast.error(e instanceof Error ? e.message : "Les alarmes n'ont pas pu être activées. Réessayez.", { duration: 8000 });
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    try {
      const gone = (await unsubscribePush()) ?? endpoint;
      if (gone) await removePushSubscription(gone);
      setState("off");
      setEndpoint(null);
      toast.success("Alarmes coupées sur ce téléphone.");
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    try {
      const result = await sendTestAlarm();
      if (!result.ok) throw new Error(result.error);
      toast.success("Alarme envoyée : elle arrive dans quelques secondes. Verrouillez le téléphone pour essayer.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "L'alarme de test n'est pas partie.", { duration: 8000 });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 rounded-xl border border-border bg-surface-muted/50 p-3 text-sm" data-testid="alarm-settings" data-state={state}>
      {state === "on" ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 font-medium text-emerald-700">
            <BellRing className="h-4 w-4" />
            Alarmes activées sur ce téléphone
          </span>
          <span className="ms-auto flex gap-2">
            <Button variant="secondary" className="h-9" onClick={test} disabled={busy} data-testid="alarm-test">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Tester l&apos;alarme
            </Button>
            <Button variant="ghost" className="h-9 text-foreground/60" onClick={disable} disabled={busy} data-testid="alarm-off">
              <BellOff className="h-4 w-4" />
              Couper
            </Button>
          </span>
        </div>
      ) : state === "ios-install" ? (
        <p className="text-foreground/70">
          Sur iPhone, pour recevoir les alarmes même téléphone verrouillé : touchez « Partager » puis « Sur l&apos;écran
          d&apos;accueil », ouvrez Madrasati depuis l&apos;écran d&apos;accueil, et activez les alarmes ici.
        </p>
      ) : state === "denied" ? (
        <p className="text-amber-800">
          Les notifications sont bloquées pour Madrasati : autorisez-les dans les réglages du téléphone (Notifications) pour
          recevoir les alarmes du pointage.
        </p>
      ) : (
        <div className="space-y-2">
          <p className="text-foreground/70">
            Recevez une alarme à l&apos;ouverture du pointage de chaque cours, même téléphone verrouillé.
          </p>
          <Button className="h-11 w-full" onClick={enable} disabled={busy} data-testid="alarm-on">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />}
            Activer les alarmes sur ce téléphone
          </Button>
        </div>
      )}
    </div>
  );
}
