import { test } from "node:test";
import assert from "node:assert/strict";

import { dueCheckInSound } from "../src/lib/check-in-sound";

const at = (hm: string) => new Date(`2026-11-16T${hm}:00Z`);
// Cours de 8 h : pointage ouvert de 7 h 50 à 8 h 15.
const win = { opensAt: at("07:50"), closesAt: at("08:15") };

test("son à l'ouverture du pointage, une seule fois", () => {
  assert.equal(dueCheckInSound(win, at("07:49"), at("07:50")), "open");
  assert.equal(dueCheckInSound(win, at("07:50"), at("07:51")), null);
  assert.equal(dueCheckInSound(win, at("07:40"), at("07:45")), null);
});

test("rappel 5 min avant la fermeture, rien après la fermeture", () => {
  assert.equal(dueCheckInSound(win, at("08:09"), at("08:10")), "closing");
  assert.equal(dueCheckInSound(win, at("08:10"), at("08:11")), null);
  assert.equal(dueCheckInSound(win, at("08:15"), at("08:16")), null);
});

test("fenêtre trop courte pour un rappel : seulement le son d'ouverture", () => {
  const short = { opensAt: at("07:58"), closesAt: at("08:02") };
  assert.equal(dueCheckInSound(short, at("07:57"), at("07:58")), "open");
  assert.equal(dueCheckInSound(short, at("07:58"), at("08:01")), null);
});
