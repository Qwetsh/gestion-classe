import { describe, expect, it } from 'vitest';
import { familyProgress, followUpCsv, formsToReview, knownVerbs, liveNow, neverPlayed, participation, studentsToSee, typicalMistake, type ClassFollowUp, type FollowedStudent, type MissedForm } from '../minijeux/followUp';
import { FAMILIES, VERBS, expectedForm, familyOf, mistakeKind } from '../minijeux/verbs';

const student = (pseudo: string, more: Partial<FollowedStudent> = {}): FollowedStudent => ({
  student_id: pseudo, pseudo, seances: 2, seances_equipe: 0, seances_periode: 1, equipe_periode: 0, reponses: 10, en_equipe: 0, rates: 2,
  su: 0, a_rafraichir: 0, reconnu: 0, a_revoir: 0, ecrites: 5, etats: {}, succes: 0, entree: null, enregistre: '2027-01-04T09:00:00Z', seance: null, ...more,
});
const form = (question: string, forme: string, eleves: number, interroges: number, rates = eleves): MissedForm => ({ question, forme, essais: 30, rates, eleves, interroges, erreurs: [] });
const data = (x: Partial<ClassFollowUp>): ClassFollowUp => ({ eleves: [], formes: [], erreurs: [], ...x });
const absent = student('Absent', { seances: 0, seances_periode: 0, reponses: 0, rates: 0, ecrites: 0, enregistre: null });

describe('les verbes copiés du jeu', () => {
  it('sont 176, chacun avec ses formes, son sens et une famille', () => {
    expect(VERBS.size).toBe(176);
    for (const v of VERBS.values()) {
      expect(v.base && v.meaning && v.preterit.length && v.participle.length, v.id).toBeTruthy();
      expect(FAMILIES.some((f) => f.key === familyOf(v)), v.id).toBe(true);
    }
    expect(expectedForm('bring', 'preterit')).toBe('brought');
  });
});

describe('reconnaître une erreur', () => {
  it.each([
    ['go', 'participle', 'went', 'preterit_for_participle'],
    ['go', 'preterit', 'gone', 'participle_for_preterit'],
    ['bring', 'preterit', 'Bringed', 'ed'],
    ['bring', 'preterit', 'broughted', 'ed'],
    ['cut', 'preterit', 'cutted', 'ed'],
    ['take', 'participle', 'taked', 'ed'],
    ['take', 'participle', 'take', 'base'],
    ['bring', 'preterit', 'brang', 'other'],
  ])('%s, %s : « %s » → %s', (q, f, given, kind) => expect(mistakeKind(q, f, given)).toBe(kind));
  it('ne dit rien d’une forme juste, du français ou d’un verbe inconnu', () => {
    expect(mistakeKind('cut', 'participle', 'cut')).toBeNull();
    expect(mistakeKind('go', 'fr', 'venir')).toBeNull();
    expect(mistakeKind('inconnu', 'preterit', 'x')).toBeNull();
  });
});

