import { timingSafeEqual } from "node:crypto";
import { sendDueReminders } from "@/lib/check-in-push";

export const dynamic = "force-dynamic";

/**
 * Appelé chaque minute (pendant les heures de cours) par un service de
 * planification : envoie les alarmes du pointage dont l'heure vient de
 * passer. Protégé par la clé CRON_SECRET (en-tête « Authorization: Bearer … »,
 * comme les tâches planifiées de Vercel). Sans alarme à envoyer, la base
 * n'est pas sollicitée.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const ok =
    !!secret && given.length === secret.length && timingSafeEqual(Buffer.from(given), Buffer.from(secret));
  if (!ok) return new Response("Non autorisé", { status: 401 });
  try {
    const result = await sendDueReminders();
    return Response.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
