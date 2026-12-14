/**
 * Bonus d'entraînement (demande de Thomas, 14/12/2026) : l'élève qui fait les exercices de
 * remédiation de la page de son QR gagne des points, pour valoriser l'effort.
 *
 *  - Ce qui compte : ses priorités seulement (les trois soucis de sa fiche, ou « Pour aller plus
 *    loin » pour un élève sans souci), dans l'ordre de `priorities` (eval-eleve/logic.ts), comme
 *    la page. Les autres exercices restent ouverts, sans bonus : sinon tout le monde fait tout et
 *    l'écart en faveur des élèves en difficulté (qui ont plus de priorités) disparaît.
 *  - Une priorité est terminée quand tous ses exercices faisables sur la page sont réussis, peu
 *    importe le nombre d'essais : l'erreur n'est pas punie, mais cliquer au hasard ne suffit plus
 *    (règle changée le 14/12/2026 après relecture : « fait quel que soit le score » donnait +0,5 en
 *    trois clics). Un modèle, sans score, compte dès que l'élève a comparé sa réponse. Le score
 *    reste déclaré par la page : un envoi fabriqué à la main n'est pas empêché, risque accepté
 *    (PLAN_remediation_qr.md § 4.4), le professeur peut corriger le bonus à la main.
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
  bonusUntil, finishedPriorities, priorities, publicDefinition, succeededExercises, trainingPoints, type DoneScores, type PublicDefinition,
} from '../../../supabase/functions/eval-eleve/logic';
import { definitionFor, fetchRemediationSets } from './correctionQr';
import { fetchAllPages, type PageResult } from './paging';

export { BONUS_MAX, BONUS_PER_PRIORITY } from '../../../supabase/functions/eval-eleve/logic';

export interface TrainingBonus {
  /** Priorités de l'élève, dans l'ordre (clés des soucis). */
  priorites: string[];
  /** Celles dont tous les exercices faisables sur la page sont réussis. */
  terminees: string[];
  /** Exercices faits, réussis ou non, priorités ou non (pour information). */
  exercices: number;
  /** Parmi eux, ceux qui sont réussis (les seuls qui comptent). */
  reussis: number;
  /** Points de bonus : 0,5 par priorité terminée, 1,5 au plus. */
  points: number;
}

/**
 * Bonus d'un élève, d'après la définition qui s'applique à lui, sa liste de priorités et ses
 * exercices faits (avec leur meilleur score, null pour un modèle).
 */
export function trainingBonus(def: PublicDefinition, assigned: readonly string[] | null, done: DoneScores): TrainingBonus {
  const { priorites } = priorities(def, assigned);
  const terminees = finishedPriorities(def.soucis, priorites, done);
  const known = new Set(def.soucis.flatMap((s) => s.exercices.map((e) => e.id)));
  return {
    priorites,
    terminees,
    exercices: [...done.keys()].filter((id) => known.has(id)).length,
    reussis: succeededExercises(def.soucis, done).length,
    points: trainingPoints(terminees.length),
  };
}

/** Le bonus d'un élève, et le moment de son dernier exercice (suivi du professeur). */
export interface TrainingFollow extends TrainingBonus { derniere: string | null }

/** Lignes lues par page : la base n'en rend pas plus de 1 000 à la fois (31 exercices × 32 élèves = 992). */
const PAGE = 1000;

/** Ce qu'un élève a fait pour l'éval : meilleur score par exercice, et jour de son dernier exercice. */
interface StudentDone { scores: Map<string, number | null>; last: string | null }

/** Exercices faits de chaque élève pour l'éval, avec leur meilleur score. */
async function fetchDone(assessmentId: string): Promise<Map<string, StudentDone>> {
  const done = new Map<string, StudentDone>();
  for (let from = 0; ; from += PAGE) {
    const res = await supabase
      .from('remediation_progress')
      .select('student_id, exercise_id, best_score, updated_at')
      .eq('assessment_id', assessmentId)
      .eq('done', true)
      .order('student_id')
      .order('exercise_id')
      .range(from, from + PAGE - 1);
    if (res.error) throw res.error;
    const rows = res.data ?? [];
    for (const r of rows) {
      if (!done.has(r.student_id)) done.set(r.student_id, { scores: new Map(), last: null });
      const entry = done.get(r.student_id)!;
      entry.scores.set(r.exercise_id, r.best_score === null ? null : Number(r.best_score));
      if (typeof r.updated_at === 'string' && (entry.last === null || r.updated_at > entry.last)) entry.last = r.updated_at;
    }
    if (rows.length < PAGE) return done;
  }
}

/**
 * Bonus d'entraînement des élèves de l'éval qui ont une liste de priorités (vide si l'éval n'a pas
 * d'exercices de remédiation). Lu avec les droits du professeur.
 */
