"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, LocateFixed, MessageCircle } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CHECK_IN_LIMITS, checkInRuleOf, describeCheckInRule, LATE_DEDUCTION_LABELS, type CheckInRule, type LateDeduction } from "@/lib/timesheet";
import type { TimesheetState } from "@/lib/timesheet-access";
import { CONTACT_PHONE } from "@/lib/contact";
import { buildWhatsAppUrl } from "@/lib/whatsapp";
import { saveTimesheetSettings } from "@/app/directeur/pointage/actions";

type Settings = { latitude: number | null; longitude: number | null; radius: number; lateDeduction: LateDeduction; rule: CheckInRule };

/** Lien WhatsApp vers Madrasati pour demander le module. */
export function timesheetContactUrl(schoolName: string, expired: boolean) {
  return buildWhatsAppUrl(
    CONTACT_PHONE,
    expired
      ? `Bonjour, l'essai du Pointage des enseignants est terminé pour ${schoolName}. Je souhaite le passer en payant.`
      : `Bonjour, je souhaite activer le Pointage des enseignants (essai gratuit de 15 jours) pour ${schoolName}.`,
  );
}

/**
 * Pointage des enseignants : module payant, activé par Madrasati (Super
 * Admin) avec 15 jours d'essai gratuit. Le directeur voit où il en est, puis
 * règle la position de l'école (le pointage n'est accepté que dans le rayon)
 * et la règle des retards.
 */
