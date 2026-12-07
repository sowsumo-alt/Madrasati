import webpush from "web-push";
import { revalidateTag, unstable_cache } from "next/cache";
import { basePrisma } from "@/lib/prisma";
import { CONTACT_EMAIL } from "@/lib/contact";
import { checkInRuleOf, checkInWindow, dayKey, plannedSessions, startOfDayUtc } from "@/lib/timesheet";
import { timesheetAccess } from "@/lib/timesheet-access";
import { plannedSlots } from "@/lib/timesheet-data";
import { dueReminders, reminderMessage, remindersForSessions, type Reminder } from "@/lib/check-in-reminders";

/**
 * Envoi des alarmes du pointage (Web Push) aux téléphones des enseignants.
 *
 * Économe pour la base : la liste des alarmes de la journée est calculée une
 * fois (cache de Vercel, rafraîchi toutes les 30 min ou dès qu'un réglage,
 * un module ou un téléphone change), et l'appel de chaque minute ne touche la
 * base que lorsqu'une alarme est à envoyer.
 */
const TAG = "check-in-reminders";
const DAY = 24 * 60 * 60_000;

export function pushPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY || null;
}

function configure(): boolean {
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return false;
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || `mailto:${CONTACT_EMAIL}`, pub, priv);
  return true;
}

/** Après un changement (réglages, module, téléphone abonné) : la liste du jour est recalculée. */
export function forgetReminders() {
  revalidateTag(TAG);
}

/** Les alarmes du jour, pour toutes les écoles où le pointage est ouvert et un téléphone abonné. */
async function buildReminders(day: string): Promise<Reminder[]> {
  const today = new Date(`${day}T00:00:00Z`);
  const schools = await basePrisma.school.findMany({
    where: { timesheetEnabled: true, timesheetStartDate: { lte: today }, pushSubscriptions: { some: {} } },
    select: {
      id: true,
      timesheetEnabled: true,
      timesheetTrialEndsAt: true,
      checkInOpensBefore: true,
      checkInLateAfter: true,
      checkInClosesAfter: true,
    },
  });
  const out: Reminder[] = [];
  for (const school of schools) {
    // Essai terminé dans la journée : plus d'alarme après la fin.
    const access = timesheetAccess(school, today);
    if (!access.active) continue;
    const [slots, holidays, year, subscribed] = await Promise.all([
      plannedSlots(school.id),
      basePrisma.holiday.findMany({
        where: { OR: [{ schoolId: school.id }, { schoolId: null }], date: { gte: today, lt: new Date(today.getTime() + DAY) } },
        select: { date: true },
      }),
      basePrisma.academicYear.findFirst({ where: { schoolId: school.id, isCurrent: true }, select: { startDate: true, endDate: true } }),
      basePrisma.pushSubscription.findMany({ where: { schoolId: school.id }, select: { userId: true }, distinct: ["userId"] }),
    ]);
    if (year && (today < startOfDayUtc(year.startDate) || today > year.endDate)) continue;
    const sessions = plannedSessions(slots, today, new Set(holidays.map((h) => dayKey(h.date))));
    if (sessions.length === 0) continue;
    const teachers = await basePrisma.teacher.findMany({
      where: { id: { in: [...new Set(sessions.map((s) => s.teacherId))] }, userId: { in: subscribed.map((s) => s.userId) } },
      select: { id: true, userId: true },
    });
    const userOf = new Map(teachers.map((t) => [t.id, t.userId]));
    out.push(
      ...remindersForSessions(
        sessions.map((s) => ({ ...s, userId: userOf.get(s.teacherId) ?? null })),
        school.id,
        checkInRuleOf(school),
      ),
    );
  }
  return out;
}

function todaysReminders(now: Date): Promise<Reminder[]> {
  const day = dayKey(startOfDayUtc(now));
  return unstable_cache(() => buildReminders(day), [TAG, day], { tags: [TAG], revalidate: 1800 })();
}

export interface PushPayload {
  title: string;
  body: string;
  tag: string;
  url: string;
  kind: "OPEN" | "CLOSING" | "TEST";
}

/** Envoie à tous les téléphones d'un compte ; un téléphone qui refuse (désabonné) est oublié. */
export async function pushToUser(userId: string, payload: PushPayload): Promise<number> {
  if (!configure()) return 0;
  const subs = await basePrisma.pushSubscription.findMany({ where: { userId }, select: { id: true, endpoint: true, p256dh: true, auth: true } });
  let delivered = 0;
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify(payload),
          // Urgence haute : le téléphone sort de veille pour afficher l'alarme. Inutile après 10 min.
          { TTL: 600, urgency: "high" },
        );
        delivered++;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await basePrisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => {});
      }
    }),
  );
  return delivered;
}

/**
 * L'appel de chaque minute : envoie les alarmes dont l'heure vient de passer,
 * une seule fois chacune. L'alarme de fermeture ne part pas si l'enseignant
 * a déjà pointé (ou si la séance a été corrigée).
 */
export async function sendDueReminders(now = new Date()): Promise<{ due: number; sent: number }> {
  if (!configure()) return { due: 0, sent: 0 };
  const due = dueReminders(await todaysReminders(now), now);
  if (due.length === 0) return { due: 0, sent: 0 };

  // Réserve chaque alarme : un deuxième appel simultané ne la renverra pas.
  const fresh: Reminder[] = [];
  for (const r of due) {
    const inserted = await basePrisma.$executeRaw`
      INSERT INTO "check_in_reminders" ("key", "schoolId") VALUES (${r.key}, ${r.schoolId}) ON CONFLICT ("key") DO NOTHING`;
    if (inserted > 0) fresh.push(r);
  }
  let sent = 0;
  for (const r of fresh) {
    const startsAt = new Date(r.startsAt);
    if (r.kind === "CLOSING") {
      const session = await basePrisma.teachingSession.findFirst({
        where: { schoolId: r.schoolId, teacherId: r.teacherId, startsAt },
        select: { status: true },
      });
      if (session && session.status !== "PENDING") continue;
    }
    const school = await basePrisma.school.findUnique({
      where: { id: r.schoolId },
      select: { checkInOpensBefore: true, checkInLateAfter: true, checkInClosesAfter: true },
    });
    const { closesAt } = checkInWindow(startsAt, checkInRuleOf(school ?? {}));
    const message = reminderMessage(r, closesAt);
    sent += await pushToUser(r.userId, { ...message, tag: `pointage-${r.startsAt}`, url: "/enseignant", kind: r.kind });
  }
  // Ménage : les alarmes de plus de deux jours ne servent plus.
  await basePrisma.checkInReminder.deleteMany({ where: { sentAt: { lt: new Date(now.getTime() - 2 * DAY) } } });
  return { due: due.length, sent };
}
