import { z } from "zod";
import { EXAM_KINDS, type ExamKind } from "@/lib/exams";
import { roundHundredth } from "@/lib/grading";

/**
 * Règle de calcul des moyennes d'une école.
 *
 * Aucune formule n'est écrite en dur : chaque école décrit la sienne — ses
 * types de notes, leur poids, ce qu'on fait quand il y en a plusieurs du même
 * type, et par combien on divise. Le modèle livré par défaut est celui du
 * bulletin officiel relevé à l'École Ngalam (meilleur devoir × 3 +
 * composition, ÷ 4), mais une école qui compte autrement le remplace sans
 * toucher à celle d'à côté : la configuration est enregistrée par école
 * (table grading_configs) et le moteur la relit avant chaque calcul.
 *
 * Deux règles distinctes cohabitent, parce que les deux cycles ne comptent
 * pas pareil : celle du collège et du lycée, celle du Fondamental.
 *
 * Sans dépendance à la base ni à React : testé à part
 * (tests/grading-config.test.ts).
 */

/** Ce qu'on fait quand un bloc reçoit plusieurs notes dans le trimestre. */
export const MULTI_RULES = ["BEST", "AVERAGE", "SUM", "LAST"] as const;
export type MultiRule = (typeof MULTI_RULES)[number];

export interface FormulaPart {
  /** Identifiant stable, pour retrouver le bloc d'une version à l'autre. */
  id: string;
  /** Nom du bloc pour le directeur : « Devoirs », « Composition »… */
  label: string;
  /** Types d'examens qui alimentent ce bloc ; vide = tous les types. */
  kinds: ExamKind[];
  /** Poids du bloc dans la moyenne de la matière (le « × 3 » des devoirs). */
  weight: number;
  /** Plusieurs notes dans ce bloc : la meilleure, la moyenne, la somme, la dernière. */
  multiple: MultiRule;
  /** Sans note dans ce bloc, la matière n'a pas de moyenne. */
  required: boolean;
  /** En-tête de la colonne sur le bulletin, si différent du nom du bloc. */
  columnLabel?: string;
  columnLabelAr?: string;
  /** Nom donné aux examens créés depuis la grille : « Devoir 3 ». */
  examTitle?: string;
  /**
   * Type des examens créés pour ce bloc, depuis la grille comme depuis
   * Examens : « COMPOSITION » au Fondamental, qui ne fait pas de devoirs.
   * Absent : le premier type coché du bloc, sinon Devoir (voir newExamKindOf).
   */
  examKind?: ExamKind;
  /**
   * Cases de ce bloc sur la feuille de notes papier (lib/mark-sheet.ts) :
   * 2 pour une école à deux devoirs. Absent : 1 pour un bloc qui ne garde
   * que la dernière note (la composition), 3 pour les autres.
   */
  sheetCount?: number;
  /**
   * Bulletin annuel seulement : le trimestre dont les notes nourrissent ce
   * bloc (« Composition du Trimestre 2 »). Absent : toute l'année.
   */
  term?: string;
  /**
   * Bulletin annuel, bloc de toute l'année : la règle appliquée d'abord dans
   * chaque trimestre, avant que `multiple` réunisse les trimestres. Chez
   * Ngalam, le meilleur devoir de chaque trimestre (« BEST »), puis la
   * moyenne des trois (« AVERAGE ») : (14 + 16 + 15) ÷ 3 = 15, × 3 = 45.
   * Absent : toutes les notes de l'année ensemble.
   */
  perTerm?: MultiRule;
}

export interface Formula {
  parts: FormulaPart[];
  /**
   * Diviseur de la moyenne : « AUTO » additionne les poids des blocs utilisés
   * (3 + 1 = 4 chez Ngalam), « FIXED » impose un nombre choisi par l'école.
   */
  divisor: { mode: "AUTO" } | { mode: "FIXED"; value: number };
}

