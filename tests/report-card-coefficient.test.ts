import { test } from "node:test";
import assert from "node:assert/strict";

import { coefficientTotal, partialAverageNote } from "../src/components/documents/report-card-coefficient";

// Le bulletin de 2AS du 1er trimestre : des devoirs saisis, pas encore de
// composition, donc aucune moyenne de matière. Coefficients 5, 4, 2, 6, 2, 1,
// 1, 1, 1, 3, 1.
const coefficients = [5, 4, 2, 6, 2, 1, 1, 1, 1, 3, 1];

test("total des coefficients : toutes les matières du bulletin, même sans note (27, pas 0)", () => {
  const rows = coefficients.map((coefficient) => ({ coefficient, average: null }));
  assert.equal(coefficientTotal(rows), 27);
  // Aucune moyenne : rien à expliquer sous le tableau.
  assert.equal(partialAverageNote(rows), null);
});

test("matières en partie notées : la phrase dit sur combien de coefficients la moyenne est calculée", () => {
  const rows = coefficients.map((coefficient, i) => ({ coefficient, average: i < 2 ? 12 : null }));
  assert.equal(coefficientTotal(rows), 27);
  assert.match(partialAverageNote(rows) ?? "", /9 coefficients sur 27/);
});

test("toutes les matières notées : total complet, pas de phrase", () => {
  const rows = coefficients.map((coefficient) => ({ coefficient, average: 10 }));
  assert.equal(coefficientTotal(rows), 27);
  assert.equal(partialAverageNote(rows), null);
});