describe('au prochain cours', () => {
  it('garde les formes ratées par le plus d’élèves, jamais celle d’un seul', () => {
    const d = data({ formes: [form('cut', 'preterit', 1, 1, 9), form('go', 'participle', 5, 20), form('bring', 'preterit', 5, 8), form('take', 'participle', 9, 20), form('go', 'fr', 12, 20), form('inconnu', 'preterit', 12, 20)] });
    expect(formsToReview(d).map((f) => `${f.question} ${f.expected}`)).toEqual(['take taken', 'bring brought', 'go gone']);
    expect(formsToReview(d, 1)).toHaveLength(1);
  });
  it('nomme l’erreur la plus fréquente, seulement si elle revient', () => {
    const m = (donne: string, n: number) => ({ student_id: 'a', question: 'go', forme: 'participle', donne, n });
    expect(typicalMistake(data({ erreurs: [m('went', 4), m('goed', 3), m('wont', 20)] }))).toEqual({ label: 'le prétérit mis à la place du participe passé', count: 4 });
    expect(typicalMistake(data({ erreurs: [m('went', 2)] }))).toBeNull();
  });
  it('dit quels élèves voir et pourquoi, une seule fois chacun', () => {
    const known = [...VERBS.keys()].slice(0, 21).flatMap((v) => [`${v}:preterit`, `${v}:participle`]);
    const d = data({
      eleves: [
        absent, student('Ordinaire'),
        student('Équipier', { seances: 3, seances_equipe: 3, ecrites: 4 }),
        student('Regular', { reponses: 30, rates: 20 }),
        student('Perdu', { reponses: 40, rates: 25 }),
        student('Lectrice', { reconnu: 22, ecrites: 3 }),
        student('Solide', { su: 42, ecrites: 60, etats: { su: known } }),
      ],
      erreurs: ['bringed', 'broughted', 'bringd'].map((donne) => ({ student_id: 'Regular', question: 'bring', forme: 'preterit', donne, n: 3 })),
    });
    expect(studentsToSee(d).map((s) => `${s.pseudo} : ${s.reason}`)).toEqual([
      'Équipier : Ne joue qu’en équipe, et n’a écrit que 4 formes.',
      'Regular : Ajoute -ed à presque tous les verbes.',
      'Perdu : Se trompe plus d’une fois sur deux (25 sur 40).',
      'Lectrice : Reconnaît 22 formes, n’en écrit que 3.',
      'Solide : 21 verbes sus, peut passer aux verbes rares.',
    ]);
    expect(neverPlayed(d).map((s) => s.pseudo)).toEqual(['Absent']);
    expect(participation(d)).toEqual({ played: 6, inTeam: 0, total: 7 });
  });
  it('un verbe n’est su que si ses deux formes le sont', () => {
    expect(knownVerbs(student('a', { etats: { su: ['go:preterit', 'bring:preterit'], a_rafraichir: ['bring:participle'] } }))).toBe(1);
  });
});

describe('la classe', () => {
  it('range chaque forme dans sa famille, et distingue « pas vu » de zéro', () => {
    const [abc, abb, aaa] = familyProgress(student('a', { etats: { su: ['go:preterit'], a_revoir: ['go:participle', 'bring:preterit'], vu: ['bring:participle'] } }));
    expect(abc).toMatchObject({ known: 1, toReview: 1, seen: 2 });
    expect(abb).toMatchObject({ known: 0, toReview: 1, seen: 2 });
    expect(aaa.seen).toBe(0);
    expect(abc.total + abb.total + aaa.total).toBe(352);
  });
  it('montre qui joue ensemble en ce moment, et dont rien n’arrive', () => {
    const now = new Date('2027-01-04T10:00:00Z'); const at = (min: number) => new Date(now.getTime() - min * 60_000).toISOString();
    const live = liveNow(data({ eleves: [
      student('Lina', { enregistre: at(2), seance: 's1' }), student('Hugo', { enregistre: at(1), seance: 's1' }),
      student('Zoé', { enregistre: at(40), entree: at(45), seance: 's2' }),          // partie depuis longtemps
      student('Yanis', { enregistre: at(3000), entree: at(12), seance: 's3' }),       // entré, rien reçu
      student('Inès', { enregistre: null, entree: at(1) }),                            // vient d'entrer
      absent,
    ] }), now);
    expect(live.teams).toEqual([{ key: 's1', names: ['Lina', 'Hugo'], savedAgo: 1 }]);
    expect(live.silent).toEqual([{ student_id: 'Yanis', pseudo: 'Yanis', since: 12 }]);
  });
  it('l’export s’ouvre dans un tableur français, sans formule cachée', () => {
    const csv = followUpCsv(data({ eleves: [student('Lina; M'), student('=SOMME(A1)'), absent] }));
    expect(csv.startsWith('\uFEFFÉlève;')).toBe(true);
    expect(csv).toContain('"Lina; M";');
    expect(csv).toContain("'=SOMME(A1);");
    expect(csv.trim().split('\r\n')).toHaveLength(4);
  });
});