/**
 * Bulletin annuel récapitulatif : ses propres formules (une par cycle), qui
 * puisent dans les notes des trois trimestres, et le seuil de passage qui
 * sert à suggérer — jamais imposer — la décision de fin d'année.
 */
export interface AnnualConfig {
  enabled: boolean;
  /**
   * Bulletins cumulatifs, comme ceux de l'École Ngalam : le bulletin du
   * 2e trimestre reprend la composition du 1er (× 1) à côté de la sienne
   * (× 2), et le bulletin du 3e trimestre est le bulletin annuel — il n'y a
   * pas de quatrième bulletin. Sans cette option, chaque trimestre ne compte
   * que ses propres notes et le bulletin annuel est un document à part.
   */
  cumulative: boolean;
  /**
   * Bulletin du 2e trimestre d'une école aux bulletins cumulatifs :
   * « CUMULATIVE » (meilleur devoir × 3 + composition T1 × 1 + composition
   * T2 × 2), ou « TERM » (la règle du trimestre seul, ÷ 4). Sans effet si les
   * bulletins ne sont pas cumulatifs (chaque trimestre compte alors seul).
   */
  secondTerm: SecondTermMode;
  secondary: Formula;
  fundamental: Formula;
  /** Moyenne annuelle à partir de laquelle le passage est suggéré. */
  passThreshold: number;
}

export const SECOND_TERM_MODES = ["CUMULATIVE", "TERM"] as const;
export type SecondTermMode = (typeof SECOND_TERM_MODES)[number];

/**
 * Barème des mentions de l'école : la moyenne générale minimale de chaque
 * mention ; en dessous de « passable », la mention est « insuffisant ».
 */
export interface MentionScale {
  excellent: number;
  veryGood: number;
  good: number;
  fairlyGood: number;
  passable: number;
}

/** Le barème d'origine de Madrasati, gardé par défaut. */
export const DEFAULT_MENTIONS: MentionScale = { excellent: 16, veryGood: 14, good: 12, fairlyGood: 10, passable: 8 };

export interface GradingConfig {
  version: 1;
  /** Collège et lycée (classes AS). */
  secondary: Formula;
  /** Fondamental (classes AF) et classes au niveau non reconnu. */
  fundamental: Formula;
  /** Bulletin annuel récapitulatif. */
  annual: AnnualConfig;
  /** Barème des mentions des bulletins. */
  mentions: MentionScale;
}

export const TERM_LABELS = ["Trimestre 1", "Trimestre 2", "Trimestre 3"] as const;

/** Blocs de notes qui ne sont pas la composition : devoirs, contrôles, interrogations. */
const DEVOIR_KINDS: ExamKind[] = ["DEVOIR", "CONTROLE", "INTERROGATION"];

/**
 * Modèle livré par défaut : le système confirmé par le directeur de l'École
 * Ngalam. Une école qui compte ainsi n'a rien à configurer ; les autres
 * modifient ce modèle, sans conséquence pour personne d'autre.
 */
export function defaultGradingConfig(): GradingConfig {
  return {
    version: 1,
    secondary: {
      parts: [
        {
          id: "devoir",
          label: "Devoirs",
          kinds: DEVOIR_KINDS,
          weight: 3,
          multiple: "BEST",
          required: true,
          columnLabel: "Moy Int × 3",
          columnLabelAr: "معدل فردي×3",
          examTitle: "Devoir",
        },
        {
          id: "composition",
          label: "Composition",
          kinds: ["COMPOSITION"],
          weight: 1,
          multiple: "LAST",
          required: true,
          columnLabel: "Compt",
          columnLabelAr: "التأليف",
          examTitle: "Composition",
        },
      ],
      divisor: { mode: "AUTO" },
    },
    fundamental: {
      parts: [fundamentalCompositionPart()],
      divisor: { mode: "AUTO" },
    },
    annual: defaultAnnualConfig(),
    mentions: { ...DEFAULT_MENTIONS },
  };
}

