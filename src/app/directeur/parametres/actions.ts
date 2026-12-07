"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requiredDateSchema } from "@/lib/iso-date";
import { prisma } from "@/lib/prisma";
import { requireRole } from "@/lib/session";
import { saveGradingConfig } from "@/lib/grading-config-data";
import type { GradingConfig } from "@/lib/grading-config";
import { ROLES } from "@/lib/roles";
import { imageDataUriSchema } from "@/lib/image-data-uri";
import { forgetSchool } from "@/lib/school-cache";

/**
 * Data URI d'image, plafonné pour éviter de gonfler la base. Assez large pour
 * un en-tête complet (image large avec le nom et les coordonnées de l'école),
 * sous la limite d'1 Mo d'une action serveur.
 */
const LOGO_MAX_CHARS = 750_000; // ~550 Ko une fois décodé

const schoolSchema = z.object({
  name: z.string().trim().min(1, "Le nom de l'école est requis"),
  address: z.string().trim().optional().or(z.literal("")),
  city: z.string().trim().optional().or(z.literal("")),
  receiptPrintMode: z.enum(["TWO_PER_PAGE", "HALF_SHEET"]).optional(),
  monthlyTuition: z.union([z.literal(""), z.coerce.number().int().positive().max(10_000_000)]).optional(),
  prepayLastMonth: z.boolean().optional(),
  amountUnit: z.enum(["MRU", "MRO"]).optional(),
  familySheetMode: z.enum(["FAMILY", "PER_CHILD"]).optional(),
  studentOrder: z.enum(["MATRICULE", "NAME"]).optional(),
  paymentDueDay: z.coerce.number().int().min(1, "Entre 1 et 28").max(28, "Entre 1 et 28").optional(),
  paymentGraceDays: z.coerce.number().int().min(0, "Entre 0 et 30").max(30, "Entre 0 et 30").optional(),
  phone: z.string().trim().optional().or(z.literal("")),
  email: z.string().trim().optional().or(z.literal("")),
  logoUrl: imageDataUriSchema(LOGO_MAX_CHARS),
  logoIsLetterhead: z.boolean().optional(),
});
export type SchoolFormValues = z.infer<typeof schoolSchema>;

export async function updateSchool(values: SchoolFormValues) {
  const user = await requireRole(ROLES.DIRECTOR);
  const data = schoolSchema.parse(values);

  await prisma.school.update({
    where: { id: user.schoolId },
    data: {
      name: data.name,
      address: data.address || null,
      city: data.city || null,
      ...(data.receiptPrintMode ? { receiptPrintMode: data.receiptPrintMode } : {}),
      monthlyTuition: typeof data.monthlyTuition === "number" ? data.monthlyTuition : null,
      ...(data.prepayLastMonth !== undefined ? { prepayLastMonth: data.prepayLastMonth } : {}),
      ...(data.amountUnit ? { amountUnit: data.amountUnit } : {}),
      ...(data.familySheetMode ? { familySheetMode: data.familySheetMode } : {}),
      ...(data.studentOrder ? { studentOrder: data.studentOrder } : {}),
      ...(data.paymentDueDay !== undefined ? { paymentDueDay: data.paymentDueDay } : {}),
      ...(data.paymentGraceDays !== undefined ? { paymentGraceDays: data.paymentGraceDays } : {}),
      phone: data.phone || null,
      email: data.email || null,
      logoUrl: data.logoUrl || null,
      logoIsLetterhead: Boolean(data.logoUrl && data.logoIsLetterhead),
    },
  });

  // L'en-tête de chaque document imprimé est relu depuis ces informations.
  forgetSchool(user.schoolId);
  revalidatePath("/directeur", "layout");
}

const yearSchema = z.object({
  label: z.string().trim().min(1, "Le libellé est requis"),
  startDate: requiredDateSchema("La date de début est requise", "Début de l'année"),
  endDate: requiredDateSchema("La date de fin est requise", "Fin de l'année"),
});
export type YearFormValues = z.infer<typeof yearSchema>;

export async function createAcademicYear(values: YearFormValues) {
  const user = await requireRole(ROLES.DIRECTOR);
  const data = yearSchema.parse(values);

  const start = new Date(data.startDate);
  const end = new Date(data.endDate);
  if (end <= start) {
    throw new Error("La date de fin doit être après la date de début.");
  }

  await prisma.academicYear.create({
    data: {
      schoolId: user.schoolId,
      label: data.label,
      startDate: start,
      endDate: end,
      isCurrent: false,
    },
  });

  revalidatePath("/directeur/parametres");
}

