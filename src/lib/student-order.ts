import type { Prisma } from "@prisma/client";

/**
 * Ordre des élèves dans les listes, les feuilles de notes, la saisie, les
 * présences et les bulletins : par matricule (2026-0001, 2026-0002…), donc
 * dans l'ordre d'inscription. Corriger le nom d'un élève ne le déplace pas
 * et ne change pas son N°. Un élève sans matricule vient après, par nom.
 *
 * Les menus où l'on cherche un élève par son nom (encaissement, famille,
 * discipline) restent en ordre alphabétique.
 */
export const STUDENT_ORDER_BY: Prisma.StudentOrderByWithRelationInput[] = [
  { matricule: { sort: "asc", nulls: "last" } },
  { lastName: "asc" },
  { firstName: "asc" },
];

const numeric = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });

type Orderable = { matricule?: string | null; firstName: string; lastName: string };

/** Le même ordre, en mémoire : « 2026-0009 » avant « 2026-0010 », « 45 » avant « 123 ». */
export function compareStudents(a: Orderable, b: Orderable): number {
  if (a.matricule && b.matricule) {
    const byNumber = numeric.compare(a.matricule, b.matricule);
    if (byNumber !== 0) return byNumber;
  } else if (a.matricule) {
    return -1;
  } else if (b.matricule) {
    return 1;
  }
  return a.lastName.localeCompare(b.lastName, "fr") || a.firstName.localeCompare(b.firstName, "fr");
}