/**
 * Le Fondamental et le Préscolaire ne font pas de devoirs : une composition
 * par matière et par trimestre, et c'est elle la moyenne. Les notes créées
 * — depuis la grille comme depuis Examens — sont donc des compositions.
 *
 * Le bloc prend pourtant tous les types (kinds vide) et en fait la moyenne,
 * comme l'ancien bloc « Toutes les notes » qu'il remplace : une note déjà
 * saisie comme devoir compte toujours, et aucun bulletin déjà calculé ne
 * change. Une école dont le Fondamental fait des devoirs change cette règle
 * dans Paramètres.
 */
export function fundamentalCompositionPart(): FormulaPart {
  return {
    id: "composition",
    label: "Composition",
    kinds: [],
    weight: 1,
    multiple: "AVERAGE",
    required: true,
    columnLabel: "Composition",
    columnLabelAr: "التأليف",
    examTitle: "Composition",
    examKind: "COMPOSITION",
    sheetCount: 1,
  };
}

/**
 * Type d'un examen créé pour ce bloc : celui que le bloc demande (examKind)
 * s'il l'accepte, sinon son premier type coché, sinon Devoir.
 */
export function newExamKindOf(part: Pick<FormulaPart, "kinds" | "examKind">): ExamKind {
  if (part.examKind && (part.kinds.length === 0 || part.kinds.includes(part.examKind))) return part.examKind;
  return part.kinds[0] ?? "DEVOIR";
}

/**
 * Types d'examens qu'une règle attend, ceux que l'on propose à la création
 * d'un examen : au Fondamental par défaut, la composition seule. Un bloc qui
 * prend tous les types sans en demander un en particulier les ouvre tous.
 */
export function examKindsFor(formula: Formula): ExamKind[] {
  const kinds = new Set<ExamKind>();
  for (const part of formula.parts) {
    if (part.kinds.length > 0) part.kinds.forEach((k) => kinds.add(k));
    else if (part.examKind) kinds.add(part.examKind);
    else return [...EXAM_KINDS];
  }
  return EXAM_KINDS.filter((k) => kinds.has(k));
}

/** En-têtes arabes des compositions du bulletin annuel officiel. */
const COMPO_AR = ["الامتحان الأول", "الامتحان الثاني", "الامتحان الثالث"];

/** Bloc « devoirs » du bulletin annuel, tel que confirmé par le directeur de l'École Ngalam. */
function annualDevoirPart(): FormulaPart {
  return {
    id: "devoir",
    label: "Moyenne des devoirs des trois trimestres",
    kinds: DEVOIR_KINDS,
    weight: 3,
    multiple: "AVERAGE",
    perTerm: "BEST",
    required: true,
    columnLabel: "Moy Int × 3",
    columnLabelAr: "معدل الاختبارات",
  };
}

/**
 * Bulletin annuel du modèle officiel, formule confirmée par le directeur de
 * l'École Ngalam : (moyenne des meilleurs devoirs de chaque trimestre × 3
 * + composition T1 × 1 + composition T2 × 2 + composition T3 × 3) ÷ 9.
 * Le poids des compositions grandit au fil de l'année : c'est le niveau de
 * fin d'année qui compte le plus.
 */
export function defaultAnnualConfig(): AnnualConfig {
  const compo = (term: (typeof TERM_LABELS)[number], index: number): FormulaPart => ({
    id: `composition-t${index + 1}`,
    label: `Composition ${term}`,
    kinds: ["COMPOSITION"] as ExamKind[],
    weight: index + 1,
    multiple: "LAST" as const,
    required: true,
    term,
    columnLabel: `${index + 1}° Compo × ${index + 1}`,
    columnLabelAr: COMPO_AR[index],
  });

  return {
    enabled: true,
    cumulative: true,
    secondTerm: "CUMULATIVE",
    secondary: {
      parts: [annualDevoirPart(), ...TERM_LABELS.map(compo)],
      divisor: { mode: "AUTO" },
    },
    // Tant qu'aucun bulletin annuel du Fondamental n'a été fourni : la
    // moyenne simple de toutes les notes de l'année, comme au trimestre.
    fundamental: {
      parts: [
        {
          id: "toutes",
          label: "Toutes les notes de l'année",
          kinds: [],
          weight: 1,
          multiple: "AVERAGE",
          required: true,
        },
      ],
      divisor: { mode: "AUTO" },
    },
    passThreshold: 10,
  };
}

