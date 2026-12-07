/**
 * Accès au module payant « Pointage & paie des enseignants ». Seul le Super
 * Admin l'active, école par école :
 *
 * - « Essai » : 15 jours gratuits à partir de l'activation (timesheetTrialEndsAt) ;
 * - « Payant » : activé sans date de fin (timesheetTrialEndsAt vide) ;
 * - « Désactivé ».
 *
 * À la fin de l'essai, sans passage en payant, le module se ferme seul : plus
 * de pointage ni de séances générées. Rien n'est supprimé, tout revient dès
 * que le Super Admin le passe en payant.
 */
export const TIMESHEET_TRIAL_DAYS = 15;
const DAY = 24 * 60 * 60 * 1000;

export const TIMESHEET_MODES = ["OFF", "TRIAL", "PRO"] as const;
export type TimesheetMode = (typeof TIMESHEET_MODES)[number];

export type TimesheetState = "OFF" | "TRIAL" | "PRO" | "EXPIRED";

export interface TimesheetAccess {
  state: TimesheetState;
  /** Le module est ouvert (essai en cours ou payant). */
  active: boolean;
  trialEndsAt: Date | null;
  /** Jours d'essai restants, aujourd'hui compris (essai en cours seulement). */
  daysLeft: number | null;
}

export function timesheetAccess(
  school: { timesheetEnabled: boolean; timesheetTrialEndsAt: Date | null } | null | undefined,
  now: Date = new Date(),
): TimesheetAccess {
  if (!school?.timesheetEnabled) {
    return { state: "OFF", active: false, trialEndsAt: school?.timesheetTrialEndsAt ?? null, daysLeft: null };
  }
  const end = school.timesheetTrialEndsAt;
  if (!end) return { state: "PRO", active: true, trialEndsAt: null, daysLeft: null };
  if (end.getTime() <= now.getTime()) return { state: "EXPIRED", active: false, trialEndsAt: end, daysLeft: 0 };
  return { state: "TRIAL", active: true, trialEndsAt: end, daysLeft: Math.ceil((end.getTime() - now.getTime()) / DAY) };
}

/** Ce que le Super Admin écrit pour l'école : essai de 15 jours à partir de maintenant, payant, ou désactivé. */
export function timesheetModeData(mode: TimesheetMode, now: Date): { timesheetEnabled: boolean; timesheetTrialEndsAt?: Date | null } {
  if (mode === "OFF") return { timesheetEnabled: false };
  if (mode === "PRO") return { timesheetEnabled: true, timesheetTrialEndsAt: null };
  return { timesheetEnabled: true, timesheetTrialEndsAt: new Date(now.getTime() + TIMESHEET_TRIAL_DAYS * DAY) };
}

const DATE = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Une phrase pour l'écran : « Essai gratuit : 9 jours restants (jusqu'au 22 décembre 2026) »… */
export function describeTimesheetAccess(access: TimesheetAccess): string {
  switch (access.state) {
    case "PRO":
      return "Module payant actif";
    case "TRIAL":
      return `Essai gratuit : ${access.daysLeft} jour${access.daysLeft === 1 ? "" : "s"} restant${access.daysLeft === 1 ? "" : "s"} (jusqu'au ${DATE.format(access.trialEndsAt!)})`;
    case "EXPIRED":
      return `Essai gratuit terminé le ${DATE.format(access.trialEndsAt!)}`;
    default:
      return "Non activé";
  }
}
