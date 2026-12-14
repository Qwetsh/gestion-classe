import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Bonus d'entraînement (demande de Thomas, 14/12/2026) : 0,5 point par priorité dont tous les
 * exercices faisables sur la page sont réussis, 1,5 au plus. Définition d'exemple : « organes »
 * (3 exercices sur la page), « absorption » (3 exercices du livret papier seulement), « rediger »
 * (1 modèle), « plus-loin » (1 exercice, pour l'élève sans souci).
 */

const server = vi.hoisted(() => ({
  tables: {} as Record<string, unknown[]>,
  ranges: [] as [number, number][],
  /** Écritures reçues : la table, les valeurs et les filtres posés après `update`. */
  updates: [] as { table: string; values: unknown; filters: Record<string, unknown> }[],
}));
vi.mock('../supabase', () => {
  // Constructeur de requête : chaque méthode se renvoie elle-même, `await` rend la table simulée
  const query = (table: string) => {
    const q: Record<string, unknown> = {};
    let range: [number, number] | null = null;
    let update: { table: string; values: unknown; filters: Record<string, unknown> } | null = null;
    for (const m of ['select', 'in', 'or', 'order']) q[m] = () => q;
    q.eq = (column: string, value: unknown) => { if (update) update.filters[column] = value; return q; };
    q.update = (values: unknown) => { update = { table, values, filters: {} }; server.updates.push(update); return q; };
    q.maybeSingle = () => Promise.resolve({ data: (server.tables[table] ?? [])[0] ?? null, error: null });
    q.range = (from: number, to: number) => { range = [from, to]; server.ranges.push(range); return q; };
    q.then = (resolve: (v: unknown) => unknown) => {
      const rows = server.tables[table] ?? [];
      return Promise.resolve({ data: range ? rows.slice(range[0], range[1] + 1) : rows, error: null }).then(resolve);
    };
    return q;
  };
  return { supabase: { from: query } };
});

import {
  BONUS_MAX, bonusCellText, fetchBonusColumns, fetchBonusUntil, fetchSavedBonuses, fetchTrainingBonuses, parseBonusCell, saveBonusUntil,
  trainingBonus,
} from '../trainingBonus';
import { publicDefinition, succeededExercises } from '../../../../supabase/functions/eval-eleve/logic';

const exemple: unknown = JSON.parse(readFileSync(new URL('./fixtures/remediation-exemple.json', import.meta.url), 'utf8'));
const def = publicDefinition(exemple)!;
const ORGANES = ['organes-1', 'organes-2', 'organes-3'];
/** Exercices réussis (score 1) ; un modèle n'a pas de score. */
const won = (ids: string[]): Map<string, number | null> => new Map(ids.map((id) => [id, id.startsWith('rediger') ? null : 1]));

describe('bonus d’un élève', () => {
  it('0,5 par priorité dont tous les exercices de la page sont réussis', () => {
    const b = trainingBonus(def, ['organes', 'rediger'], won([...ORGANES, 'rediger-1']));
    expect(b).toEqual({ priorites: ['organes', 'rediger'], terminees: ['organes', 'rediger'], exercices: 4, reussis: 4, points: 1 });
  });

  it('une priorité à moitié faite ne compte pas', () => {
    expect(trainingBonus(def, ['organes'], won(['organes-1', 'organes-2'])).points).toBe(0);
  });

  it('un exercice fait mais raté ne compte pas : cliquer au hasard ne rapporte rien', () => {
    const rate = new Map<string, number | null>([['organes-1', 0], ['organes-2', 0.5], ['organes-3', 1]]);
    expect(trainingBonus(def, ['organes'], rate)).toMatchObject({ terminees: [], exercices: 3, reussis: 1, points: 0 });
    expect(trainingBonus(def, ['organes'], new Map([...rate, ['organes-1', 1], ['organes-2', 1]])).points).toBe(0.5);
  });

  it('les exercices réussis rendus à la page : ceux qu’elle sait faire, score à 1 ou modèle fait', () => {
    const done = new Map<string, number | null>([
      ['organes-1', 1], ['organes-2', 0.75], ['rediger-1', null], ['absorption-1', 1], ['retire-1', 1],
    ]);
    expect(succeededExercises(def.soucis, done)).toEqual(['organes-1', 'rediger-1']);
  });

  it('un QCM envoyé sans score ne compte pas ; un modèle compte dès qu’il est fait', () => {
    expect(trainingBonus(def, [], new Map([['plus-loin-1', null]])).points).toBe(0);
    expect(trainingBonus(def, ['rediger'], new Map([['rediger-1', null]])).points).toBe(0.5);
  });

  it('seules les priorités comptent : les autres exercices faits ne rapportent rien', () => {
    const b = trainingBonus(def, ['rediger'], won([...ORGANES, 'plus-loin-1']));
    expect(b.terminees).toEqual([]);
    expect(b.points).toBe(0);
    expect(b.exercices).toBe(4);
  });

  it('une priorité sans exercice faisable sur la page (livret papier) ne peut pas être terminée', () => {
    expect(trainingBonus(def, ['absorption'], won(['absorption-1', 'absorption-2', 'absorption-3'])).points).toBe(0);
  });

  it('l’élève sans souci a « Pour aller plus loin », qui compte comme une priorité', () => {
    expect(trainingBonus(def, [], won(['plus-loin-1']))).toMatchObject({ priorites: ['plus-loin'], terminees: ['plus-loin'], points: 0.5 });
  });

  it('pas de liste de priorités : pas de bonus', () => {
    expect(trainingBonus(def, null, won(ORGANES))).toMatchObject({ priorites: [], points: 0 });
  });

  it('1,5 au plus, et un exercice inconnu de la définition ne compte pas', () => {
    const b = trainingBonus(def, ['organes', 'rediger', 'plus-loin'], won([...ORGANES, 'rediger-1', 'plus-loin-1', 'retire-1']));
    expect(b.points).toBe(BONUS_MAX);
    expect(b.exercices).toBe(5);
  });
});

describe('bonus des élèves d’une éval, lus en base', () => {
  const A = '11111111-1111-4111-8111-111111111111';
  const S1 = '33333333-3333-4333-8333-333333333331';
  const S2 = '33333333-3333-4333-8333-333333333332';
  const S3 = '33333333-3333-4333-8333-333333333333';
  const S4 = '33333333-3333-4333-8333-333333333334';

  beforeEach(() => {
    server.ranges = [];
    server.tables = {
      remediation_sets: [{ assessment_id: A, series_id: null, subject_version: null, definition: exemple }],
      remediation_assignments: [{ student_id: S1, soucis: ['organes'] }, { student_id: S2, soucis: [] }, { student_id: S3, soucis: ['organes'] }],
      assessment_grades: [{ student_id: S1, subject_version: null }, { student_id: S2, subject_version: null }, { student_id: S3, subject_version: null }],
      remediation_progress: [
        ...ORGANES.map((exercise_id, i) => ({ student_id: S1, exercise_id, best_score: 1, updated_at: `2026-12-1${i}T10:00:00+00:00` })),
        // S3 a tout fait, mais un exercice est raté : pas de bonus
        ...ORGANES.map((exercise_id, i) => ({ student_id: S3, exercise_id, best_score: i === 0 ? 0 : 1 })),
        { student_id: S4, exercise_id: 'organes-1', best_score: 1 },
      ],
    };
  });

  it('calcule le bonus de chaque élève qui a une liste ; les autres n’en ont pas', async () => {
    const bonuses = await fetchTrainingBonuses({ id: A, series_id: null });
    expect(bonuses.get(S1)).toMatchObject({ terminees: ['organes'], points: 0.5, reussis: 3, derniere: '2026-12-12T10:00:00+00:00' });
    expect(bonuses.get(S2)).toMatchObject({ priorites: ['plus-loin'], terminees: [], points: 0, derniere: null });
    expect(bonuses.get(S3)).toMatchObject({ terminees: [], exercices: 3, points: 0 });
    expect(bonuses.has(S4)).toBe(false);
  });

  it('lit les exercices faits par pages de 1 000', async () => {
    server.tables.remediation_progress = Array.from({ length: 1500 }, (_, i) => ({ student_id: S1, exercise_id: `x-${i}` }));
    await fetchTrainingBonuses({ id: A, series_id: null });
    expect(server.ranges).toEqual([[0, 999], [1000, 1999]]);
  });

  it('sans exercices de remédiation pour l’éval : rien', async () => {
    server.tables.remediation_sets = [];
    expect((await fetchTrainingBonuses({ id: A, series_id: null })).size).toBe(0);
  });
});

describe('carnet : la colonne « Bonus entraînement »', () => {
  it('lit ce que tape le professeur', () => {
    expect(parseBonusCell('')).toBeNull();
    expect(parseBonusCell('  ')).toBeNull();
    expect(parseBonusCell('1,5')).toBe(1.5);
    expect(parseBonusCell('+1.5')).toBe(1.5);
    expect(parseBonusCell('0')).toBe(0);
    expect(parseBonusCell('20')).toBe(20);
    for (const bad of ['-1', '21', 'abc', '1,5,2', '1/2']) expect(parseBonusCell(bad), bad).toBeUndefined();
  });

  it('affiche « +1,5 », « 0 » ou rien', () => {
    expect(bonusCellText({ points: 1.5, source: 'auto' })).toBe('+1,5');
    expect(bonusCellText({ points: 0, source: 'manuel' })).toBe('0');
    expect(bonusCellText(undefined)).toBe('');
  });

  it('une colonne pour les évals qui ont des exercices (elles-mêmes ou leur série) ou déjà un bonus', async () => {
    server.tables.remediation_sets = [{ assessment_id: 'ev-1', series_id: null }, { assessment_id: null, series_id: 'serie-2' }];
    server.tables.training_bonuses = [{ assessment_id: 'ev-4', student_id: 'el-1', points: '1.00', source: 'manuel' }];
    const saved = await fetchSavedBonuses({ assessmentIds: ['ev-1', 'ev-2', 'ev-3', 'ev-4'] });
    expect(saved.get('ev-4|el-1')).toEqual({ points: 1, source: 'manuel' });
    const cols = await fetchBonusColumns([
      { id: 'ev-1', series_id: null }, { id: 'ev-2', series_id: 'serie-2' }, { id: 'ev-3', series_id: 'serie-3' }, { id: 'ev-4', series_id: null },
    ], saved);
    expect([...cols].sort()).toEqual(['ev-1', 'ev-2', 'ev-4']);
  });
});

describe('date limite du bonus d’une éval', () => {
  beforeEach(() => { server.tables = {}; server.updates = []; });

  it('lit la date posée par le professeur, ou rien', async () => {
    server.tables.written_assessments = [{ training_bonus_until: '2027-01-14' }];
    expect(await fetchBonusUntil('eval-1')).toBe('2027-01-14');
    server.tables.written_assessments = [{ training_bonus_until: null }];
    expect(await fetchBonusUntil('eval-1')).toBeNull();
  });

  it('n’écrit que sur l’éval du professeur ; retirer la date écrit null', async () => {
    await saveBonusUntil('prof-1', 'eval-1', '2027-01-14');
    await saveBonusUntil('prof-1', 'eval-1', null);
    expect(server.updates).toEqual([
      { table: 'written_assessments', values: { training_bonus_until: '2027-01-14' }, filters: { id: 'eval-1', user_id: 'prof-1' } },
      { table: 'written_assessments', values: { training_bonus_until: null }, filters: { id: 'eval-1', user_id: 'prof-1' } },
    ]);
  });

  it('refuse une date mal écrite, sans rien écrire', async () => {
    await expect(saveBonusUntil('prof-1', 'eval-1', '14/01/2027')).rejects.toThrow('Date invalide');
    expect(server.updates).toEqual([]);
  });
});