const divisorSchema = z.union([
  z.object({ mode: z.literal("AUTO") }),
  z.object({ mode: z.literal("FIXED"), value: z.number().positive().max(100) }),
]);

const partSchema = z.object({
  id: z.string().trim().min(1).max(40),
  label: z.string().trim().min(1).max(60),
  kinds: z.array(z.enum(EXAM_KINDS)).max(EXAM_KINDS.length),
  weight: z.number().min(0).max(100),
  multiple: z.enum(MULTI_RULES),
  required: z.boolean(),
  columnLabel: z.string().trim().max(60).optional(),
  columnLabelAr: z.string().trim().max(60).optional(),
  examTitle: z.string().trim().max(60).optional(),
  examKind: z.enum(EXAM_KINDS).optional(),
  sheetCount: z.number().int().min(1).max(10).optional(),
  term: z.string().trim().max(40).optional(),
  perTerm: z.enum(MULTI_RULES).optional(),
});

const formulaSchema = z.object({
  parts: z.array(partSchema).min(1, "Gardez au moins un type de note").max(8),
  divisor: divisorSchema,
});

export const gradingConfigSchema = z.object({
  version: z.literal(1),
  secondary: formulaSchema,
  fundamental: formulaSchema,
  annual: z.object({
    enabled: z.boolean(),
    // Absent des règles enregistrées avant cette option : le modèle par défaut.
    cumulative: z.boolean().default(true),
    // Absent des règles enregistrées avant cette option : comme avant (cumulatif).
    secondTerm: z.enum(SECOND_TERM_MODES).default("CUMULATIVE"),
    secondary: formulaSchema,
    fundamental: formulaSchema,
    passThreshold: z.number().min(0).max(20),
  }),
  // Absent des règles enregistrées avant ce réglage : le barème d'origine.
  mentions: z
    .object({
      excellent: z.number().min(0).max(20),
      veryGood: z.number().min(0).max(20),
      good: z.number().min(0).max(20),
      fairlyGood: z.number().min(0).max(20),
      passable: z.number().min(0).max(20),
    })
    .refine(
      (m) => m.excellent > m.veryGood && m.veryGood > m.good && m.good > m.fairlyGood && m.fairlyGood > m.passable,
      "Chaque mention doit demander une moyenne plus haute que la suivante.",
    )
    .default(DEFAULT_MENTIONS),
});

/**
 * Relit une configuration enregistrée. Une configuration illisible — écrite
 * par une version plus ancienne, ou abîmée — ne bloque pas les bulletins :
 * on repart du modèle par défaut plutôt que de ne rien afficher.
 *
 * `cumulativeWhenMissing` : valeur de l'option « bulletins cumulatifs » pour
 * une règle enregistrée avant elle — le modèle par défaut (oui) pour la règle
 * en vigueur, non pour celle d'un bulletin déjà remis, qui ne doit pas changer.
 */
export function parseGradingConfig(
  value: unknown,
  options: { cumulativeWhenMissing?: boolean } = {},
): GradingConfig {
  const upgraded = upgradeFundamental(upgradeAnnual(value)) as { annual?: Record<string, unknown> } | null;
  if (
    options.cumulativeWhenMissing === false &&
    upgraded?.annual &&
    typeof upgraded.annual === "object" &&
    !("cumulative" in upgraded.annual)
  ) {
    upgraded.annual = { ...upgraded.annual, cumulative: false };
  }
  const parsed = gradingConfigSchema.safeParse(upgraded);
  return parsed.success ? (parsed.data as GradingConfig) : defaultGradingConfig();
}

