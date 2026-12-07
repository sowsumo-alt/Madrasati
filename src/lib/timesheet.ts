/**
 * Pointage & paie des enseignants : les règles, sans base ni React
 * (tests/timesheet.test.ts). Toutes les heures sont en UTC, l'heure des écoles
 * mauritaniennes (voir src/lib/format.ts).
 *
 * - Une séance est attendue chaque jour d'après l'emploi du temps, sauf jour
 *   non travaillé.
 * - L'enseignant pointe de 10 min avant à 15 min après le début, depuis
 *   l'école (rayon GPS). Au-delà de 5 min après le début : retard. Ces trois
 *   durées sont réglables par école (Paramètres, voir CheckInRule).
 * - Sans pointage à la fin de la séance : absent.
 * - Paie : heures (présent, retard, remplacements faits) × prix de l'heure
 *   de la matière (à défaut, taux de l'enseignant),
 *   moins les retards (si la règle de l'école les déduit), les avances et les
 *   autres déductions.
 */
import { isoWeekday } from "@/lib/schedule";

const MINUTE = 60_000;

export const CHECK_IN_OPENS_BEFORE = 10;
export const CHECK_IN_CLOSES_AFTER = 15;
export const LATE_AFTER = 5;

/**
 * Les minutes du pointage, réglées par chaque école (Paramètres) : ouverture
 * avant le début, retard au-delà de, fermeture après le début. Sans pointage
 * à la fin de la séance : absent.
 */
export interface CheckInRule {
  opensBefore: number;
  lateAfter: number;
  closesAfter: number;
}
export const DEFAULT_CHECK_IN_RULE: CheckInRule = {
  opensBefore: CHECK_IN_OPENS_BEFORE,
  lateAfter: LATE_AFTER,
  closesAfter: CHECK_IN_CLOSES_AFTER,
};
/** Limites acceptées dans Paramètres. */
export const CHECK_IN_LIMITS = { opensBefore: 60, lateAfter: 60, closesAfter: 120 } as const;

