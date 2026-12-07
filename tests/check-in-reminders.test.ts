import { test } from "node:test";
import assert from "node:assert/strict";

import { dueReminders, reminderMessage, remindersForSessions } from "../src/lib/check-in-reminders";
import { DEFAULT_CHECK_IN_RULE } from "../src/lib/timesheet";

const at = (hm: string) => new Date(`2026-11-16T${hm}:00Z`);
const sessions = [
  { teacherId: "t1", userId: "u1", startsAt: at("08:00"), className: "1AS", subjectName: "Mathématiques" },
  { teacherId: "t2", userId: null, startsAt: at("08:00"), className: "2AS", subjectName: "Physique" },
  { teacherId: "t1", userId: "u1", startsAt: at("10:00"), className: "3AS", subjectName: "Mathématiques" },
];

test("deux alarmes par cours : ouverture et 5 min avant la fermeture ; rien sans compte", () => {
  const list = remindersForSessions(sessions, "s1", DEFAULT_CHECK_IN_RULE);
  assert.deepEqual(
    list.map((r) => [r.kind, r.at.slice(11, 16), r.teacherId]),
    [
      ["OPEN", "07:50", "t1"],
      ["CLOSING", "08:10", "t1"],
      ["OPEN", "09:50", "t1"],
      ["CLOSING", "10:10", "t1"],
    ],
  );
  assert.equal(list[0].key, "t1|2026-11-16T08:00:00.000Z|OPEN");
});

test("fenêtre trop courte : pas d'alarme de fermeture", () => {
  const list = remindersForSessions([sessions[0]], "s1", { opensBefore: 0, lateAfter: 2, closesAfter: 3 });
  assert.deepEqual(list.map((r) => r.kind), ["OPEN"]);
});

test("une alarme part à son heure, encore 3 min si l'appel est en retard, jamais avant ni après", () => {
  const list = remindersForSessions(sessions, "s1", DEFAULT_CHECK_IN_RULE);
  assert.deepEqual(dueReminders(list, new Date("2026-11-16T07:49:59Z")), []);
  assert.deepEqual(dueReminders(list, at("07:50")).map((r) => r.kind), ["OPEN"]);
  assert.deepEqual(dueReminders(list, new Date("2026-11-16T07:52:59Z")).map((r) => r.kind), ["OPEN"]);
  assert.deepEqual(dueReminders(list, at("07:53")), []);
});

test("textes de la notification", () => {
  const [open, closing] = remindersForSessions([sessions[0]], "s1", DEFAULT_CHECK_IN_RULE);
  assert.deepEqual(reminderMessage(open, at("08:15")), {
    title: "⏰ C'est l'heure de pointer — 08:00",
    body: "1AS · Mathématiques. Ouvrez Madrasati et appuyez sur « Je suis en classe » (jusqu'à 08:15).",
  });
  assert.match(reminderMessage(closing, at("08:15")).title, /ferme à 08:15/);
});
