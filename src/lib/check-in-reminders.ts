import { checkInWindow, hm, type CheckInRule } from "@/lib/timesheet";

/**
 * Alarmes du pointage envoyées au téléphone de l'enseignant (notification
 * push, même téléphone verrouillé) :
 *
 * - « OPEN » : à l'ouverture du pointage de son cours ;
 * - « CLOSING » : 5 min avant la fermeture, s'il n'a toujours pas pointé.
 *
 * Calculées pour la journée depuis l'emploi du temps ; un appel chaque
 * minute envoie celles dont l'heure vient de passer (voir dueReminders).
 */
export type ReminderKind = "OPEN" | "CLOSING";

export interface Reminder {
  /** « enseignant|début du cours|OPEN » : une alarme ne part qu'une fois. */
  key: string;
  kind: ReminderKind;
  /** Heure de l'alarme (ISO). */
  at: string;
  schoolId: string;
  teacherId: string;
  /** Compte de l'enseignant : ses téléphones abonnés. */
  userId: string;
  startsAt: string;
  className: string;
  subjectName: string;
}

const CLOSING_BEFORE = 5 * 60_000;
/** Une alarme manquée (appel en retard) part encore pendant 3 min, jamais après. */
export const REMINDER_CATCH_UP = 3 * 60_000;

export function remindersForSessions(
  sessions: { teacherId: string; userId: string | null; startsAt: Date; className: string; subjectName: string }[],
  schoolId: string,
  rule: CheckInRule,
): Reminder[] {
  const out: Reminder[] = [];
  for (const s of sessions) {
    if (!s.userId) continue; // enseignant sans compte : pas de téléphone
    const { opensAt, closesAt } = checkInWindow(s.startsAt, rule);
    const base = {
      schoolId,
      teacherId: s.teacherId,
      userId: s.userId,
      startsAt: s.startsAt.toISOString(),
      className: s.className,
      subjectName: s.subjectName,
    };
    const key = (kind: ReminderKind) => `${s.teacherId}|${base.startsAt}|${kind}`;
    out.push({ ...base, key: key("OPEN"), kind: "OPEN", at: opensAt.toISOString() });
    const closingAt = new Date(closesAt.getTime() - CLOSING_BEFORE);
    if (closingAt > opensAt) out.push({ ...base, key: key("CLOSING"), kind: "CLOSING", at: closingAt.toISOString() });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/** Les alarmes dont l'heure vient de passer (au plus 3 min de retard). */
export function dueReminders(reminders: Reminder[], now: Date): Reminder[] {
  const t = now.getTime();
  return reminders.filter((r) => {
    const at = new Date(r.at).getTime();
    return at <= t && t - at < REMINDER_CATCH_UP;
  });
}

/** Le texte de la notification. */
export function reminderMessage(r: Reminder, closesAt: Date): { title: string; body: string } {
  const start = hm(new Date(r.startsAt));
  return r.kind === "OPEN"
    ? {
        title: `⏰ C'est l'heure de pointer — ${start}`,
        body: `${r.className} · ${r.subjectName}. Ouvrez Madrasati et appuyez sur « Je suis en classe » (jusqu'à ${hm(closesAt)}).`,
      }
    : {
        title: `⚠️ Le pointage de ${start} ferme à ${hm(closesAt)}`,
        body: `${r.className} · ${r.subjectName}. Vous n'avez pas encore pointé : pointez maintenant, sinon vous serez compté absent.`,
      };
}
