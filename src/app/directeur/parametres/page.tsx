import { notFound } from "next/navigation";
import { requireRole } from "@/lib/session";
import { ROLES } from "@/lib/roles";
import { prisma } from "@/lib/prisma";
import { SettingsView, type YearRow } from "./settings-view";
import { GradingRuleCard } from "./grading-rule-card";
import { currentGradingConfig } from "@/lib/grading-config-data";
import { formatDate } from "@/lib/format";
import { CURRENT_YEAR } from "@/lib/school-year";
import { loadOfficialHeader } from "@/lib/official-header-data";
import { checkInRuleOf, isLateDeduction } from "@/lib/timesheet";
import { TimesheetSettingsCard } from "./timesheet-settings-card";
import { describeTimesheetAccess, timesheetAccess } from "@/lib/timesheet-access";

export default async function SettingsPage() {
  const user = await requireRole(ROLES.DIRECTOR);

  const [school, years, students, teachers, classes, rule, official] = await Promise.all([
    // Le logo s'affiche et se modifie ici : la seule page qui le lit directement.
    prisma.school.findUnique({ where: { id: user.schoolId }, omit: { logoUrl: false } }),
    prisma.academicYear.findMany({
      where: { schoolId: user.schoolId },
      orderBy: { startDate: "desc" },
    }),
    prisma.student.count({ where: { schoolId: user.schoolId, status: "ACTIVE" } }),
    prisma.teacher.count({ where: { schoolId: user.schoolId, status: "ACTIVE" } }),
    prisma.classRoom.count({ where: { schoolId: user.schoolId, ...CURRENT_YEAR } }),
    currentGradingConfig(user.schoolId),
    loadOfficialHeader(),
  ]);

  if (!school) notFound();
  const timesheet = timesheetAccess(school);

  const yearRows: YearRow[] = years.map((y) => ({
    id: y.id,
    label: y.label,
    startDate: y.startDate.toISOString(),
    endDate: y.endDate.toISOString(),
    isCurrent: y.isCurrent,
  }));

  return (
    <div className="space-y-5">
      <SettingsView
        gradingRule={
          <GradingRuleCard
            initialConfig={rule.config}
            isDefault={rule.isDefault}
            updatedAt={rule.updatedAt ? formatDate(rule.updatedAt) : null}
          />
        }
        school={{
          name: school.name,
          address: school.address ?? "",
          city: school.city ?? "",
          receiptPrintMode: school.receiptPrintMode === "HALF_SHEET" ? "HALF_SHEET" : "TWO_PER_PAGE",
          monthlyTuition: school.monthlyTuition ?? "",
          prepayLastMonth: school.prepayLastMonth,
          amountUnit: school.amountUnit === "MRO" ? "MRO" : "MRU",
          familySheetMode: school.familySheetMode === "PER_CHILD" ? "PER_CHILD" : "FAMILY",
          studentOrder: school.studentOrder === "NAME" ? "NAME" : "MATRICULE",
          paymentDueDay: school.paymentDueDay,
          paymentGraceDays: school.paymentGraceDays,
          phone: school.phone ?? "",
          email: school.email ?? "",
          logoUrl: school.logoUrl,
          logoIsLetterhead: school.logoIsLetterhead,
        }}
        official={{ linesFr: official.linesFr, linesAr: official.linesAr }}
        years={yearRows}
        counts={{ students, teachers, classes }}
      />
      <TimesheetSettingsCard
        state={timesheet.state}
        status={describeTimesheetAccess(timesheet)}
        schoolName={school.name}
        initial={{
          latitude: school.latitude,
          longitude: school.longitude,
          radius: school.checkInRadius,
          lateDeduction: isLateDeduction(school.lateDeduction) ? school.lateDeduction : "PRORATA",
          rule: checkInRuleOf(school),
        }}
        readOnly={user.readOnly}
      />
    </div>
  );
}
