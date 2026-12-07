import { test } from "node:test";
import assert from "node:assert/strict";

import { compareStudents, studentListOrderOf, studentOrderBy } from "../src/lib/student-order";
import { orderStudents } from "../src/lib/mark-sheet";

const students = [
  { id: "c", firstName: "Aicha", lastName: "Ba", matricule: "2026-0003" },
  { id: "a", firstName: "Zeinebou", lastName: "Sy", matricule: "2026-0001" },
  { id: "b", firstName: "Mohamed", lastName: "Ahmed", matricule: "2026-0002" },
];

test("élèves rangés par matricule : 2026-0001, 0002, 0003, pas par nom", () => {
  assert.deepEqual(
    [...students].sort(compareStudents).map((s) => s.matricule),
    ["2026-0001", "2026-0002", "2026-0003"],
  );
  // La requête en base suit le même ordre.
  assert.deepEqual(studentOrderBy()[0], { matricule: { sort: "asc", nulls: "last" } });
  assert.deepEqual(studentOrderBy("MATRICULE")[0], { matricule: { sort: "asc", nulls: "last" } });
});

test("corriger le nom d'un élève ne change ni sa place ni son N°", () => {
  const before = orderStudents(students, "NUMBER").map((s) => [s.id, s.number]);
  const renamed = students.map((s) => (s.id === "a" ? { ...s, firstName: "Aminetou", lastName: "Abdallahi" } : s));
  const after = orderStudents(renamed, "NUMBER").map((s) => [s.id, s.number]);
  assert.deepEqual(after, before);
  assert.deepEqual(before, [
    ["a", 1],
    ["b", 2],
    ["c", 3],
  ]);
});

test("numéros saisis par l'école : 9 avant 10, 45 avant 123 ; sans matricule : à la fin, par nom", () => {
  const mixed = [
    { firstName: "A", lastName: "Sans", matricule: null },
    { firstName: "B", lastName: "Dix", matricule: "10" },
    { firstName: "C", lastName: "Neuf", matricule: "9" },
    { firstName: "D", lastName: "Cent", matricule: "123" },
    { firstName: "E", lastName: "Quarante", matricule: "45" },
  ];
  assert.deepEqual(
    mixed.sort(compareStudents).map((s) => s.matricule),
    ["9", "10", "45", "123", null],
  );
});

test("école réglée en ordre alphabétique : rangés et numérotés par nom", () => {
  assert.deepEqual(studentOrderBy("NAME"), [{ lastName: "asc" }, { firstName: "asc" }]);
  assert.deepEqual(
    orderStudents(students, "NUMBER", "NAME").map((s) => [s.lastName, s.number]),
    [
      ["Ahmed", 1],
      ["Ba", 2],
      ["Sy", 3],
    ],
  );
});

test("réglage absent ou inconnu : par matricule", () => {
  assert.equal(studentListOrderOf(null), "MATRICULE");
  assert.equal(studentListOrderOf("MATRICULE"), "MATRICULE");
  assert.equal(studentListOrderOf("autre"), "MATRICULE");
  assert.equal(studentListOrderOf("NAME"), "NAME");
});
