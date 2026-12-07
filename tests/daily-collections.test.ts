import { test } from "node:test";
import assert from "node:assert/strict";

import { collectedOn, collectionsByDay } from "../src/lib/daily-collections";

const payments = [
  { amount: 3000, method: "CASH", paidAt: new Date("2026-12-07T08:15:00Z"), receiptNumber: "REC-2026-0010" },
  // Reçu familial : deux enfants, un seul reçu.
  { amount: 2000, method: "BAKILY", paidAt: new Date("2026-12-07T10:00:00Z"), receiptNumber: "REC-2026-0011-1" },
  { amount: 2000, method: "BAKILY", paidAt: new Date("2026-12-07T10:00:00Z"), receiptNumber: "REC-2026-0011-2" },
  { amount: 1500, method: "CASH", paidAt: new Date("2026-12-06T23:30:00Z"), receiptNumber: "REC-2026-0009" },
  { amount: 500, method: "CASH", paidAt: new Date("2026-12-01T09:00:00Z"), receiptNumber: "REC-2026-0001" },
];

test("argent entré par jour : total, reçus et modes de paiement, le plus récent en tête", () => {
  assert.deepEqual(collectionsByDay(payments), [
    { day: "2026-12-07", amount: 7000, receipts: 2, byMethod: { CASH: 3000, BAKILY: 4000 } },
    { day: "2026-12-06", amount: 1500, receipts: 1, byMethod: { CASH: 1500 } },
    { day: "2026-12-01", amount: 500, receipts: 1, byMethod: { CASH: 500 } },
  ]);
});

test("encaissé aujourd'hui : seulement les paiements du jour", () => {
  assert.deepEqual(collectedOn(payments, new Date("2026-12-07T18:00:00Z")), { amount: 7000, receipts: 2 });
  assert.deepEqual(collectedOn(payments, new Date("2026-12-05T12:00:00Z")), { amount: 0, receipts: 0 });
});

test("dates en texte (export Excel) : même résultat", () => {
  const rows = payments.map((p) => ({ ...p, paidAt: p.paidAt.toISOString().slice(0, 10) }));
  assert.equal(collectionsByDay(rows)[0].amount, 7000);
});
