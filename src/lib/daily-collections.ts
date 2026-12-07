import { receiptKey } from "@/lib/financial-report";

/**
 * L'argent entré chaque jour : total, nombre de reçus et montant par mode de
 * paiement. Un reçu familial (plusieurs enfants) compte pour un reçu.
 *
 * Le jour est celui de l'heure UTC, qui est l'heure de la Mauritanie
 * (UTC+0, sans heure d'été). Les reçus annulés ne sont plus dans les
 * paiements : ils ne comptent pas.
 */
export interface DailyCollection {
  /** « 2026-12-07 ». */
  day: string;
  amount: number;
  receipts: number;
  /** Montant par mode de paiement (CASH, BAKILY…). */
  byMethod: Record<string, number>;
}

export interface CollectedPayment {
  amount: number;
  method: string;
  paidAt: Date | string;
  receiptNumber: string;
}

export function dayKeyOf(at: Date | string): string {
  return (typeof at === "string" ? new Date(at) : at).toISOString().slice(0, 10);
}

/** Les jours où de l'argent est entré, du plus récent au plus ancien. */
export function collectionsByDay(payments: CollectedPayment[]): DailyCollection[] {
  const days = new Map<string, { amount: number; receipts: Set<string>; byMethod: Record<string, number> }>();
  for (const p of payments) {
    const key = dayKeyOf(p.paidAt);
    const day = days.get(key) ?? { amount: 0, receipts: new Set<string>(), byMethod: {} };
    day.amount += p.amount;
    day.receipts.add(receiptKey(p.receiptNumber));
    day.byMethod[p.method] = (day.byMethod[p.method] ?? 0) + p.amount;
    days.set(key, day);
  }
  return [...days.entries()]
    .map(([day, d]) => ({ day, amount: d.amount, receipts: d.receipts.size, byMethod: d.byMethod }))
    .sort((a, b) => b.day.localeCompare(a.day));
}

/** Ce qui est entré le jour donné (aujourd'hui par défaut). */
export function collectedOn(payments: CollectedPayment[], at: Date = new Date()): { amount: number; receipts: number } {
  const key = dayKeyOf(at);
  const day = collectionsByDay(payments.filter((p) => dayKeyOf(p.paidAt) === key))[0];
  return { amount: day?.amount ?? 0, receipts: day?.receipts ?? 0 };
}