export function TimesheetSettingsCard({
  state,
  status,
  schoolName,
  initial,
  readOnly,
}: {
  state: TimesheetState;
  /** « Essai gratuit : 9 jours restants (jusqu'au …) »… */
  status: string;
  schoolName: string;
  initial: Settings;
  readOnly: boolean;
}) {
  const active = state === "TRIAL" || state === "PRO";
  return (
    <Card id="pointage" className="scroll-mt-24" data-testid="timesheet-settings">
      <CardHeader>
        <CardTitle className="text-sm">Pointage des enseignants</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 p-4 pt-0 text-sm">
        {state !== "OFF" && (
          <p
            className={
              state === "EXPIRED"
                ? "rounded-lg bg-amber-50 px-3 py-2 font-medium text-amber-900"
                : "rounded-lg bg-primary-50 px-3 py-2 font-medium text-primary-900"
            }
            data-testid="ts-status"
          >
            {status}
          </p>
        )}
        {active ? (
          <TimesheetSettingsForm initial={initial} readOnly={readOnly} />
        ) : (
          <>
            <p className="text-foreground/60">
              {state === "EXPIRED"
                ? "Pour continuer à utiliser le pointage, contactez Madrasati pour le passer en payant. Rien n'est supprimé : séances, paies et fiches reviennent dès qu'il est rouvert."
                : "Module payant, avec 15 jours d'essai gratuit. Il remplace la fiche de pointage papier : les enseignants pointent depuis leur téléphone à l'école, les retards et absences sont relevés seuls, et la paie à l'heure se calcule chaque mois. Madrasati l'active pour votre école sur demande."}
            </p>
            <a
              href={timesheetContactUrl(schoolName, state === "EXPIRED")}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants({ variant: "secondary" })}
              data-testid="ts-contact"
            >
              <MessageCircle className="h-4 w-4" />
              {state === "EXPIRED" ? "Passer en payant" : "Demander l'essai gratuit"}
            </a>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function TimesheetSettingsForm({ initial, readOnly }: { initial: Settings; readOnly: boolean }) {
  const router = useRouter();
  const [latitude, setLatitude] = useState(initial.latitude?.toString() ?? "");
  const [longitude, setLongitude] = useState(initial.longitude?.toString() ?? "");
  const [radius, setRadius] = useState(String(initial.radius));
  const [lateDeduction, setLateDeduction] = useState<LateDeduction>(initial.lateDeduction);
  const [opensBefore, setOpensBefore] = useState(String(initial.rule.opensBefore));
  const [lateAfter, setLateAfter] = useState(String(initial.rule.lateAfter));
  const [closesAfter, setClosesAfter] = useState(String(initial.rule.closesAfter));
  // La règle en une phrase, recalculée à chaque saisie.
  const preview = checkInRuleOf({ checkInOpensBefore: Number(opensBefore), checkInLateAfter: Number(lateAfter), checkInClosesAfter: Number(closesAfter) });
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);

  function locate() {
    if (!("geolocation" in navigator)) {
      toast.error("Cet appareil ne donne pas sa position.");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLatitude(p.coords.latitude.toFixed(6));
        setLongitude(p.coords.longitude.toFixed(6));
        setLocating(false);
        toast.success(`Position relevée (précision ${Math.round(p.coords.accuracy)} m). Enregistrez pour la garder.`);
      },
      () => {
        setLocating(false);
        toast.error("Position introuvable : autorisez la localisation, ou saisissez les coordonnées.");
      },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 0 },
    );
  }

  async function save() {
    setSaving(true);
    try {
      const result = await saveTimesheetSettings({
        latitude: latitude.trim() === "" ? null : Number(latitude.replace(",", ".")),
        longitude: longitude.trim() === "" ? null : Number(longitude.replace(",", ".")),
        radius: Number(radius),
        lateDeduction,
        opensBefore: Number(opensBefore),
        lateAfter: Number(lateAfter),
        closesAfter: Number(closesAfter),
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Paramètres du pointage enregistrés.");
      router.refresh();
    } catch {
      toast.error("L'enregistrement n'a pas abouti. Vérifiez les nombres saisis.");
    } finally {
      setSaving(false);
    }
  }

  const field = "h-10 w-full rounded-lg border border-border bg-surface px-3";
  return (
    <>
      <p className="text-foreground/60">
        Les enseignants pointent depuis leur téléphone, seulement à moins de {radius || "…"} m de l&apos;école. Le plus simple :
        relevez la position depuis l&apos;école même.
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block space-y-1">
          <span className="font-medium text-foreground/70">Latitude</span>
          <input value={latitude} onChange={(e) => setLatitude(e.target.value)} inputMode="decimal" placeholder="18.0866" className={field} disabled={readOnly} data-testid="ts-latitude" />
        </label>
        <label className="block space-y-1">
          <span className="font-medium text-foreground/70">Longitude</span>
          <input value={longitude} onChange={(e) => setLongitude(e.target.value)} inputMode="decimal" placeholder="-15.9785" className={field} disabled={readOnly} data-testid="ts-longitude" />
        </label>
        <label className="block space-y-1">
          <span className="font-medium text-foreground/70">Rayon (mètres)</span>
          <input type="number" min={30} max={2000} value={radius} onChange={(e) => setRadius(e.target.value)} className={field} disabled={readOnly} data-testid="ts-radius" />
        </label>
      </div>
      <fieldset className="space-y-2" data-testid="ts-minutes">
        <legend className="font-medium text-foreground/70">Minutes du pointage</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block space-y-1">
            <span className="text-xs text-foreground/60">Ouvert avant le début du cours (min)</span>
            <input type="number" min={0} max={CHECK_IN_LIMITS.opensBefore} value={opensBefore} onChange={(e) => setOpensBefore(e.target.value)} className={field} disabled={readOnly} data-testid="ts-opens-before" />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-foreground/60">En retard après le début (min)</span>
            <input type="number" min={0} max={CHECK_IN_LIMITS.lateAfter} value={lateAfter} onChange={(e) => setLateAfter(e.target.value)} className={field} disabled={readOnly} data-testid="ts-late-after" />
          </label>
          <label className="block space-y-1">
            <span className="text-xs text-foreground/60">Fermé après le début (min)</span>
            <input type="number" min={0} max={CHECK_IN_LIMITS.closesAfter} value={closesAfter} onChange={(e) => setClosesAfter(e.target.value)} className={field} disabled={readOnly} data-testid="ts-closes-after" />
          </label>
        </div>
        <p className="rounded-lg bg-primary-50 px-3 py-2 text-xs text-primary-900" data-testid="ts-rule-text">
          {describeCheckInRule(preview)}
        </p>
      </fieldset>
      <label className="block space-y-1">
        <span className="font-medium text-foreground/70">Retards sur la paie</span>
        <select value={lateDeduction} onChange={(e) => setLateDeduction(e.target.value as LateDeduction)} className={field} disabled={readOnly} data-testid="ts-late">
          {(Object.keys(LATE_DEDUCTION_LABELS) as LateDeduction[]).map((k) => (
            <option key={k} value={k}>
              {LATE_DEDUCTION_LABELS[k]}
            </option>
          ))}
        </select>
      </label>
      {!readOnly && (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={locate} disabled={locating}>
            {locating ? <Loader2 className="h-4 w-4 animate-spin" /> : <LocateFixed className="h-4 w-4" />}
            Utiliser ma position actuelle
          </Button>
          <Button onClick={save} disabled={saving} data-testid="ts-save">
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Enregistrer
          </Button>
        </div>
      )}
    </>
  );
}
