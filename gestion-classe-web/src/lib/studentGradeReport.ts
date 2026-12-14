/**
 * Fiche élève : bloc « Notes » (lot 6). Sorti de evaluationQueries.ts (trop long) pour y ajouter le
 * bonus d'entraînement (migration 112), compté dans les moyennes comme au carnet.
 */
import { supabase } from './supabase';
import { fetchAllPages, type PageResult } from './paging';
import { describeGrades, effectiveGrade, studentAverage, toNumber } from './gradeStats';
import { ASSESSMENT_SELECT, GRADE_SELECT, type AssessmentRow, type GradeRow } from './evaluationQueries';
import { bonusPoints, fetchSavedBonuses } from './trainingBonus';

export interface StudentGradeLine {
  assessment: AssessmentRow;
  /** Nom de la classe où l'évaluation a eu lieu. */
  className: string;
  /** `true` si l'évaluation appartient à une autre classe que celle de l'élève aujourd'hui. */
  fromOtherClass: boolean;
  /** La note de l'élève, `null` si rien n'a été saisi pour lui. */
  grade: GradeRow | null;
  /** Moyenne de la classe à cette évaluation, pour situer l'élève. */
  classMean: number | null;
  /** Écart à la moyenne de classe, `null` si l'un des deux manque. */
  gap: number | null;
  /** Bonus d'entraînement (migration 112), ajouté à la note pour la moyenne ; `null` sans bonus. */
  bonus: number | null;
}

export interface StudentGradeReport {
  lines: StudentGradeLine[];
  /** Moyenne pondérée de l'élève par trimestre (clé 1, 2, 3). */
  averageByPeriod: Record<number, number | null>;
  /** Moyenne pondérée sur toute l'année. */
  yearAverage: number | null;
}

/**
 * Notes d'un élève sur une année scolaire, avec la moyenne de classe de chaque évaluation.
 *
 * Deux choix explicites :
 * - ne filtre PAS sur `is_validated` : cette vue est celle de l'enseignant, et une note
 *   tapée au carnet est validée par construction (`is_validated` ne concerne que le
 *   pipeline de correction de copies scannées) ;
 * - **suit l'élève** : on part de ses notes, pas de sa classe actuelle, sinon tout ce
 *   qu'il a fait avant un changement de classe disparaîtrait de sa fiche.
 */
export async function fetchStudentGradeReport(
  userId: string,
  studentId: string,
  classId: string | null,
  schoolYear: string,
): Promise<StudentGradeReport> {
  const [allAssessments, ownGrades, bonuses] = await Promise.all([
    fetchAllPages<AssessmentRow>(async (from, to) => {
      const r = await supabase.from('written_assessments').select(ASSESSMENT_SELECT)
        .eq('user_id', userId).eq('school_year', schoolYear).eq('is_deleted', false)
        .order('period', { ascending: true })
        .order('date', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: true })
        .range(from, to);
      return r as unknown as PageResult<AssessmentRow>;
    }),
    fetchAllPages<GradeRow>(async (from, to) => {
      const r = await supabase.from('assessment_grades').select(GRADE_SELECT)
        .eq('student_id', studentId).range(from, to);
      return r as unknown as PageResult<GradeRow>;
    }),
    fetchSavedBonuses({ studentId }),
  ]);

  const gradedIds = new Set(ownGrades.map((g) => g.assessment_id));
  // Les évals de sa classe actuelle (même sans note : « non corrigée »),
  // plus toutes celles où il a une note, y compris dans une classe qu'il a quittée.
  const relevant = allAssessments.filter((a) => a.class_id === classId || gradedIds.has(a.id));
  if (relevant.length === 0) {
    return { lines: [], averageByPeriod: { 1: null, 2: null, 3: null }, yearAverage: null };
  }

  const ids = relevant.map((a) => a.id);
  const classGrades = await fetchAllPages<GradeRow>(async (from, to) => {
    const r = await supabase.from('assessment_grades').select(GRADE_SELECT)
      .in('assessment_id', ids).range(from, to);
    return r as unknown as PageResult<GradeRow>;
  });

  const byAssessment = new Map<string, GradeRow[]>();
  for (const g of classGrades) {
    const list = byAssessment.get(g.assessment_id) ?? [];
    list.push(g);
    byAssessment.set(g.assessment_id, list);
  }

  const lines: StudentGradeLine[] = relevant.map((a) => {
    const all = byAssessment.get(a.id) ?? [];
    const mine = all.find((g) => g.student_id === studentId) ?? null;

    const stats = describeGrades(
      all.map((g) => ({ studentId: g.student_id, grade: g.grade, status: g.status })),
    );
    const own = mine ? effectiveGrade({ studentId, grade: mine.grade, status: mine.status }) : null;

    return {
      assessment: a,
      className: a.classes?.name ?? '—',
      fromOtherClass: a.class_id !== classId,
      grade: mine,
      classMean: stats.mean,
      gap: own !== null && stats.mean !== null ? own - stats.mean : null,
      bonus: bonusPoints(bonuses, a.id, studentId),
    };
  });

  const averageFor = (period: number | null) =>
    studentAverage(
      lines
        .filter((l) => period === null || l.assessment.period === period)
        .map((l) => ({
          entry: {
            studentId,
            grade: l.grade?.grade ?? null,
            status: l.grade?.status ?? 'noted',
          },
          assessment: {
            coefficient: toNumber(l.assessment.coefficient) ?? 0,
            countsInAverage: l.assessment.counts_in_average,
            onlyIfRaises: !!l.assessment.only_if_raises_average,
          },
          bonus: l.bonus,
        })),
    );

  return {
    lines,
    averageByPeriod: { 1: averageFor(1), 2: averageFor(2), 3: averageFor(3) },
    yearAverage: averageFor(null),
  };
}