export async function fetchTrainingBonuses(assessment: { id: string; series_id: string | null }): Promise<Map<string, TrainingFollow>> {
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
  const out = new Map<string, TrainingFollow>();
  for (const a of assignRes.data ?? []) {
    const def = publicDefinition(definitionFor(sets, assessment.id, versions.get(a.student_id) ?? null));
    if (!def) continue;
    const mine = done.get(a.student_id);
    out.set(a.student_id, { ...trainingBonus(def, a.soucis, mine?.scores ?? new Map()), derniere: mine?.last ?? null });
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

// ---------------------------------------------------------------------------------------------
// Carnet : la colonne « Bonus entraînement »
// ---------------------------------------------------------------------------------------------

/**
 * Les évals du carnet qui reçoivent une colonne de bonus : celles qui ont des exercices de
 * remédiation (définition de l'éval ou de sa série) ou déjà un bonus enregistré.
 */
export async function fetchBonusColumns(
  assessments: readonly { id: string; series_id: string | null }[],
  saved: SavedBonuses,
): Promise<Set<string>> {
  const out = new Set<string>();
  if (assessments.length === 0) return out;
  const ids = assessments.map((a) => a.id);
  const series = [...new Set(assessments.map((a) => a.series_id).filter((s): s is string => !!s))];
  const owner = [`assessment_id.in.(${ids.join(',')})`, ...(series.length ? [`series_id.in.(${series.join(',')})`] : [])].join(',');
  const res = await supabase.from('remediation_sets').select('assessment_id, series_id').or(owner);
  if (res.error) throw res.error;
  const withSet = new Set((res.data ?? []).flatMap((r) => [r.assessment_id, r.series_id]).filter((v): v is string => !!v));
  const withSaved = new Set([...saved.keys()].map((k) => k.split('|')[0]));
  for (const a of assessments) {
    if (withSet.has(a.id) || (a.series_id && withSet.has(a.series_id)) || withSaved.has(a.id)) out.add(a.id);
  }
  return out;
}

/**
 * Ce que le professeur tape dans une case de bonus : vide (revenir au calcul), ou des points de 0
 * à 20 (« 1,5 », « +1.5 »). `undefined` : saisie refusée.
 */
export function parseBonusCell(text: string): number | null | undefined {
  const t = text.trim().replace(/^\+/, '').replace(',', '.');
  if (t === '') return null;
  if (!/^\d+(\.\d+)?$/.test(t)) return undefined;
  const n = Math.round(Number(t) * 100) / 100;
  return n >= 0 && n <= 20 ? n : undefined;
}

/** Affichage d'un bonus dans sa case : « +1,5 », « 0 » ; rien sans bonus. */
export const bonusCellText = (b: SavedBonus | undefined): string =>
  !b ? '' : b.points > 0 ? `+${String(b.points).replace('.', ',')}` : '0';

/** Le professeur fixe le bonus à la main : la fonction serveur n'y touche plus. */
export async function saveManualBonus(userId: string, assessmentId: string, studentId: string, points: number): Promise<SavedBonus> {
  const { error } = await supabase.from('training_bonuses').upsert({
    assessment_id: assessmentId, student_id: studentId, user_id: userId, points, source: 'manuel', updated_at: new Date().toISOString(),
  }, { onConflict: 'assessment_id,student_id' });
  if (error) throw error;
  return { points, source: 'manuel' };
}

/**
 * Case vidée : retour au calcul automatique. Le bonus est recalculé d'après les exercices faits ;
 * nul, la ligne est supprimée. Rend le bonus enregistré, ou `undefined` s'il n'y en a plus.
 */
export async function resetBonus(
  userId: string,
  assessment: { id: string; series_id: string | null },
  studentId: string,
): Promise<SavedBonus | undefined> {
  const points = (await fetchTrainingBonuses(assessment)).get(studentId)?.points ?? 0;
  if (points <= 0) {
    const { error } = await supabase.from('training_bonuses').delete()
      .eq('assessment_id', assessment.id).eq('student_id', studentId).eq('user_id', userId);
    if (error) throw error;
    return undefined;
  }
  const { error } = await supabase.from('training_bonuses').upsert({
    assessment_id: assessment.id, student_id: studentId, user_id: userId, points, source: 'auto', updated_at: new Date().toISOString(),
  }, { onConflict: 'assessment_id,student_id' });
  if (error) throw error;
  return { points, source: 'auto' };
}

// ---------------------------------------------------------------------------------------------
// Date limite du bonus (written_assessments.training_bonus_until, migration 113)
// ---------------------------------------------------------------------------------------------

/** Dernier jour où le bonus de l'éval se gagne (AAAA-MM-JJ), ou null : pas de date limite. */
export async function fetchBonusUntil(assessmentId: string): Promise<string | null> {
  const res = await supabase.from('written_assessments').select('training_bonus_until').eq('id', assessmentId).maybeSingle();
  if (res.error) throw res.error;
  return bonusUntil(res.data?.training_bonus_until);
}

/**
 * Fixe ou retire la date limite du bonus d'une éval du professeur. Après cette date, la fonction
 * serveur ne change plus les bonus de l'éval ; les exercices restent ouverts aux élèves.
 */
export async function saveBonusUntil(userId: string, assessmentId: string, until: string | null): Promise<void> {
  if (until !== null && bonusUntil(until) === null) throw new Error('Date invalide');
  const res = await supabase.from('written_assessments').update({ training_bonus_until: until }).eq('id', assessmentId).eq('user_id', userId);
  if (res.error) throw res.error;
}
