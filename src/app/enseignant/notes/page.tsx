import { requireRole } from "@/lib/session";
import { ROLES } from "@/lib/roles";
import { prisma } from "@/lib/prisma";
import { currentGradingConfig } from "@/lib/grading-config-data";
import { examKindsForClass } from "@/lib/report-card-compute";
import { getTeacherScope, teacherSubjectAccess } from "@/lib/teacher-scope";
import { FEATURES, schoolHasFeature } from "@/lib/plans";
import { ExamsView } from "@/app/directeur/examens/exams-view";
import type { ExamClassOption } from "@/app/directeur/examens/exam-form-dialog";
import { EXAM_ROW_INCLUDE, toExamRows } from "@/app/directeur/examens/exam-rows";
import { loadStudentOrder, studentOrderBy } from "@/lib/student-order";

export default async function TeacherGradesPage({
  searchParams,
}: {
  searchParams: Promise<{ exam?: string }>;
}) {
  const user = await requireRole(ROLES.TEACHER);
  const { exam: initialExamId } = await searchParams;
  const scope = await getTeacherScope(user.id, user.schoolId);
  const classIds = scope?.currentClassIds ?? [];
  // Ses matières seulement (toutes, dans une classe dont il est le professeur
  // principal) : les examens et les notes d'un collègue ne lui sont pas montrés.
  const access = await teacherSubjectAccess(scope?.teacher.id ?? "", classIds);

  const [exams, classes, students, school, rule] = await Promise.all([
    prisma.exam.findMany({
      where: { schoolId: user.schoolId, classId: { in: classIds }, ...access.examWhere },
      orderBy: [{ date: "desc" }, { startMinutes: "asc" }],
      include: EXAM_ROW_INCLUDE,
    }),
    prisma.classRoom.findMany({
      where: { id: { in: classIds } },
      orderBy: { name: "asc" },
      include: {
        classSubjects: {
          include: { subject: { select: { id: true, name: true, coefficient: true } } },
        },
      },
    }),
    prisma.student.findMany({
      where: { schoolId: user.schoolId, classId: { in: classIds }, status: "ACTIVE" },
      orderBy: studentOrderBy(await loadStudentOrder(prisma, user.schoolId)),
      select: {
        id: true,
        firstName: true,
        lastName: true,
        classId: true,
        parentLinks: {
          where: { isPrimary: true },
          include: { parent: { select: { firstName: true, lastName: true, phone: true } } },
          take: 1,
        },
      },
    }),
    prisma.school.findUnique({ where: { id: user.schoolId }, select: { name: true, plan: true, subscriptionStatus: true } }),
    currentGradingConfig(user.schoolId),
  ]);

  const bilingual = schoolHasFeature(school, FEATURES.BILINGUAL_MESSAGES);

  const classOptions: ExamClassOption[] = classes.map((c) => ({
    id: c.id,
    name: c.name,
    kinds: examKindsForClass(rule.config, c.level, c.name),
    subjects: c.classSubjects.filter((cs) => access.allows(c.id, cs.subject.id)).map((cs) => ({
      id: cs.subject.id,
      name: cs.subject.name,
      coefficient: cs.coefficientOverride ?? cs.subject.coefficient,
    })),
  }));

  return (
    <ExamsView
      exams={toExamRows(exams, students, new Date())}
      classes={classOptions}
      canManageExams={false}
      schoolName={school?.name ?? "Madrasati"}
      bilingual={bilingual}
      initialExamId={initialExamId ?? null}
    />
  );
}