/**
 * Les premières règles enregistrées (septembre 2026) décrivaient l'année
 * par le seul poids de chaque trimestre. Ce format ne dit rien des notes à
 * prendre : on le remplace par le modèle annuel par défaut, en gardant le
 * choix de l'école d'avoir ou non un bulletin annuel. Le reste de sa règle
 * — trimestres, Fondamental — est conservé tel quel.
 */
function upgradeAnnual(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  const config = value as { annual?: { terms?: unknown; enabled?: unknown } };
  if (config.annual && !("terms" in config.annual)) return renameAnnualColumns(config);
  if (!config.annual) return value;
  return {
    ...config,
    annual: {
      ...defaultAnnualConfig(),
      enabled: config.annual.enabled === true,
    },
  };
}

/**
 * Règles annuelles enregistrées avec un modèle par défaut plus ancien, que
 * l'école n'a pas modifié : elles prennent le modèle confirmé par le
 * directeur de l'École Ngalam. Le bloc « meilleur devoir de l'année » devient
 * « moyenne des meilleurs devoirs de chaque trimestre », et les en-têtes
 * ceux de la maquette (« 2° Compo × 2 », « الامتحان الثاني »). Un bloc ou un
 * en-tête que l'école a choisi elle-même n'est jamais touché.
 */
function renameAnnualColumns<T>(original: T): T {
  // Sur une copie : relire une règle ne doit pas modifier l'objet reçu.
  const config = structuredClone(original);
  const annual = (config as { annual?: { secondary?: { parts?: Record<string, unknown>[] } } }).annual;
  const parts = annual?.secondary?.parts ?? [];
  parts.forEach((part, index) => {
    const label = part.columnLabel;
    const oldDevoir =
      part.term === undefined &&
      part.perTerm === undefined &&
      part.multiple === "BEST" &&
      part.weight === 3 &&
      (part.label === "Meilleur devoir de l'année" || part.label === "Devoirs") &&
      (label === undefined || label === "Meilleur Devoir ×3" || label === "Moy Int × 3");
    if (oldDevoir) {
      parts[index] = { ...annualDevoirPart(), id: part.id, kinds: part.kinds, required: part.required };
      return;
    }
    if (typeof label !== "string") return;
    // « Compo T2 × 2 », « Compo T2 ×2 », et « Compo T1 » sans multiplicateur.
    const compo = /^Compo T(\d)(?: ?× ?(\d))?$/.exec(label);
    if (compo && compo[1] === (compo[2] ?? "1") && Number(compo[1]) === part.weight) {
      const n = Number(compo[1]);
      part.columnLabel = `${n}° Compo × ${n}`;
      part.columnLabelAr = COMPO_AR[n - 1] ?? part.columnLabelAr;
    }
  });
  return config;
}

/**
 * Règle du Fondamental enregistrée avec l'ancien modèle par défaut (un seul
 * bloc « Toutes les notes »), que l'école n'a pas modifié : elle devient le
 * bloc « Composition ». Le calcul est le même (tous les types, moyenne) ;
 * seules les notes créées ensuite deviennent des compositions. Un bloc que
 * l'école a changé elle-même n'est jamais touché.
 */
function upgradeFundamental(value: unknown): unknown {
  if (!value || typeof value !== "object") return value;
  const parts = (value as { fundamental?: { parts?: unknown } }).fundamental?.parts;
  if (!Array.isArray(parts) || parts.length !== 1) return value;
  const part = parts[0] as Record<string, unknown>;
  const untouched =
    part.id === "toutes" &&
    part.label === "Toutes les notes" &&
    Array.isArray(part.kinds) &&
    part.kinds.length === 0 &&
    part.weight === 1 &&
    part.multiple === "AVERAGE" &&
    part.required === true &&
    (part.examTitle === undefined || part.examTitle === "Note") &&
    part.columnLabel === undefined &&
    part.columnLabelAr === undefined &&
    part.sheetCount === undefined &&
    part.examKind === undefined &&
    part.term === undefined &&
    part.perTerm === undefined;
  if (!untouched) return value;
  const config = structuredClone(value) as { fundamental: { parts: unknown[] } };
  config.fundamental.parts = [fundamentalCompositionPart()];
  return config;
}