/**
 * Ouvre l'année scolaire suivante en un geste : elle est créée, les classes de
 * l'année écoulée y sont reprises telles quelles (nom, niveau, capacité,
 * professeur principal et matières), et elle devient l'année active.
 *
 * Reprendre les classes est indispensable : une classe appartient à une année
 * précise, donc une nouvelle année démarre sans aucune classe — et la
 * Réinscription, qui déplace les élèves vers les classes de l'année en cours,
 * n'aurait aucune destination à proposer.
 */
export async function createNextAcademicYear() {
  const user = await requireRole(ROLES.DIRECTOR);

  const current = await prisma.academicYear.findFirst({
    where: { schoolId: user.schoolId, isCurrent: true },
  });
  if (!current) throw new Error("Aucune année scolaire active.");

  // « 2025-2026 » -> « 2026-2027 ». À défaut d'un libellé lisible, on repart
  // de l'année civile de fin.
  const startYear = Number(current.label.slice(0, 4));
  const nextStart = Number.isFinite(startYear)
    ? startYear + 1
    : current.endDate.getFullYear();
  const label = `${nextStart}-${nextStart + 1}`;

  const already = await prisma.academicYear.findFirst({
    where: { schoolId: user.schoolId, label },
  });
  if (already) throw new Error(`L'année ${label} existe déjà.`);

  const oldClasses = await prisma.classRoom.findMany({
    where: { schoolId: user.schoolId, academicYearId: current.id },
    select: {
      name: true,
      level: true,
      capacity: true,
      mainTeacherId: true,
      classSubjects: { select: { subjectId: true, teacherId: true, coefficientOverride: true } },
    },
    orderBy: { name: "asc" },
  });

  const created = await prisma.$transaction(
    async (tx) => {
      const year = await tx.academicYear.create({
        data: {
          schoolId: user.schoolId,
          label,
          // En UTC, comme currentAcademicYear (src/lib/school-setup.ts).
          startDate: new Date(Date.UTC(nextStart, 8, 1)),
          endDate: new Date(Date.UTC(nextStart + 1, 5, 30)),
          isCurrent: true,
        },
      });

      for (const c of oldClasses) {
        const classRoom = await tx.classRoom.create({
          data: {
            schoolId: user.schoolId,
            academicYearId: year.id,
            name: c.name,
            level: c.level,
            capacity: c.capacity,
            mainTeacherId: c.mainTeacherId,
          },
        });
        if (c.classSubjects.length > 0) {
          await tx.classSubject.createMany({
            data: c.classSubjects.map((cs) => ({ ...cs, classId: classRoom.id })),
          });
        }
      }

      // Une seule année active : on bascule les autres après coup, pour ne
      // jamais laisser l'école sans année courante en cas d'échec.
      await tx.academicYear.updateMany({
        where: { schoolId: user.schoolId, id: { not: year.id } },
        data: { isCurrent: false },
      });

      return { label: year.label, classCount: oldClasses.length };
    },
    { timeout: 20_000 },
  );

  revalidatePath("/directeur");
  revalidatePath("/directeur/parametres");
  revalidatePath("/directeur/classes");
  revalidatePath("/directeur/reinscription");
  return created;
}

/** Une seule année peut être active à la fois. */
export async function setCurrentYear(yearId: string) {
  const user = await requireRole(ROLES.DIRECTOR);

  const year = await prisma.academicYear.findFirst({
    where: { id: yearId, schoolId: user.schoolId },
  });
  if (!year) throw new Error("Année scolaire introuvable.");

  await prisma.$transaction([
    prisma.academicYear.updateMany({
      where: { schoolId: user.schoolId },
      data: { isCurrent: false },
    }),
    prisma.academicYear.update({
      where: { id: yearId },
      data: { isCurrent: true },
    }),
  ]);

  revalidatePath("/directeur/parametres");
  revalidatePath("/directeur");
}

/**
 * Enregistre la règle de calcul des moyennes de cette école. Une nouvelle
 * version est créée : les bulletins déjà remis aux parents continuent d'être
 * calculés avec la règle de leur époque (voir lib/report-card-data.ts).
 */
export async function saveGradingRule(config: GradingConfig) {
  const user = await requireRole(ROLES.DIRECTOR);
  await saveGradingConfig(user.schoolId, config, user.id);

  revalidatePath("/directeur/parametres");
  revalidatePath("/directeur/bulletins");
  revalidatePath("/directeur/notes");
  revalidatePath("/enseignant/saisie-notes");
}
