import type { Prisma } from "@prisma/client";

/**
 * Ordre des élèves dans les listes, les feuilles de notes, la saisie, les
 * présences et les bulletins — réglé par chaque école dans Paramètres :
 *
 * - « MATRICULE » (par défaut) : 2026-0001, 2026-0002…, donc l'ordre
 *   d'inscription. Corriger le nom d'un élève ne le déplace pas et ne change
 *   pas son N°. Un élève sans matricule vient après, par nom ;
 * - « NAME » : ordre alphabétique (nom de famille, puis prénom), pour l'école
 *   qui le préfère. Corriger un nom peut alors déplacer l'élève.
 *
 * Les menus où l'on cherche un élève par son nom (encaissement, famille,
 * discipline) restent en ordre alphabétique dans les deux cas.
 */
export const STUDENT_LIST_ORDERS = ["MATRICULE", "NAME"] as const;
export type StudentListOrder = (typeof STUDENT_LIST_ORDERS)[number];

export function studentListOrderOf(value: string | null | undefined): StudentListOrder {
  return value === "NAME" ? "NAME" : "MATRICULE";
}

const BY_NAME: Prisma.StudentOrderByWithRelationInput[] = [{ lastName: "asc" }, { firstName: "asc" }];
const BY_MATRICULE: Prisma.StudentOrderByWithRelationInput[] = [
  { matricule: { sort: "asc", nulls: "last" } },
  ...BY_NAME,
];

/** L'ordre de la requête en base, pour le réglage de l'école. */
export function studentOrderBy(order: StudentListOrder = "MATRICULE"): Prisma.StudentOrderByWithRelationInput[] {
  return order === "NAME" ? BY_NAME : BY_MATRICULE;
}

/** Le réglage de l'école (une colonne, lue à chaque liste). */
export async function loadStudentOrder(
  db: {
    school: {
      findUnique(args: { where: { id: string }; select: { studentOrder: true } }): PromiseLike<{ studentOrder: string } | null>;
    };
  },
  schoolId: string,
): Promise<StudentListOrder> {
  const school = await db.school.findUnique({ where: { id: schoolId }, select: { studentOrder: true } });
  return studentListOrderOf(school?.studentOrder);
}

const numeric = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });

type Orderable = { matricule?: string | null; firstName: string; lastName: string };

const compareNames = (a: Orderable, b: Orderable) =>
  a.lastName.localeCompare(b.lastName, "fr") || a.firstName.localeCompare(b.firstName, "fr");

/** Par matricule, en mémoire : « 2026-0009 » avant « 2026-0010 », « 45 » avant « 123 ». */
export function compareStudents(a: Orderable, b: Orderable): number {
  if (a.matricule && b.matricule) {
    const byNumber = numeric.compare(a.matricule, b.matricule);
    if (byNumber !== 0) return byNumber;
  } else if (a.matricule) {
    return -1;
  } else if (b.matricule) {
    return 1;
  }
  return compareNames(a, b);
}

/** Le même ordre que studentOrderBy, en mémoire. */
export function studentComparator(order: StudentListOrder = "MATRICULE"): (a: Orderable, b: Orderable) => number {
  return order === "NAME" ? compareNames : compareStudents;
}
