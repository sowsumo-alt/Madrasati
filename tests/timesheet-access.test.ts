import { test } from "node:test";
import assert from "node:assert/strict";

import { describeTimesheetAccess, timesheetAccess, timesheetModeData } from "../src/lib/timesheet-access";

const now = new Date("2026-12-07T10:00:00Z");

test("essai de 15 jours : ouvert, jours restants comptés", () => {
  const data = timesheetModeData("TRIAL", now);
  assert.deepEqual(data, { timesheetEnabled: true, timesheetTrialEndsAt: new Date("2026-12-22T10:00:00Z") });
  const access = timesheetAccess({ timesheetEnabled: true, timesheetTrialEndsAt: data.timesheetTrialEndsAt! }, now);
  assert.equal(access.state, "TRIAL");
  assert.equal(access.active, true);
  assert.equal(access.daysLeft, 15);
  assert.equal(describeTimesheetAccess(access), "Essai gratuit : 15 jours restants (jusqu'au 22 décembre 2026)");
});

test("après 15 jours sans paiement : le module se ferme seul", () => {
  const end = timesheetModeData("TRIAL", now).timesheetTrialEndsAt!;
  const day14 = timesheetAccess({ timesheetEnabled: true, timesheetTrialEndsAt: end }, new Date("2026-12-21T12:00:00Z"));
  assert.equal(day14.active, true);
  assert.equal(day14.daysLeft, 1);
  const after = timesheetAccess({ timesheetEnabled: true, timesheetTrialEndsAt: end }, new Date("2026-12-22T10:00:01Z"));
  assert.equal(after.state, "EXPIRED");
  assert.equal(after.active, false);
});

test("passé en payant : ouvert sans date de fin", () => {
  assert.deepEqual(timesheetModeData("PRO", now), { timesheetEnabled: true, timesheetTrialEndsAt: null });
  const access = timesheetAccess({ timesheetEnabled: true, timesheetTrialEndsAt: null }, now);
  assert.equal(access.state, "PRO");
  assert.equal(access.active, true);
});

test("désactivé : fermé, la date d'essai déjà utilisée reste connue", () => {
  assert.deepEqual(timesheetModeData("OFF", now), { timesheetEnabled: false });
  const access = timesheetAccess({ timesheetEnabled: false, timesheetTrialEndsAt: new Date("2026-11-01T00:00:00Z") }, now);
  assert.equal(access.state, "OFF");
  assert.equal(access.active, false);
  assert.equal(timesheetAccess(null, now).active, false);
});