/** Le réglage lu en base, ramené dans les limites (fermeture jamais avant le retard). */
export function checkInRuleOf(s: {
  checkInOpensBefore?: number | null;
  checkInLateAfter?: number | null;
  checkInClosesAfter?: number | null;
}): CheckInRule {
  const clamp = (v: number | null | undefined, fallback: number, max: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : fallback;
  const opensBefore = clamp(s.checkInOpensBefore, CHECK_IN_OPENS_BEFORE, CHECK_IN_LIMITS.opensBefore);
  const lateAfter = clamp(s.checkInLateAfter, LATE_AFTER, CHECK_IN_LIMITS.lateAfter);
  const closesAfter = Math.max(lateAfter, clamp(s.checkInClosesAfter, CHECK_IN_CLOSES_AFTER, CHECK_IN_LIMITS.closesAfter));
  return { opensBefore, lateAfter, closesAfter };
}

/** La règle en une phrase, pour Paramètres et Mon pointage. */
export function describeCheckInRule(r: CheckInRule): string {
  return `Pointage ouvert de ${r.opensBefore} min avant à ${r.closesAfter} min après le début du cours ; en retard au-delà de ${r.lateAfter} min ; sans pointage à la fin du cours : absent.`;
}
export const DEFAULT_RADIUS = 150;

export const SESSION_STATUSES = ["PENDING", "PRESENT", "LATE", "ABSENT", "EXCUSED", "REPLACED"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];
/** Ce que la direction peut fixer à la main (« À venir » ne se choisit pas). */
export const CORRECTABLE_STATUSES = ["PRESENT", "LATE", "ABSENT", "EXCUSED", "REPLACED"] as const;
export type CorrectableStatus = (typeof CORRECTABLE_STATUSES)[number];

export const STATUS_LABELS: Record<SessionStatus, string> = {
  PENDING: "À venir",
  PRESENT: "Présent",
  LATE: "Retard",
  ABSENT: "Absent",
  EXCUSED: "Absent justifié",
  REPLACED: "Remplacé",
};

/** Couleur du tableau du jour : vert présent, orange retard, rouge absent. */
export const STATUS_TONE: Record<SessionStatus, "green" | "orange" | "red" | "gray" | "blue" | "violet"> = {
  PENDING: "gray",
  PRESENT: "green",
  LATE: "orange",
  ABSENT: "red",
  EXCUSED: "blue",
  REPLACED: "violet",
};

export type LateDeduction = "PRORATA" | "NONE";
export const LATE_DEDUCTION_LABELS: Record<LateDeduction, string> = {
  PRORATA: "Déduire les retards au prorata des minutes",
  NONE: "Ne pas déduire les retards",
};
export const isLateDeduction = (v: unknown): v is LateDeduction => v === "PRORATA" || v === "NONE";

// — Fenêtre de pointage ————————————————————————————————————————————————

export function checkInWindow(startsAt: Date, rule: CheckInRule = DEFAULT_CHECK_IN_RULE): { opensAt: Date; closesAt: Date } {
  return {
    opensAt: new Date(startsAt.getTime() - rule.opensBefore * MINUTE),
    closesAt: new Date(startsAt.getTime() + rule.closesAfter * MINUTE),
  };
}

/** Le bouton « Je suis en classe » est-il actif ? Par défaut de 10 min avant à 15 min après le début. */
export function isCheckInOpen(startsAt: Date, now: Date, rule: CheckInRule = DEFAULT_CHECK_IN_RULE): boolean {
  const { opensAt, closesAt } = checkInWindow(startsAt, rule);
  return now >= opensAt && now <= closesAt;
}

/** Statut d'un pointage : en retard au-delà de 5 min (par défaut) après le début, avec les minutes depuis le début. */
export function checkInResult(
  startsAt: Date,
  at: Date,
  rule: CheckInRule = DEFAULT_CHECK_IN_RULE,
): { status: "PRESENT" | "LATE"; lateMinutes: number } {
  const elapsed = at.getTime() - startsAt.getTime();
  if (elapsed > rule.lateAfter * MINUTE) return { status: "LATE", lateMinutes: Math.floor(elapsed / MINUTE) };
  return { status: "PRESENT", lateMinutes: 0 };
}

/** Compte à rebours : « 04:20 » sous une heure, « 1 h 05 » au-delà. */
export function countdownLabel(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  if (h > 0) return `${h} h ${String(m).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}

/**
 * Où en est le pointage d'une séance à cet instant, pour le chronomètre de
 * l'enseignant : avant l'ouverture, ouvert et encore à l'heure, ouvert mais
 * en retard, ou fermé — avec le temps restant jusqu'au prochain changement.
 */
export function checkInPhase(
  startsAt: Date,
  now: Date,
  rule: CheckInRule = DEFAULT_CHECK_IN_RULE,
): { phase: "BEFORE" | "ON_TIME" | "LATE" | "CLOSED"; remainingMs: number } {
  const { opensAt, closesAt } = checkInWindow(startsAt, rule);
  const lateAt = startsAt.getTime() + rule.lateAfter * MINUTE;
  const t = now.getTime();
  if (t < opensAt.getTime()) return { phase: "BEFORE", remainingMs: opensAt.getTime() - t };
  if (t > closesAt.getTime()) return { phase: "CLOSED", remainingMs: 0 };
  if (t <= lateAt) return { phase: "ON_TIME", remainingMs: lateAt - t };
  return { phase: "LATE", remainingMs: closesAt.getTime() - t };
}

/** Sans pointage à la fin de la séance, l'enseignant est absent. */
export function effectiveStatus(session: { status: string; endsAt: Date }, now: Date): SessionStatus {
  const status = (SESSION_STATUSES as readonly string[]).includes(session.status) ? (session.status as SessionStatus) : "PENDING";
  return status === "PENDING" && now >= session.endsAt ? "ABSENT" : status;
}

// — Position ————————————————————————————————————————————————————————————

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export const isGeoPoint = (p: unknown): p is GeoPoint => {
  const q = p as GeoPoint | null;
  return (
    !!q &&
    Number.isFinite(q.latitude) &&
    Number.isFinite(q.longitude) &&
    Math.abs(q.latitude) <= 90 &&
    Math.abs(q.longitude) <= 180
  );
};

/** Distance à vol d'oiseau, en mètres (formule de haversine). */
export function distanceMeters(a: GeoPoint, b: GeoPoint): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export type PositionCheck =
  | { ok: true; distance: number }
  | { ok: false; reason: "NOT_CONFIGURED" | "INVALID" | "TOO_FAR"; distance?: number };

/** Le téléphone est-il dans le rayon de l'école ? */
export function checkPosition(
  school: { latitude: number | null; longitude: number | null; radius: number },
  at: unknown,
): PositionCheck {
  if (school.latitude == null || school.longitude == null) return { ok: false, reason: "NOT_CONFIGURED" };
  if (!isGeoPoint(at)) return { ok: false, reason: "INVALID" };
  const distance = Math.round(distanceMeters({ latitude: school.latitude, longitude: school.longitude }, at));
  return distance <= school.radius ? { ok: true, distance } : { ok: false, reason: "TOO_FAR", distance };
}

// — Séances attendues ———————————————————————————————————————————————————

/** « 2026-11-20 » : la clé d'un jour (UTC). */
export const dayKey = (date: Date) => date.toISOString().slice(0, 10);
export const startOfDayUtc = (date: Date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));

/**
 * Activer ou couper le module. À la première activation, le pointage commence
 * ce jour-là : aucun jour antérieur n'est généré, donc personne n'est compté
 * absent avant. Une réactivation reprend là où le module s'était arrêté.
 */
export function timesheetSwitchData(enabled: boolean, startDate: Date | null, now: Date) {
  if (!enabled) return { timesheetEnabled: false };
  if (startDate) return { timesheetEnabled: true };
  const today = startOfDayUtc(now);
  return { timesheetEnabled: true, timesheetStartDate: today, timesheetGeneratedThrough: new Date(today.getTime() - 24 * 60 * MINUTE) };
}

export interface PlannedSlot {
  id: string;
  dayOfWeek: number;
  startMinutes: number;
  endMinutes: number;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  /** L'enseignant de la matière dans cette classe ; sans enseignant, pas de séance. */
  teacherId: string | null;
}

export interface PlannedSession {
  scheduleSlotId: string;
  teacherId: string;
  date: Date;
  startsAt: Date;
  endsAt: Date;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
}

/** Les séances d'un jour d'après l'emploi du temps ; aucune un jour non travaillé. */
export function plannedSessions(slots: PlannedSlot[], date: Date, nonWorkingDays: Set<string>): PlannedSession[] {
  const day = startOfDayUtc(date);
  if (nonWorkingDays.has(dayKey(day))) return [];
  const weekday = isoWeekday(day);
  return slots
    .filter((s) => s.dayOfWeek === weekday && s.teacherId && s.endMinutes > s.startMinutes)
    .map((s) => ({
      scheduleSlotId: s.id,
      teacherId: s.teacherId!,
      date: day,
      startsAt: new Date(day.getTime() + s.startMinutes * MINUTE),
      endsAt: new Date(day.getTime() + s.endMinutes * MINUTE),
      classId: s.classId,
      className: s.className,
      subjectId: s.subjectId,
      subjectName: s.subjectName,
    }));
}

/** Les jours de `from` à `to` inclus (UTC). */
export function daysBetween(from: Date, to: Date): Date[] {
  const days: Date[] = [];
  for (let d = startOfDayUtc(from); d <= to; d = new Date(d.getTime() + 24 * 60 * MINUTE)) days.push(d);
  return days;
}

// — Mois ————————————————————————————————————————————————————————————————

/** « 2026-11 » → bornes du mois (UTC) ; null si illisible. */
export function monthRange(key: string | null | undefined): { key: string; start: Date; end: Date } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(key ?? "");
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  if (month < 0 || month > 11) return null;
  return { key: m[0], start: new Date(Date.UTC(year, month, 1)), end: new Date(Date.UTC(year, month + 1, 1)) };
}
export const monthKeyOf = (date: Date) => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
/** « 2026-11 » → « Novembre 2026 ». */
export function monthLabelOf(key: string): string {
  const range = monthRange(key);
  if (!range) return key;
  const name = MONTHS[range.start.getUTCMonth()];
  return `${name[0].toUpperCase()}${name.slice(1)} ${range.start.getUTCFullYear()}`;
}

// — Affichage ————————————————————————————————————————————————————————————

/** JJ/MM/AAAA. */
export const dmy = (date: Date) =>
  `${String(date.getUTCDate()).padStart(2, "0")}/${String(date.getUTCMonth() + 1).padStart(2, "0")}/${date.getUTCFullYear()}`;
/** HH:MM. */
export const hm = (date: Date) => `${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")}`;
/** 750 → « 12 h 30 », 120 → « 2 h ». */
export function hoursLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}

export const sessionMinutes = (s: { startsAt: Date; endsAt: Date }) =>
  Math.max(0, Math.round((s.endsAt.getTime() - s.startsAt.getTime()) / MINUTE));

// — Paie ————————————————————————————————————————————————————————————————

export interface PaySession {
  teacherId: string;
  replacementTeacherId: string | null;
  status: string;
  startsAt: Date;
  endsAt: Date;
  lateMinutes: number;
  subjectName?: string;
  /** Prix de l'heure de la matière, pour un enseignant qui n'a pas son propre prix. */
  subjectRate?: number | null;
}

export interface PayAdjustment {
  kind: string;
  amount: number;
}

/** Une ligne des honoraires : les heures d'une matière à un même prix. */
export interface PayPart {
  subject: string;
  rate: number | null;
  minutes: number;
  amount: number;
}

export interface TeacherPay {
  teacherId: string;
  /** Prix de l'heure propre à l'enseignant : il passe avant le prix de la matière. */
  hourlyRate: number | null;
  /** Honoraires matière par matière (absent des paies validées avant les prix par matière). */
  parts?: PayPart[];
  /** Minutes payées sans aucun prix connu (ni matière ni enseignant) : comptées 0 MRU. */
  unpricedMinutes?: number;
  /** Minutes payées : séances présentes ou en retard, et remplacements faits. */
  minutes: number;
  replacementMinutes: number;
  honoraires: number;
  lateMinutes: number;
  lateDeduction: number;
  advances: number;
  otherDeductions: number;
  deductions: number;
  net: number;
  counts: Record<SessionStatus, number>;
}

/**
 * La paie d'un enseignant pour un mois. Un enseignant qui a son propre prix
 * de l'heure est payé à ce prix pour toutes ses séances ; sinon chaque séance
 * est payée au prix de l'heure de sa matière (Physique 1 300 MRU/h, Maths
 * 200 MRU/h…). Les montants sont arrondis une fois par matière, sur
 * le total de ses heures, comme sur la fiche papier : 3 séances de 50 min à
 * 100 MRU/h font 250 MRU, pas 3 × 83.
 */
export function computeTeacherPay(
  teacherId: string,
  hourlyRate: number | null,
  sessions: PaySession[],
  adjustments: PayAdjustment[],
  lateRule: LateDeduction,
  now: Date,
): TeacherPay {
  const rateOf = (s: PaySession) => hourlyRate ?? s.subjectRate ?? null;
  const parts = new Map<string, PayPart>();
  const pay = (s: PaySession, m: number) => {
    const rate = rateOf(s);
    const subject = s.subjectName ?? "";
    const key = `${subject} ${rate ?? ""}`;
    const part = parts.get(key) ?? { subject, rate, minutes: 0, amount: 0 };
    part.minutes += m;
    parts.set(key, part);
  };
  let lateCost = 0;
  const counts = Object.fromEntries(SESSION_STATUSES.map((s) => [s, 0])) as Record<SessionStatus, number>;
  let minutes = 0;
  let replacementMinutes = 0;
  let lateMinutes = 0;
  for (const s of sessions) {
    const status = effectiveStatus(s, now);
    if (s.teacherId === teacherId) {
      counts[status]++;
      if (status === "PRESENT" || status === "LATE") {
        minutes += sessionMinutes(s);
        pay(s, sessionMinutes(s));
      }
      if (status === "LATE") {
        const late = Math.min(Math.max(0, s.lateMinutes), sessionMinutes(s));
        lateMinutes += late;
        lateCost += late * (rateOf(s) ?? 0);
      }
    } else if (status === "REPLACED" && s.replacementTeacherId === teacherId) {
      const m = sessionMinutes(s);
      minutes += m;
      replacementMinutes += m;
      pay(s, m);
    }
  }
  const payParts = [...parts.values()]
    .map((p) => ({ ...p, amount: Math.round((p.minutes * (p.rate ?? 0)) / 60) }))
    .sort((a, b) => a.subject.localeCompare(b.subject, "fr") || (a.rate ?? 0) - (b.rate ?? 0));
  const honoraires = payParts.reduce((sum, p) => sum + p.amount, 0);
  const unpricedMinutes = payParts.filter((p) => p.rate == null).reduce((sum, p) => sum + p.minutes, 0);
  const lateDeduction = lateRule === "PRORATA" ? Math.round(lateCost / 60) : 0;
  const advances = adjustments.filter((a) => a.kind === "ADVANCE").reduce((sum, a) => sum + a.amount, 0);
  const otherDeductions = adjustments.filter((a) => a.kind !== "ADVANCE").reduce((sum, a) => sum + a.amount, 0);
  const deductions = lateDeduction + advances + otherDeductions;
  return {
    teacherId,
    hourlyRate,
    parts: payParts,
    unpricedMinutes,
    minutes,
    replacementMinutes,
    honoraires,
    lateMinutes,
    lateDeduction,
    advances,
    otherDeductions,
    deductions,
    net: honoraires - deductions,
    counts,
  };
}

/**
 * Le taux horaire à afficher pour une paie : un seul prix, ou chaque matière
 * avec le sien. Paies validées avant les prix par matière : le taux de l'enseignant.
 */
export function payRates(pay: Pick<TeacherPay, "hourlyRate" | "parts">): { subject: string; rate: number | null }[] {
  const priced = (pay.parts ?? []).filter((p) => p.minutes > 0);
  if (priced.length === 0) return [{ subject: "", rate: pay.hourlyRate }];
  const distinct = new Set(priced.map((p) => p.rate));
  if (distinct.size === 1) return [{ subject: "", rate: priced[0].rate }];
  return priced.map((p) => ({ subject: p.subject, rate: p.rate }));
}

/** Les mois consultables, du plus récent au plus ancien : depuis l'activation du pointage, 12 au plus. */
export function timesheetMonths(startDate: Date | null, now: Date): string[] {
  const keys: string[] = [];
  const first = startDate ? Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), 1) : null;
  for (let i = 0; i < 12; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    if (first != null && d.getTime() < first) break;
    keys.push(monthKeyOf(d));
  }
  return keys;
}
