import { test } from "node:test";
import assert from "node:assert/strict";

import {
  computeSubjectAverage,
  defaultGradingConfig,
  examKindsFor,
  newExamKindOf,
  parseGradingConfig,
  type GradingConfig,
} from "../src/lib/grading-config";
import { examKindsForClass } from "../src/lib/report-card-compute";
import { sheetCountOf } from "../src/lib/mark-sheet";

// Le Fondamental et le Préscolaire ne font pas de devoirs : une composition
// par matière et par trimestre.

test("Fondamental et Préscolaire : seule la composition est proposée", () => {
  const config = defaultGradingConfig();
  assert.deepEqual(examKindsForClass(config, "3AF", "3AF"), ["COMPOSITION"]);
  assert.deepEqual(examKindsForClass(config, "", "6AF B"), ["COMPOSITION"]);
  assert.deepEqual(examKindsForClass(config, "Petite Section", "Petite Section"), ["COMPOSITION"]);
  assert.deepEqual(examKindsForClass(config, "Jardin", "Jardin"), ["COMPOSITION"]);
  // Le collège et le lycée gardent devoirs et compositions.
  assert.deepEqual(examKindsForClass(config, "2AS", "2AS"), ["DEVOIR", "CONTROLE", "INTERROGATION", "COMPOSITION"]);
  assert.deepEqual(examKindsForClass(config, "7SN", "7SN"), ["DEVOIR", "CONTROLE", "INTERROGATION", "COMPOSITION"]);
});

test("Fondamental : la note saisie dans la grille est une composition, une seule case sur la feuille papier", () => {
  const [part] = defaultGradingConfig().fundamental.parts;
  assert.equal(part.label, "Composition");
  assert.equal(newExamKindOf(part), "COMPOSITION");
  assert.equal(sheetCountOf(part), 1);
  // Le secondaire crée toujours des devoirs et des compositions.
  const [devoir, composition] = defaultGradingConfig().secondary.parts;
  assert.equal(newExamKindOf(devoir), "DEVOIR");
  assert.equal(newExamKindOf(composition), "COMPOSITION");
});

test("une note déjà saisie comme devoir au Fondamental compte toujours : aucun bulletin ne change", () => {
  const { fundamental } = defaultGradingConfig();
  // Ancienne grille « Toutes les notes » : 12 et 14 → 13, comme avant.
  assert.equal(computeSubjectAverage(fundamental, [[12, 14]]).average, 13);
  assert.equal(computeSubjectAverage(fundamental, [[15]]).average, 15);
});

test("règle enregistrée avec l'ancien modèle « Toutes les notes » : devient « Composition », même calcul", () => {
  const old = structuredClone(defaultGradingConfig()) as GradingConfig;
  old.fundamental = {
    parts: [{ id: "toutes", label: "Toutes les notes", kinds: [], weight: 1, multiple: "AVERAGE", required: true, examTitle: "Note" }],
    divisor: { mode: "AUTO" },
  };
  const upgraded = parseGradingConfig(JSON.parse(JSON.stringify(old)));
  assert.equal(upgraded.fundamental.parts[0].label, "Composition");
  assert.deepEqual(examKindsFor(upgraded.fundamental), ["COMPOSITION"]);
  assert.equal(computeSubjectAverage(upgraded.fundamental, [[12, 14]]).average, 13);
  // L'objet relu n'est pas modifié.
  assert.equal(old.fundamental.parts[0].id, "toutes");
});

test("une école dont le Fondamental fait des devoirs garde sa règle, et les devoirs restent proposés", () => {
  const config = defaultGradingConfig();
  config.fundamental = structuredClone(config.secondary);
  const reread = parseGradingConfig(JSON.parse(JSON.stringify(config)));
  assert.equal(reread.fundamental.parts.length, 2);
  assert.deepEqual(examKindsForClass(reread, "4AF", "4AF"), ["DEVOIR", "CONTROLE", "INTERROGATION", "COMPOSITION"]);

  // Un « Toutes les notes » que l'école a renommé n'est pas touché non plus.
  const renamed = defaultGradingConfig();
  renamed.fundamental.parts = [{ id: "toutes", label: "Notes du trimestre", kinds: [], weight: 1, multiple: "AVERAGE", required: true }];
  const kept = parseGradingConfig(JSON.parse(JSON.stringify(renamed)));
  assert.equal(kept.fundamental.parts[0].label, "Notes du trimestre");
  assert.deepEqual(examKindsFor(kept.fundamental), ["DEVOIR", "CONTROLE", "INTERROGATION", "COMPOSITION"]);
});
