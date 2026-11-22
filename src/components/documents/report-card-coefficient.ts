/**
 * Total des coefficients d'un bulletin : la somme de toutes les matières
 * imprimées, notées ou pas encore. La moyenne générale, elle, ne compte que
 * les matières qui ont une moyenne (voir generalAverage) : quand il en manque,
 * une phrase sous le tableau dit sur combien de coefficients elle est calculée.
 */
export function coefficientTotal(rows: { coefficient: number }[]): number {
  return rows.reduce((sum, r) => sum + r.coefficient, 0);
}

/**
 * La phrase sous le tableau quand une partie seulement des matières est
 * notée ; null quand toutes le sont, ou aucune (pas de moyenne à expliquer).
 */
export function partialAverageNote(rows: { average: number | null; coefficient: number }[]): string | null {
  const counted = rows.reduce((sum, r) => sum + (r.average != null && r.coefficient > 0 ? r.coefficient : 0), 0);
  const total = coefficientTotal(rows);
  if (counted === 0 || counted === total) return null;
  return `Moyenne calculée sur les matières déjà notées : ${counted} coefficients sur ${total}. Une matière sans note (—) n'y entre pas encore.`;
}
