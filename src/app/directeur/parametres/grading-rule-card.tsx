"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Info, Loader2, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useLanguage } from "@/lib/i18n/language-provider";
import type { TranslationKey } from "@/lib/i18n/dictionaries";
import { cn } from "@/lib/utils";
import { EXAM_KINDS, type ExamKind } from "@/lib/exams";
import {
  computeSubjectAverage,
  defaultAnnualConfig,
  defaultGradingConfig,
  TERM_LABELS,
  describeFormula,
  divisorOf,
  MULTI_RULES,
  type Formula,
  type FormulaPart,
  type GradingConfig,
  type MultiRule,
} from "@/lib/grading-config";
import { saveGradingRule } from "./actions";
import { sheetCountOf } from "@/lib/mark-sheet";

/**
 * Réglage de la façon dont l'école calcule ses moyennes.
 *
 * Écrit pour un directeur, pas pour un informaticien : chaque ligne est un
 * type de note (« Devoirs », « Composition »), avec son poids et ce qu'on
 * fait quand il y en a plusieurs. Un exemple chiffré se recalcule à chaque
 * modification, pour qu'il voie tout de suite l'effet de son choix.
 *
 * Le réglage appartient à cette école seule : une autre école sur Madrasati
 * garde le sien.
 */

type Cycle = "secondary" | "fundamental";
/** Formule en cours d'édition : celle des bulletins trimestriels, ou l'annuelle. */
type Period = "TERM" | "ANNUAL";

/** Notes d'exemple, modifiables, pour montrer le calcul en direct. */
type SampleScores = Record<string, string>;

function sampleFor(formula: Formula): SampleScores {
  const sample: SampleScores = {};
  formula.parts.forEach((part, index) => {
    sample[part.id] = index === 0 ? "12, 14" : "13";
  });
  return sample;
}

function parseSample(value: string): number[] {
  return value
    .split(/[,;]/)
    .map((v) => Number(v.trim().replace(",", ".")))
    .filter((n) => Number.isFinite(n) && n >= 0 && n <= 20);
}

function formatNumber(value: number): string {
  return String(Math.round(value * 100) / 100).replace(".", ",");
}

/** Libellés des mentions, dans l'ordre du barème. */
const MENTION_LABEL_KEYS = {
  excellent: "bulletin.mention.EXCELLENT",
  veryGood: "bulletin.mention.VERY_GOOD",
  good: "bulletin.mention.GOOD",
  fairlyGood: "bulletin.mention.FAIRLY_GOOD",
  passable: "bulletin.mention.PASSABLE",
} as const;