/**
 * Bulletin cumulatif d'un trimestre (voir AnnualConfig.cumulative) : la
 * règle du trimestre, dont la composition est reprise pour chaque trimestre
 * écoulé avec un poids croissant — au 2e trimestre, chez Ngalam :
 * (devoirs × 3 + composition T1 × 1 + composition T2 × 2) ÷ 6. Les autres
 * blocs (devoirs) restent ceux du trimestre en cours.
 */
export function cumulativeTermFormula(base: Formula, termIndex: number): Formula {
  const term = TERM_LABELS[termIndex];
  const isComposition = (p: FormulaPart) =>
    p.kinds.length > 0 && p.kinds.every((k) => k === "COMPOSITION");
  const parts = base.parts.flatMap((p): FormulaPart[] => {
    if (!isComposition(p)) return [{ ...p, term }];
    return TERM_LABELS.slice(0, termIndex + 1).map((t, i) => {
      const weight = p.weight * (i + 1);
      return {
        ...p,
        id: `${p.id}-t${i + 1}`,
        label: `${p.label} ${t}`,
        term: t,
        weight,
        columnLabel: `${i + 1}° Compo ×${weight}`,
        columnLabelAr: `امتحان${i + 1}×${weight}`,
      };
    });
  });
  // Un diviseur fixe (4) ne vaut que pour la règle d'un seul trimestre.
  return { parts, divisor: { mode: "AUTO" } };
}

/**
 * Le bloc qui reçoit un examen, pour un bulletin : un bloc rattaché à un
 * trimestre ne prend que ses examens ; un bloc sans trimestre prend ceux du
 * trimestre du bulletin (`scopeTerm`), ou de toute l'année si `scopeTerm`
 * est null (bulletin annuel).
 */
export function partForExam(
  formula: Formula,
  kind: string | null,
  examTerm: string,
  scopeTerm: string | null,
): FormulaPart | null {
  const candidates = formula.parts.filter((p) =>
    p.term ? p.term === examTerm : scopeTerm === null || scopeTerm === examTerm,
  );
  const exact = candidates.find(
    (p) => p.kinds.length > 0 && kind != null && p.kinds.includes(kind as ExamKind),
  );
  if (exact) return exact;
  return candidates.find((p) => p.kinds.length === 0) ?? null;
}

/**
 * Le bloc qui reçoit un examen de ce type (et, au bulletin annuel, de ce
 * trimestre) ; null si aucun ne le prend.
 */
export function partForKind(
  formula: Formula,
  kind: string | null,
  term?: string,
): FormulaPart | null {
  const inTerm = formula.parts.filter((p) => !p.term || term === undefined || p.term === term);
  const exact = inTerm.find(
    (p) => p.kinds.length > 0 && kind != null && p.kinds.includes(kind as ExamKind),
  );
  if (exact) return exact;
  return inTerm.find((p) => p.kinds.length === 0) ?? null;
}

export interface PartResult {
  partId: string;
  /** Notes du bloc, sur 20, dans l'ordre chronologique. */
  scores: (number | null)[];
  /** Index de la note retenue (meilleure ou dernière) ; null si moyenne ou somme. */
  usedIndex: number | null;
  /** Valeur du bloc après application de la règle ; null si aucune note. */
  value: number | null;
  /** Valeur × poids du bloc, telle qu'imprimée sur le bulletin. */
  weighted: number | null;
}

