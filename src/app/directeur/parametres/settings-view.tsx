"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Loader2, Plus, Check } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { ImagePicker } from "@/components/ui/image-picker";
import { formatDate } from "@/lib/format";
import {
  updateSchool,
  createAcademicYear,
  setCurrentYear,
  type SchoolFormValues,
} from "./actions";
import { useLanguage } from "@/lib/i18n/language-provider";
import { DocumentHeader } from "@/components/documents/document-header";
import { toSchoolIdentity, type OfficialHeaderText } from "@/lib/official-header";
import { describeDueRule, dueRuleOf } from "@/lib/due-rule";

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
  logoUrl: z.string().nullable().optional(),
  logoIsLetterhead: z.boolean().optional(),
});

const yearSchema = z.object({
  label: z.string().trim().min(1, "Le libellé est requis"),
  startDate: z.string().trim().min(1, "La date de début est requise"),
  endDate: z.string().trim().min(1, "La date de fin est requise"),
});
type YearValues = z.infer<typeof yearSchema>;

export interface YearRow {
  id: string;
  label: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
}

export function SettingsView({
  gradingRule,
  school,
  official,
  years,
  counts,
}: {
  /** Carte « Calcul des moyennes », montée par la page. */
  gradingRule?: React.ReactNode;
  school: SchoolFormValues;
  /** Bloc officiel des bulletins, pour l'aperçu (non modifiable ici). */
  official: OfficialHeaderText;
  years: YearRow[];
  counts: { students: number; teachers: number; classes: number };
}) {
  const router = useRouter();
  const { t } = useLanguage();
  const [yearDialogOpen, setYearDialogOpen] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  const schoolForm = useForm<SchoolFormValues>({
    resolver: zodResolver(schoolSchema),
    defaultValues: school,
  });
  const logoUrl = schoolForm.watch("logoUrl") ?? null;
  const receiptPrintMode = schoolForm.watch("receiptPrintMode");
  // La règle d'échéance en une phrase, recalculée à chaque saisie.
  const [dueDay, graceDays] = schoolForm.watch(["paymentDueDay", "paymentGraceDays"]);
  const dueRuleText = describeDueRule(dueRuleOf({ paymentDueDay: Number(dueDay), paymentGraceDays: Number(graceDays) }));
  // L'aperçu suit la saisie : le directeur voit son en-tête changer avant
  // même d'enregistrer.
  const [name, address, city, phone, logoIsLetterhead] = schoolForm.watch([
    "name",
    "address",
    "city",
    "phone",
    "logoIsLetterhead",
  ]);
  const preview = toSchoolIdentity({
    name: name ?? "",
    address: address ?? null,
    city: city ?? null,
    phone: phone ?? null,
    logoUrl,
    logoIsLetterhead,
  });

  const yearForm = useForm<YearValues>({
    resolver: zodResolver(yearSchema),
    defaultValues: { label: "", startDate: "", endDate: "" },
  });

  async function onSaveSchool(values: SchoolFormValues) {
    try {
      await updateSchool(values);
      toast.success(t("settings.saved"));
      router.refresh();
    } catch {
      toast.error(t("common.error"));
    }
  }

  async function onCreateYear(values: YearValues) {
    try {
      await createAcademicYear(values);
      toast.success(t("settings.yearAdded"));
      setYearDialogOpen(false);
      yearForm.reset({ label: "", startDate: "", endDate: "" });
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("common.error"));
    }
  }

  async function handleSetCurrent(yearId: string) {
    setSwitchingId(yearId);
    try {
      await setCurrentYear(yearId);
      toast.success(t("settings.activeYearUpdated"));
      router.refresh();
    } catch {
      toast.error(t("common.error"));
    } finally {
      setSwitchingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold text-foreground">{t("settings.title")}</h1>
        <p className="mt-1 text-sm text-foreground/60">{t("settings.subtitle")}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{t("settings.schoolInfo")}</CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          <form
            onSubmit={schoolForm.handleSubmit(onSaveSchool)}
            className="space-y-4"
            noValidate
          >
            <div className="space-y-1.5">
              <Label>{t("settings.logo")}</Label>
              <ImagePicker
                value={logoUrl}
                onChange={(v) =>
                  schoolForm.setValue("logoUrl", v, { shouldDirty: true })
                }
                // Un logo simple reste léger ; un en-tête complet, large,
                // garde assez de pixels pour que son texte reste lisible.
                maxSize={{ width: 1200, height: 400 }}
                wide
                label={t("settings.chooseLogo")}
              />
              <p className="text-xs text-foreground/40">{t("settings.logoHint")}</p>
              {logoUrl && (
                <label className="mt-2 flex items-start gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    {...schoolForm.register("logoIsLetterhead")}
                    className="mt-0.5 h-4 w-4 rounded border-border text-primary-700 focus:ring-primary-500"
                    data-testid="logo-is-letterhead"
                  />
                  <span>
                    {t("settings.logoIsLetterhead")}
                    <span className="block text-xs text-foreground/50">
                      {t("settings.logoIsLetterheadHint")}
                    </span>
                  </span>
                </label>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="name">{t("settings.schoolName")}</Label>
                <Input id="name" {...schoolForm.register("name")} />
                {schoolForm.formState.errors.name && (
                  <p className="text-xs text-danger">
                    {schoolForm.formState.errors.name.message}
                  </p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="phone">{t("settings.phone")}</Label>
                <Input
                  id="phone"
                  placeholder="+222 XX XX XX XX"
                  {...schoolForm.register("phone")}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="address">{t("settings.address")}</Label>
                <Input
                  id="address"
                  placeholder="Tevragh Zeina"
                  {...schoolForm.register("address")}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="city">{t("settings.city")}</Label>
                <Input id="city" placeholder="Nouakchott" {...schoolForm.register("city")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="monthlyTuition">Frais de scolarité par mois (MRU)</Label>
                <Input
                  id="monthlyTuition"
                  type="number"
                  min={1}
                  placeholder="Ex. 5000"
                  {...schoolForm.register("monthlyTuition")}
                  data-testid="monthly-tuition"
                />
                <p className="text-xs text-foreground/50">
                  Proposé pour chaque élève dans sa formule de paiement (mensuel, trimestriel…).
                </p>
                <label className="mt-2 flex items-start gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    {...schoolForm.register("prepayLastMonth")}
                    className="mt-0.5 h-4 w-4 rounded border-border text-primary-700 focus:ring-primary-500"
                    data-testid="prepay-last-month"
                  />
                  <span>
                    À l&apos;inscription, le parent paie aussi le dernier mois (juin)
                    <span className="block text-xs text-foreground/50">
                      Juin est coché d&apos;office dans le formulaire d&apos;inscription, et payé sur le même reçu.
                    </span>
                  </span>
                </label>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="amountUnit">Les montants de l&apos;école s&apos;écrivent en</Label>
                <select
                  id="amountUnit"
                  {...schoolForm.register("amountUnit")}
                  className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm"
                  data-testid="amount-unit"
                >
                  <option value="MRU">MRU (ouguiyas)</option>
                  <option value="MRO">MRO (anciens ouguiyas — 10 MRO = 1 MRU)</option>
                </select>
                <p className="text-xs text-foreground/50">
                  En MRO, les montants se saisissent comme sur la fiche papier ; l&apos;équivalent en MRU s&apos;affiche à
                  côté. Madrasati enregistre toujours en MRU.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="familySheetMode">Famille de plusieurs enfants</Label>
                <select
                  id="familySheetMode"
                  {...schoolForm.register("familySheetMode")}
                  className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm"
                  data-testid="family-sheet-mode"
                >
                  <option value="FAMILY">Une fiche de paiement pour la famille</option>
                  <option value="PER_CHILD">Une fiche de paiement par enfant</option>
                </select>
                <p className="text-xs text-foreground/50">
                  Une fiche pour la famille : un montant mensuel et une inscription, saisis une fois. Une fiche par
                  enfant : vous saisissez les montants de chaque enfant. Madrasati ne calcule jamais l&apos;un à partir
                  de l&apos;autre.
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="studentOrder">Ordre des élèves dans les listes</Label>
                <select
                  id="studentOrder"
                  {...schoolForm.register("studentOrder")}
                  className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm"
                  data-testid="student-order"
                >
                  <option value="MATRICULE">Par matricule (ordre d&apos;inscription)</option>
                  <option value="NAME">Par ordre alphabétique (nom, puis prénom)</option>
                </select>
                <p className="text-xs text-foreground/50">
                  Listes d&apos;élèves, présences, saisie des notes, bulletins et feuilles de notes. Par matricule, corriger
                  le nom d&apos;un élève ne change ni sa place ni son N°. Par ordre alphabétique, il peut changer de place.
                </p>
              </div>
              <div className="space-y-1.5 sm:col-span-2" data-testid="due-rule">
                <Label>Paiement des mois</Label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="paymentDueDay" className="text-xs font-normal text-foreground/70">
                      Jour limite de paiement (du 1 au 28)
                    </Label>
                    <Input id="paymentDueDay" type="number" min={1} max={28} {...schoolForm.register("paymentDueDay")} data-testid="payment-due-day" />
                    {schoolForm.formState.errors.paymentDueDay && (
                      <p className="text-xs text-danger">{schoolForm.formState.errors.paymentDueDay.message}</p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="paymentGraceDays" className="text-xs font-normal text-foreground/70">
                      Jours de tolérance après cette date
                    </Label>
                    <Input id="paymentGraceDays" type="number" min={0} max={30} {...schoolForm.register("paymentGraceDays")} data-testid="payment-grace-days" />
                    {schoolForm.formState.errors.paymentGraceDays && (
                      <p className="text-xs text-danger">{schoolForm.formState.errors.paymentGraceDays.message}</p>
                    )}
                  </div>
                </div>
                <p className="rounded-lg bg-primary-50 px-3 py-2 text-xs text-primary-900" data-testid="due-rule-text">
                  {dueRuleText} Avant, il est « à venir » ; un mois payé d&apos;avance n&apos;est jamais impayé.
                </p>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Impression des reçus</Label>
                <div className="grid gap-2 sm:grid-cols-2">
                  {(
                    [
                      ["TWO_PER_PAGE", "Pleine page", "2 reçus par feuille A4, à couper au milieu"],
                      ["HALF_SHEET", "À l'unité", "1 reçu par demi-feuille (A5) déjà coupée"],
                    ] as const
                  ).map(([value, label, hint]) => (
                    <label
                      key={value}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 ${
                        receiptPrintMode === value ? "border-primary-600 bg-primary-50" : "border-border"
                      }`}
                    >
                      <input
                        type="radio"
                        value={value}
                        {...schoolForm.register("receiptPrintMode")}
                        className="mt-1 h-4 w-4 text-primary-700"
                        data-testid={`print-mode-${value}`}
                      />
                      <span>
                        <span className="block text-sm font-semibold text-foreground">{label}</span>
                        <span className="block text-xs text-foreground/55">{hint}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input id="email" type="email" {...schoolForm.register("email")} />
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={schoolForm.formState.isSubmitting}>
                {schoolForm.formState.isSubmitting && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                Enregistrer
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{t("settings.headerPreview")}</CardTitle>
          <p className="text-xs text-foreground/50">{t("settings.headerPreviewHint")}</p>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          <div className="overflow-x-auto rounded-lg border border-border bg-white p-5" data-paper>
            <div className="min-w-[560px]" data-testid="header-preview">
              <DocumentHeader school={preview} official={official} />
            </div>
          </div>
        </CardContent>
      </Card>

      {gradingRule}

      {/* Cible de « Année scolaire » dans le menu (#annees). */}
      <Card id="annees" className="scroll-mt-24">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-sm">{t("settings.years")}</CardTitle>
          <Button size="sm" variant="secondary" onClick={() => setYearDialogOpen(true)}>
            <Plus className="h-4 w-4" />{t("settings.newYear")}</Button>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-muted/60 text-left text-xs font-medium uppercase tracking-wide text-foreground/50">
                  <th className="px-5 py-3">{t("settings.year")}</th>
                  <th className="px-5 py-3">{t("settings.start")}</th>
                  <th className="px-5 py-3">Fin</th>
                  <th className="px-5 py-3 text-right">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {years.map((y) => (
                  <tr key={y.id} className="hover:bg-surface-muted/40">
                    <td className="px-5 py-3 font-medium text-foreground">{y.label}</td>
                    <td className="px-5 py-3 text-foreground/70">
                      {formatDate(y.startDate)}
                    </td>
                    <td className="px-5 py-3 text-foreground/70">
                      {formatDate(y.endDate)}
                    </td>
                    <td className="px-5 py-3 text-right">
                      {y.isCurrent ? (
                        <Badge variant="success">
                          <Check className="mr-1 inline h-3 w-3" />{t("settings.activeYear")}</Badge>
                      ) : (
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={switchingId === y.id}
                          onClick={() => handleSetCurrent(y.id)}
                        >
                          {switchingId === y.id && (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          )}
                          Rendre active
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">{t("settings.schoolInNumbers")}</CardTitle>
        </CardHeader>
        <CardContent className="p-4 pt-0">
          <div className="grid grid-cols-3 gap-2 text-center sm:gap-4">
            <div>
              <p className="text-2xl font-semibold text-foreground">{counts.students}</p>
              <p className="text-xs text-foreground/50">{t("settings.students")}</p>
            </div>
            <div>
              <p className="text-2xl font-semibold text-foreground">{counts.teachers}</p>
              <p className="text-xs text-foreground/50">Enseignants</p>
            </div>
            <div>
              <p className="text-2xl font-semibold text-foreground">{counts.classes}</p>
              <p className="text-xs text-foreground/50">Classes</p>
            </div>
          </div>
          <p className="mt-4 text-center text-xs text-foreground/40">
            Monnaie : Ouguiya mauritanien (MRU)
          </p>
        </CardContent>
      </Card>

      <Dialog open={yearDialogOpen} onOpenChange={setYearDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("settings.newYearTitle")}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={yearForm.handleSubmit(onCreateYear)}
            className="space-y-4"
            noValidate
          >
            <div className="space-y-1.5">
              <Label htmlFor="label">{t("settings.yearLabel")}</Label>
              <Input id="label" placeholder="2026-2027" {...yearForm.register("label")} />
              {yearForm.formState.errors.label && (
                <p className="text-xs text-danger">
                  {yearForm.formState.errors.label.message}
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="startDate">{t("settings.start")}</Label>
                <Input id="startDate" type="date" {...yearForm.register("startDate")} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="endDate">Fin</Label>
                <Input id="endDate" type="date" {...yearForm.register("endDate")} />
              </div>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setYearDialogOpen(false)}
              >
                Annuler
              </Button>
              <Button type="submit" disabled={yearForm.formState.isSubmitting}>
                {yearForm.formState.isSubmitting && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                Ajouter
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