export function GradingRuleCard({
  initialConfig,
  isDefault,
  updatedAt,
}: {
  initialConfig: GradingConfig;
  /** Vrai tant que l'école n'a rien modifié : elle suit le modèle livré. */
  isDefault: boolean;
  updatedAt: string | null;
}) {
  const { t } = useLanguage();
  const router = useRouter();
  const [config, setConfig] = useState<GradingConfig>(initialConfig);
  const [cycle, setCycle] = useState<Cycle>("secondary");
  const [period, setPeriod] = useState<Period>("TERM");
  const [sample, setSample] = useState<SampleScores>(() => sampleFor(initialConfig.secondary));
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  const formula = period === "TERM" ? config[cycle] : config.annual[cycle];
  const ruleLabels = Object.fromEntries(
    MULTI_RULES.map((rule) => [rule, t(`grading.rule.${rule}` as TranslationKey)]),
  ) as Record<MultiRule, string>;

  function update(next: Formula) {
    setConfig((current) =>
      period === "TERM"
        ? { ...current, [cycle]: next }
        : { ...current, annual: { ...current.annual, [cycle]: next } },
    );
    setDirty(true);
  }

  function updateAnnual(patch: Partial<GradingConfig["annual"]>) {
    setConfig((current) => ({ ...current, annual: { ...current.annual, ...patch } }));
    setDirty(true);
  }

  function updatePart(index: number, patch: Partial<FormulaPart>) {
    // Les en-têtes du bulletin officiel (« Moy Int × 3 », « Compt ») ne valent
    // que pour le modèle d'origine : dès que l'école change le nom, le poids
    // ou la règle d'un bloc, la colonne prend simplement le nom du bloc.
    const renames =
      patch.label !== undefined ||
      patch.weight !== undefined ||
      patch.multiple !== undefined ||
      "term" in patch;
    update({
      ...formula,
      parts: formula.parts.map((p, i) =>
        i === index
          ? { ...p, ...patch, ...(renames ? { columnLabel: undefined, columnLabelAr: undefined } : {}) }
          : p,
      ),
    });
  }

  function addPart() {
    const id = `bloc${formula.parts.length + 1}-${Date.now().toString(36).slice(-4)}`;
    update({
      ...formula,
      parts: [
        ...formula.parts,
        {
          id,
          label: t("grading.newPart"),
          kinds: [],
          weight: 1,
          multiple: "AVERAGE",
          required: false,
        },
      ],
    });
    setSample((s) => ({ ...s, [id]: "12" }));
  }

  function removePart(index: number) {
    if (formula.parts.length === 1) return;
    update({ ...formula, parts: formula.parts.filter((_, i) => i !== index) });
  }

  function switchCycle(next: Cycle) {
    setCycle(next);
    setSample(sampleFor(period === "TERM" ? config[next] : config.annual[next]));
  }

  function switchPeriod(next: Period) {
    setPeriod(next);
    setSample(sampleFor(next === "TERM" ? config[cycle] : config.annual[cycle]));
  }

  function resetToDefault() {
    const fresh = period === "TERM" ? defaultGradingConfig()[cycle] : defaultAnnualConfig()[cycle];
    update(fresh);
    setSample(sampleFor(fresh));
  }

  async function handleSave() {
    setSaving(true);
    try {
      await saveGradingRule(config);
      toast.success(t("grading.saved"));
      setDirty(false);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("common.error"));
    } finally {
      setSaving(false);
    }
  }

  // L'exemple : les notes saisies plus haut, passées dans la formule en cours.
  const sampleScores = formula.parts.map((p) => parseSample(sample[p.id] ?? ""));
  const example = computeSubjectAverage(
    formula,
    sampleScores.map((list) => list as (number | null)[]),
  );

  return (
    <Card id="calcul" className="scroll-mt-24">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-sm">{t("grading.title")}</CardTitle>
        <div className="flex items-center gap-2">
          {isDefault && (
            <span className="rounded-full bg-primary-50 px-2.5 py-1 text-xs font-medium text-primary-700">
              {t("grading.usingDefault")}
            </span>
          )}
          {updatedAt && !isDefault && (
            <span className="text-xs text-foreground/50">
              {t("grading.updatedAt").replace("{date}", updatedAt)}
            </span>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-5 p-4 pt-0">
        <p className="flex gap-2 rounded-xl bg-amber-50/70 px-4 py-3 text-sm leading-relaxed text-amber-900/85">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          {t("grading.intro")}
        </p>

        {/* Bulletin concerné : trimestriel, ou annuel récapitulatif. */}
        <div className="inline-flex rounded-xl border border-border bg-surface-muted/40 p-1">
          {(["TERM", "ANNUAL"] as Period[]).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => switchPeriod(value)}
              data-testid={`period-${value}`}
              className={cn(
                "rounded-lg px-4 py-1.5 text-sm font-semibold transition-colors",
                period === value
                  ? "bg-surface text-primary-800 shadow-sm"
                  : "text-foreground/60 hover:text-foreground",
              )}
            >
              {t(value === "TERM" ? "grading.periodTerm" : "grading.periodAnnual")}
            </button>
          ))}
        </div>

        {period === "ANNUAL" && (
          <div className="space-y-3 rounded-xl border border-border bg-surface-muted/30 p-3">
            <label className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <input
                type="checkbox"
                checked={config.annual.enabled}
                onChange={(e) => updateAnnual({ enabled: e.target.checked })}
                className="h-4 w-4 rounded border-border text-primary-700 focus:ring-primary-500"
                data-testid="annual-enabled"
              />
              {t("grading.annualTitle")}
            </label>
            <p className="text-sm text-foreground/60">{t("grading.annualHint")}</p>
            {config.annual.enabled && (
              <label className="flex items-start gap-2 rounded-lg bg-surface px-3 py-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  checked={config.annual.cumulative}
                  onChange={(e) => updateAnnual({ cumulative: e.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded border-border text-primary-700 focus:ring-primary-500"
                  data-testid="annual-cumulative"
                />
                <span>
                  <span className="font-semibold">{t("grading.cumulativeTitle")}</span>
                  <span className="block text-xs text-foreground/55">{t("grading.cumulativeHint")}</span>
                </span>
              </label>
            )}
            {config.annual.enabled && config.annual.cumulative && (
              <div className="space-y-1.5">
                <Label htmlFor="second-term">{t("grading.secondTermTitle")}</Label>
                <select
                  id="second-term"
                  value={config.annual.secondTerm}
                  onChange={(e) => updateAnnual({ secondTerm: e.target.value === "TERM" ? "TERM" : "CUMULATIVE" })}
                  className="h-10 w-full max-w-xl rounded-lg border border-border bg-surface px-3 text-sm"
                  data-testid="second-term"
                >
                  <option value="CUMULATIVE">{t("grading.secondTermCumulative")}</option>
                  <option value="TERM">{t("grading.secondTermTerm")}</option>
                </select>
              </div>
            )}
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="pass-threshold">{t("grading.passThreshold")}</Label>
                <Input
                  id="pass-threshold"
                  type="number"
                  min={0}
                  max={20}
                  step={0.5}
                  value={config.annual.passThreshold}
                  onChange={(e) => updateAnnual({ passThreshold: Number(e.target.value) || 0 })}
                  className="w-28"
                  data-testid="pass-threshold"
                />
              </div>
              <p className="max-w-xl pb-2 text-xs text-foreground/55">{t("grading.passThresholdHint")}</p>
            </div>
          </div>
        )}

        {/* Barème des mentions de l'école (bulletins de tous les cycles). */}
        <div className="space-y-2 rounded-xl border border-border bg-surface-muted/40 p-4" data-testid="mention-scale">
          <p className="text-sm font-semibold text-foreground">{t("grading.mentionsTitle")}</p>
          <p className="text-xs text-foreground/55">{t("grading.mentionsHint")}</p>
          <div className="flex flex-wrap gap-3">
            {(["excellent", "veryGood", "good", "fairlyGood", "passable"] as const).map((key) => (
              <div key={key} className="space-y-1">
                <Label htmlFor={`mention-${key}`} className="text-xs font-normal text-foreground/70">
                  {t(MENTION_LABEL_KEYS[key])} ≥
                </Label>
                <Input
                  id={`mention-${key}`}
                  type="number"
                  min={0}
                  max={20}
                  step={0.5}
                  value={config.mentions[key]}
                  onChange={(e) =>
                    setConfig((current) => ({ ...current, mentions: { ...current.mentions, [key]: Number(e.target.value) || 0 } }))
                  }
                  className="w-24"
                  data-testid={`mention-${key}`}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Cycle concerné : les deux ne comptent pas forcément pareil. */}
        <div className="flex flex-wrap gap-2">
          {(["secondary", "fundamental"] as Cycle[]).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => switchCycle(value)}
              data-testid={`cycle-${value}`}
              className={cn(
                "rounded-xl border px-4 py-2 text-sm font-semibold transition-colors",
                cycle === value
                  ? "border-primary-400 bg-primary-50 text-primary-800"
                  : "border-border bg-surface text-foreground/70 hover:bg-primary-50/40",
              )}
            >
              {t(`grading.cycle.${value}` as TranslationKey)}
            </button>
          ))}
        </div>

        {/* Les blocs de notes */}
        <div className="space-y-3">
          {formula.parts.map((part, index) => (
            <div
              key={part.id}
              className="rounded-xl border border-border bg-surface-muted/30 p-3"
              data-testid="formula-part"
            >
              <div
                className={cn(
                  "grid grid-cols-1 gap-3 sm:grid-cols-2",
                  period === "ANNUAL" ? "lg:grid-cols-5" : "lg:grid-cols-4",
                )}
              >
                <div className="space-y-1.5">
                  <Label htmlFor={`label-${part.id}`}>{t("grading.partName")}</Label>
                  <Input
                    id={`label-${part.id}`}
                    value={part.label}
                    onChange={(e) => updatePart(index, { label: e.target.value })}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor={`weight-${part.id}`}>{t("grading.weight")}</Label>
                  <Input
                    id={`weight-${part.id}`}
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    value={part.weight}
                    onChange={(e) => updatePart(index, { weight: Number(e.target.value) || 0 })}
                    data-testid={`weight-${index}`}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label>{t("grading.multiple")}</Label>
                  <Select
                    value={part.multiple}
                    onValueChange={(v) => updatePart(index, { multiple: v as MultiRule })}
                  >
                    <SelectTrigger aria-label={t("grading.multiple")} data-testid={`rule-${index}`}>
                      <SelectValue>{ruleLabels[part.multiple]}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {MULTI_RULES.map((rule) => (
                        <SelectItem key={rule} value={rule}>
                          {ruleLabels[rule]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {period === "ANNUAL" && !part.term && (
                  <div className="space-y-1.5" title={t("grading.perTermHint")}>
                    <Label>{t("grading.perTerm")}</Label>
                    <Select
                      value={part.perTerm ?? "NONE"}
                      onValueChange={(v) =>
                        updatePart(index, { perTerm: v === "NONE" ? undefined : (v as MultiRule) })
                      }
                    >
                      <SelectTrigger aria-label={t("grading.perTerm")} data-testid={`per-term-${index}`}>
                        <SelectValue>
                          {part.perTerm ? ruleLabels[part.perTerm] : t("grading.perTermNone")}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="NONE">{t("grading.perTermNone")}</SelectItem>
                        {MULTI_RULES.map((rule) => (
                          <SelectItem key={rule} value={rule}>
                            {ruleLabels[rule]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {period === "ANNUAL" && (
                  <div className="space-y-1.5">
                    <Label>{t("grading.termOfPart")}</Label>
                    <Select
                      value={part.term ?? "ALL"}
                      // Un bloc d'un seul trimestre n'a pas de règle « dans chaque trimestre ».
                      onValueChange={(v) =>
                        updatePart(index, v === "ALL" ? { term: undefined } : { term: v, perTerm: undefined })
                      }
                    >
                      <SelectTrigger aria-label={t("grading.termOfPart")} data-testid={`term-${index}`}>
                        <SelectValue>{part.term ?? t("grading.wholeYear")}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">{t("grading.wholeYear")}</SelectItem>
                        {TERM_LABELS.map((term) => (
                          <SelectItem key={term} value={term}>
                            {term}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label>{t("grading.kinds")}</Label>
                  <div className="flex flex-wrap gap-1.5 pt-1.5">
                    {EXAM_KINDS.map((kind) => {
                      const checked = part.kinds.includes(kind);
                      return (
                        <button
                          key={kind}
                          type="button"
                          onClick={() =>
                            updatePart(index, {
                              kinds: checked
                                ? part.kinds.filter((k) => k !== kind)
                                : ([...part.kinds, kind] as ExamKind[]),
                            })
                          }
                          className={cn(
                            "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                            checked
                              ? "border-primary-400 bg-primary-100/70 text-primary-800"
                              : "border-border bg-surface text-foreground/60 hover:bg-primary-50/40",
                          )}
                        >
                          {t(`exams.kind.${kind}` as TranslationKey)}
                        </button>
                      );
                    })}
                  </div>
                  {part.kinds.length === 0 && (
                    <p className="text-xs text-foreground/50" data-testid="grading-kinds-hint">
                      {part.examKind
                        ? t("grading.examKindHint").replace("{kind}", t(`exams.kind.${part.examKind}` as TranslationKey))
                        : t("grading.allKinds")}
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-sm text-foreground/70">
                  <input
                    type="checkbox"
                    checked={part.required}
                    onChange={(e) => updatePart(index, { required: e.target.checked })}
                    className="h-4 w-4 rounded border-border text-primary-700 focus:ring-primary-500"
                  />
                  {t("grading.required")}
                </label>
                {/* La feuille de notes papier ne concerne que les trimestres. */}
                {period === "TERM" && (
                  <label
                    className="flex items-center gap-2 text-sm text-foreground/70"
                    title={t("grading.sheetCountHint")}
                  >
                    {t("grading.sheetCount")}
                    <Input
                      type="number"
                      min={1}
                      max={10}
                      value={sheetCountOf(part)}
                      onChange={(e) =>
                        updatePart(index, { sheetCount: Math.max(1, Math.min(10, Number(e.target.value) || 1)) })
                      }
                      className="h-8 w-16"
                      data-testid={`sheet-count-${index}`}
                    />
                  </label>
                )}
                {formula.parts.length > 1 && (
                  <Button variant="secondary" size="sm" onClick={() => removePart(index)}>
                    <Trash2 className="h-4 w-4 text-red-600" />
                    {t("grading.removePart")}
                  </Button>
                )}
              </div>
            </div>
          ))}

          <Button variant="secondary" onClick={addPart} data-testid="add-part">
            <Plus className="h-4 w-4" />
            {t("grading.addPart")}
          </Button>
        </div>

        {/* Le diviseur */}
        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-surface-muted/30 p-3">
          <div className="space-y-1.5">
            <Label>{t("grading.divisor")}</Label>
            <Select
              value={formula.divisor.mode}
              onValueChange={(mode) =>
                update({
                  ...formula,
                  divisor:
                    mode === "AUTO"
                      ? { mode: "AUTO" }
                      : { mode: "FIXED", value: divisorOf(formula) || 1 },
                })
              }
            >
              <SelectTrigger className="w-64" aria-label={t("grading.divisor")}>
                <SelectValue>
                  {formula.divisor.mode === "AUTO"
                    ? t("grading.divisorAuto").replace("{n}", String(divisorOf(formula)))
                    : t("grading.divisorFixed")}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="AUTO">
                  {t("grading.divisorAuto").replace(
                    "{n}",
                    String(formula.parts.reduce((s, p) => s + p.weight, 0)),
                  )}
                </SelectItem>
                <SelectItem value="FIXED">{t("grading.divisorFixed")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {formula.divisor.mode === "FIXED" && (
            <div className="space-y-1.5">
              <Label htmlFor="divisor-value">{t("grading.divisorValue")}</Label>
              <Input
                id="divisor-value"
                type="number"
                min={1}
                max={100}
                value={formula.divisor.value}
                onChange={(e) =>
                  update({
                    ...formula,
                    divisor: { mode: "FIXED", value: Number(e.target.value) || 1 },
                  })
                }
                className="w-28"
              />
            </div>
          )}
        </div>

        {/* L'exemple chiffré, recalculé à chaque modification */}
        <div className="rounded-xl border border-primary-200 bg-primary-50/40 p-4">
          <p className="text-sm font-semibold text-primary-900">{t("grading.exampleTitle")}</p>
          <p className="mt-1 text-sm text-foreground/60">{t("grading.exampleHint")}</p>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {formula.parts.map((part, index) => (
              <div key={part.id} className="space-y-1.5">
                <Label htmlFor={`sample-${part.id}`}>{part.label}</Label>
                <Input
                  id={`sample-${part.id}`}
                  value={sample[part.id] ?? ""}
                  onChange={(e) => setSample((s) => ({ ...s, [part.id]: e.target.value }))}
                  placeholder="12, 14"
                  dir="ltr"
                  data-testid={`sample-${index}`}
                />
                <p className="text-xs text-foreground/50">
                  {ruleLabels[part.multiple]}
                  {part.weight !== 1 ? ` × ${part.weight}` : ""} ={" "}
                  {example.parts[index]?.weighted != null
                    ? formatNumber(example.parts[index].weighted as number)
                    : "—"}
                </p>
              </div>
            ))}
          </div>

          <p className="mt-3 text-sm text-foreground/70" data-testid="formula-text">
            {describeFormula(formula, ruleLabels)}
          </p>
          <p className="mt-1 text-lg font-bold text-primary-800" data-testid="example-result">
            {t("grading.exampleResult").replace(
              "{value}",
              example.average != null ? example.average.toFixed(2).replace(".", ",") : "—",
            )}
          </p>
          {example.average == null && (
            <p className="mt-1 text-sm text-amber-700">{t("grading.exampleMissing")}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="secondary" onClick={resetToDefault}>
            <RotateCcw className="h-4 w-4" />
            {t("grading.reset")}
          </Button>
          <Button onClick={handleSave} disabled={saving || !dirty} data-testid="save-rule">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            {t("common.save")}
          </Button>
        </div>

        <p className="text-xs leading-relaxed text-foreground/55">{t("grading.footnote")}</p>
      </CardContent>
    </Card>
  );
}