/** Applique la règle du bloc à ses notes. */
export function applyMultiRule(scores: number[], rule: MultiRule): { value: number; index: number | null } | null {
  if (scores.length === 0) return null;
  switch (rule) {
    case "BEST": {
      let index = 0;
      scores.forEach((s, i) => { if (s > scores[index]) index = i; });
      return { value: scores[index], index };
    }
    case "LAST":
      return { value: scores[scores.length - 1], index: scores.length - 1 };
    case "SUM":
      return { value: scores.reduce((a, b) => a + b, 0), index: null };
    case "AVERAGE":
    default:
      return { value: scores.reduce((a, b) => a + b, 0) / scores.length, index: null };
  }
}

export interface SubjectComputation {
  parts: PartResult[];
  /** Moyenne de la matière sur 20, arrondie au centième ; null si incomplète. */
  average: number | null;
  /** Diviseur réellement appliqué (4 chez Ngalam). */
  divisor: number;
}

/**
 * Moyenne d'une matière selon la règle de l'école : chaque bloc donne une
 * valeur, on multiplie par son poids, on additionne et on divise.
 *
 * Un bloc obligatoire sans note laisse la matière sans moyenne — jamais un
 * zéro. Un bloc facultatif sans note sort du calcul, poids compris, pour ne
 * pas pénaliser l'élève.
 */
export function computeSubjectAverage(
  formula: Formula,
  /** Notes sur 20 de chaque bloc, dans l'ordre des blocs de la formule. */
  scoresByPart: (number | null)[][],
): SubjectComputation {
  const parts: PartResult[] = [];
  let numerator = 0;
  let autoDivisor = 0;
  let missingRequired = false;

  formula.parts.forEach((part, index) => {
    const scores = scoresByPart[index] ?? [];
    const present = scores.filter((s): s is number => s != null);
    const applied = applyMultiRule(present, part.multiple);

    if (!applied) {
      if (part.required) missingRequired = true;
      parts.push({ partId: part.id, scores, usedIndex: null, value: null, weighted: null });
      return;
    }

    // L'index de la note retenue se rapporte à la liste complète du bloc,
    // notes manquantes comprises : c'est elle qu'affichent la grille et le
    // bulletin pour surligner le devoir retenu.
    let usedIndex: number | null = null;
    if (applied.index != null) {
      const positions = scores.map((s, i) => (s == null ? -1 : i)).filter((i) => i >= 0);
      usedIndex = positions[applied.index] ?? null;
    }

    numerator += applied.value * part.weight;
    autoDivisor += part.weight;
    parts.push({
      partId: part.id,
      scores,
      usedIndex,
      value: applied.value,
      weighted: roundHundredth(applied.value * part.weight),
    });
  });

  const divisor = formula.divisor.mode === "FIXED" ? formula.divisor.value : autoDivisor;
  const average =
    missingRequired || divisor <= 0 ? null : roundHundredth(numerator / divisor);

  return { parts, average, divisor };
}

/** Somme des poids : le diviseur automatique, affiché au directeur. */
export function totalWeight(formula: Formula): number {
  return formula.parts.reduce((sum, p) => sum + p.weight, 0);
}

export function divisorOf(formula: Formula): number {
  return formula.divisor.mode === "FIXED" ? formula.divisor.value : totalWeight(formula);
}

/**
 * La formule écrite en toutes lettres, pour que le directeur lise ce qu'il
 * vient de configurer : « (meilleur devoir × 3 + composition) ÷ 4 ».
 */
export function describeFormula(formula: Formula, labels: Record<MultiRule, string>): string {
  const terms = formula.parts.map((p) => {
    // Un bloc calculé trimestre par trimestre se décrit par son nom (« moyenne
    // des devoirs des trois trimestres ») : la règle seule le dirait mal.
    const base = p.perTerm ? p.label.toLowerCase() : `${labels[p.multiple]} ${p.label.toLowerCase()}`;
    return p.weight === 1 ? base : `${base} × ${p.weight}`;
  });
  return `(${terms.join(" + ")}) ÷ ${divisorOf(formula)}`;
}
