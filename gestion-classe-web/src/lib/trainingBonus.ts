/**
 * Bonus d'entraînement (demande de Thomas, 14/12/2026) : l'élève qui fait les exercices de
 * remédiation de la page de son QR gagne des points, pour valoriser l'effort.
 *
 *  - Ce qui compte : ses priorités seulement (les trois soucis de sa fiche, ou « Pour aller plus
 *    loin » pour un élève sans souci), dans l'ordre de `priorities` (eval-eleve/logic.ts), comme
 *    la page. Les autres exercices restent ouverts, sans bonus : sinon tout le monde fait tout et
 *    l'écart en faveur des élèves en difficulté (qui ont plus de priorités) disparaît.
 *  - Une priorité est terminée quand tous ses exercices faisables sur la page sont faits, peu
 *    importe le nombre d'essais ou le score : on récompense l'effort, pas la réussite (les bonnes
 *    réponses sont dans la page, et un camarade peut faire les exercices avec la feuille d'un autre).
 *    Une priorité sans exercice faisable sur la page (tous sur le livret papier) ne peut pas l'être.
 *  - 0,5 point par priorité terminée, 1,5 au plus.
 *  - Un élève sans liste de priorités (rattrapage, copie corrigée hors Correcteur) n'a pas de bonus
 *    calculé.
 *
 * La règle est dans eval-eleve/logic.ts (finishedPriorities, trainingPoints) : la fonction serveur
 * s'en sert pour écrire le bonus (training_bonuses, source 'auto') à chaque exercice terminé, et le
 * carnet pour le recalculer quand le professeur efface sa propre valeur.
 * Les exercices faits viennent de `remediation_progress`, écrite par la fonction serveur eval-eleve
 * (appel "progress" de la page du QR) ; le professeur la lit avec ses droits.
 */
import { supabase } from './supabase';
import {
  finishedPriorities, priorities, publicDefinition, trainingPoints, type PublicDefinition,
} from '../../../supabase/functions/eval-eleve/logic';
import { definitionFor, fetchRemediationSets } from './correctionQr';
import { fetchAllPages, type PageResult } from './paging';

export { BONUS_MAX, BONUS_PER_PRIORITY } from '../../../supabase/functions/eval-eleve/logic';

export interface TrainingBonus {
  /** Priorités de l'élève, dans l'ordre (clés des soucis). */
  priorites: string[];
  /** Celles dont tous les exercices faisables sur la page sont faits. */
  terminees: string[];
  /** Exercices faits, priorités ou non (pour information). */
  exercices: number;
  /** Points de bonus : 0,5 par priorité terminée, 1,5 au plus. */
  points: number;
}

/** Bonus d'un élève, d'après la définition qui s'applique à lui, sa liste de priorités et ses exercices faits. */
export function trainingBonus(def: PublicDefinition, assigned: readonly string[] | null, done: ReadonlySet<string>): TrainingBonus {
  const { priorites } = priorities(def, assigned);
  const terminees = finishedPriorities(def.soucis, priorites, done);
  const known = new Set(def.soucis.flatMap((s) => s.exercices.map((e) => e.id)));
  return {
    priorites,
    terminees,
    exercices: [...done].filter((id) => known.has(id)).length,
    points: trainingPoints(terminees.length),
  };
}

/** Lignes lues par page : la base n'en rend pas plus de 1 000 à la fois (31 exercices × 32 élèves = 992). */
const PAGE = 1000;

/** Exercices faits de chaque élève pour l'éval. */
async function fetchDone(assessmentId: string): Promise<Map<string, Set<string>>> {
  const done = new Map<string, Set<string>>();
  for (let from = 0; ; from += PAGE) {
    const res = await supabase
      .from('remediation_progress')
      .select('student_id, exercise_id')
      .eq('assessment_id', assessmentId)
      .eq('done', true)
      .order('student_id')
      .order('exercise_id')
      .range(from, from + PAGE - 1);
    if (res.error) throw res.error;
    const rows = res.data ?? [];
    for (const r of rows) {
      if (!done.has(r.student_id)) done.set(r.student_id, new Set());
      done.get(r.student_id)!.add(r.exercise_id);
    }
    if (rows.length < PAGE) return done;
  }
}

/**
 * Bonus d'entraînement des élèves de l'éval qui ont une liste de priorités (vide si l'éval n'a pas
 * d'exercices de remédiation). Lu avec les droits du professeur.
 */
export async function fetchTrainingBonuses(assessment: { id: string; series_id: string | null }): Promise<Map<string, TrainingBonus>> {
  const sets = await fetchRemediationSets(assessment);
  if (sets.length === 0) return new Map();
  const [assignRes, gradesRes, done] = await Promise.all([
    supabase.from('remediation_assignments').select('student_id, soucis').eq('assessment_id', assessment.id),
    supabase.from('assessment_grades').select('student_id, subject_version').eq('assessment_id', assessment.id),
    fetchDone(assessment.id),
  ]);
  if (assignRes.error) throw assignRes.error;
  if (gradesRes.error) throw gradesRes.error;
  const versions = new Map((gradesRes.data ?? []).map((g) => [g.student_id, g.subject_version]));
  const out = new Map<string, TrainingBonus>();
  for (const a of assignRes.data ?? []) {
    const def = publicDefinition(definitionFor(sets, assessment.id, versions.get(a.student_id) ?? null));
    if (!def) continue;
    out.set(a.student_id, trainingBonus(def, a.soucis, done.get(a.student_id) ?? new Set()));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Bonus enregistrés (training_bonuses, migration 112), pour les moyennes
// ---------------------------------------------------------------------------------------------

/** Clé `${assessment_id}|${student_id}`, comme les notes du carnet et de l'export. */
export const bonusKey = (assessmentId: string, studentId: string): string => `${assessmentId}|${studentId}`;

/** Bonus enregistré d'une cellule : points et origine. */
export interface SavedBonus { points: number; source: 'auto' | 'manuel' }
export type SavedBonuses = Map<string, SavedBonus>;

type BonusFilter = { userId: string } | { studentId: string } | { assessmentIds: readonly string[] };

/**
 * Les bonus enregistrés, par cellule (`bonusKey`) : de tout le compte, d'un élève ou de quelques
 * évals. Lus avec les droits du professeur (il ne voit que les siens) et page par page.
 */
export async function fetchSavedBonuses(filter: BonusFilter): Promise<SavedBonuses> {
  if ('assessmentIds' in filter && filter.assessmentIds.length === 0) return new Map();
  type Row = { assessment_id: string; student_id: string; points: number | string; source: string };
  const rows = await fetchAllPages<Row>(async (from, to) => {
    let q = supabase.from('training_bonuses').select('assessment_id, student_id, points, source');
    if ('userId' in filter) q = q.eq('user_id', filter.userId);
    else if ('studentId' in filter) q = q.eq('student_id', filter.studentId);
    else q = q.in('assessment_id', [...filter.assessmentIds]);
    const r = await q.order('assessment_id').order('student_id').range(from, to);
    return r as unknown as PageResult<Row>;
  });
  const out: SavedBonuses = new Map();
  for (const r of rows) {
    const points = Number(r.points);
    if (!Number.isFinite(points)) continue;
    out.set(bonusKey(r.assessment_id, r.student_id), { points, source: r.source === 'manuel' ? 'manuel' : 'auto' });
  }
  return out;
}

/** Les points seuls, pour `studentAverage`. */
export const bonusPoints = (saved: SavedBonuses, assessmentId: string, studentId: string): number | null =>
  saved.get(bonusKey(assessmentId, studentId))?.points ?? null;
