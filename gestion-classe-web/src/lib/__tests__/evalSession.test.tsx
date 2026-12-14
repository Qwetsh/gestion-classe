import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// La séance d'une éval (PLAN_remediation_qr.md § 12) : la même page depuis le QR et depuis l'espace
// élève, le bonus tel que le serveur l'a enregistré, la date limite, la fin d'une priorité.
const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../supabase', () => {
  const forbidden = () => { throw new Error('la séance ne doit pas toucher la base'); };
  return { supabase: { functions: { invoke: (...args: unknown[]) => invoke(...args) }, from: forbidden, rpc: forbidden, storage: { from: forbidden } } };
});

import {
  bonusText, fetchEvalSessions, fetchEvalView, finishedKeys, parseEvalSessions, priorityJustFinished, sendEvalProgress,
  type OpenView, type Progress,
} from '../evalPage';
import { bonusClosed, bonusUntil, evalView, parseBonusInfo, parseCodeRequest, parseEvalView } from '../../../../supabase/functions/eval-eleve/logic';
import { OpenPage } from '../../pages/EvalStudent';

const exemple: unknown = JSON.parse(readFileSync(new URL('./fixtures/remediation-exemple.json', import.meta.url), 'utf8'));
const STUDENT = '0f8fad5b-d9cb-469f-a165-70867728950e';
const EVAL = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const open = (soucis: string[] | null = ['organes', 'rediger']): OpenView => {
  const view = evalView({
    state: 'open', prenom: 'Lina', assessment: { name: 'Éval', date: null }, has_correction: false,
    remediation: { definition: exemple, soucis },
  });
  if (view.state !== 'open') throw new Error('vue attendue ouverte');
  return view;
};
const allOrganes: Progress = { 'organes-1': { done: true, best: 1 }, 'organes-2': { done: true, best: 1 }, 'organes-3': { done: true, best: 1 } };

beforeEach(() => invoke.mockReset());

describe('l’appel venu de l’espace élève (parseCodeRequest)', () => {
  it('accepte un code à 6 chiffres, avec ou sans fiche et éval', () => {
    expect(parseCodeRequest({ code: '123456' })).toEqual({ code: '123456', studentId: null, assessmentId: null });
    expect(parseCodeRequest({ code: '123456', studentId: STUDENT.toUpperCase(), assessmentId: EVAL }))
      .toEqual({ code: '123456', studentId: STUDENT, assessmentId: EVAL });
  });

  it('refuse un code ou un identifiant mal formé', () => {
    expect(parseCodeRequest({})).toBeNull();
    expect(parseCodeRequest({ code: 123456 })).toBeNull();
    expect(parseCodeRequest({ code: '12345' })).toBeNull();
    expect(parseCodeRequest({ code: '12345a' })).toBeNull();
    expect(parseCodeRequest({ code: '123456', studentId: 'x' })).toBeNull();
    expect(parseCodeRequest({ code: '123456', assessmentId: "' or 1=1" })).toBeNull();
  });
});

describe('la date limite du bonus', () => {
  it('le bonus se gagne le jour de la date limite, plus le lendemain ; sans date, toujours', () => {
    expect(bonusClosed('2027-01-14', '2027-01-13')).toBe(false);
    expect(bonusClosed('2027-01-14', '2027-01-14')).toBe(false);
    expect(bonusClosed('2027-01-14', '2027-01-15')).toBe(true);
    expect(bonusClosed(null, '2027-01-15')).toBe(false);
  });

  it('ne garde qu’une date AAAA-MM-JJ', () => {
    expect(bonusUntil('2027-01-14')).toBe('2027-01-14');
    expect(bonusUntil('14/01/2027')).toBeNull();
    expect(bonusUntil(null)).toBeNull();
  });
});

describe('le bonus rendu par le serveur (parseBonusInfo)', () => {
  it('relit les points, la date et la clôture', () => {
    expect(parseBonusInfo({ gagne: 0.5, jusquau: '2027-01-14', clos: false, autre: 1 })).toEqual({ gagne: 0.5, jusquau: '2027-01-14', clos: false });
    expect(parseBonusInfo({ gagne: null, jusquau: null, clos: false })).toEqual({ gagne: null, jusquau: null, clos: false });
  });

  it('refuse ce qui n’est pas attendu', () => {
    expect(parseBonusInfo(undefined)).toBeUndefined();
    expect(parseBonusInfo({ gagne: '0.5', clos: false })).toBeUndefined();
    expect(parseBonusInfo({ gagne: -1, clos: false })).toBeUndefined();
    expect(parseBonusInfo({ gagne: 0.5 })).toBeUndefined();
  });

  it('passe dans la vue de la page, et tombe s’il est mal formé', () => {
    const served = (bonus: unknown) => parseEvalView(JSON.parse(JSON.stringify({ ...open(), bonus })));
    const view = served({ gagne: 1, jusquau: null, clos: false });
    expect(view.state === 'open' && view.bonus).toEqual({ gagne: 1, jusquau: null, clos: false });
    expect('bonus' in served({ gagne: 'beaucoup', clos: false })).toBe(false);
  });
});

describe('les deux portes de la séance : le QR et l’espace élève', () => {
  it('par le QR : le jeton ; par l’espace élève : le code, la fiche et l’éval, jamais de jeton', async () => {
    invoke.mockResolvedValue({ data: { state: 'pending' }, error: null });
    await fetchEvalView({ token: 'Ab3_-Ab3_-Ab3_-Ab3_-' });
    expect(invoke).toHaveBeenLastCalledWith('eval-eleve', { body: { action: 'get', token: 'Ab3_-Ab3_-Ab3_-Ab3_-' } });
    await fetchEvalView({ key: { code: '123456', studentId: STUDENT }, assessmentId: EVAL });
    expect(invoke).toHaveBeenLastCalledWith('eval-eleve', { body: { action: 'get', code: '123456', studentId: STUDENT, assessmentId: EVAL } });
  });

  it('l’envoi des exercices rend ce que le serveur sait, bonus compris', async () => {
    invoke.mockResolvedValue({ data: { state: 'open', faits: ['organes-1'], reussis: ['organes-1'], bonus: { gagne: 0.5, jusquau: null, clos: false } }, error: null });
    expect(await sendEvalProgress({ key: { code: '123456' }, assessmentId: EVAL }, [{ id: 'organes-1', score: 1 }]))
      .toEqual({ faits: ['organes-1'], reussis: ['organes-1'], bonus: { gagne: 0.5, jusquau: null, clos: false } });
    expect(invoke).toHaveBeenLastCalledWith('eval-eleve', { body: { action: 'progress', code: '123456', assessmentId: EVAL, items: [{ id: 'organes-1', score: 1 }] } });
  });

  it('la liste des séances de l’onglet Notes : entrées mal formées écartées, nombres bornés', async () => {
    invoke.mockResolvedValue({ data: { sessions: [
      { assessmentId: EVAL, correction: true, priorites: 3, terminees: 1 },
      { assessmentId: 'pas-un-identifiant', priorites: 2, terminees: 2 },
      { assessmentId: STUDENT, correction: 'oui', priorites: 2, terminees: 9 },
    ] }, error: null });
    expect(await fetchEvalSessions({ code: '123456', studentId: STUDENT })).toEqual([
      { assessmentId: EVAL, correction: true, priorites: 3, terminees: 1 },
      { assessmentId: STUDENT, correction: false, priorites: 2, terminees: 0 },
    ]);
    expect(invoke).toHaveBeenLastCalledWith('eval-eleve', { body: { action: 'sessions', code: '123456', studentId: STUDENT } });
    expect(parseEvalSessions(null)).toEqual([]);
    expect(parseEvalSessions({ sessions: 'aucune' })).toEqual([]);
  });

  it('sans réseau, la liste des séances échoue proprement', async () => {
    invoke.mockResolvedValue({ data: null, error: { context: {} } });
    await expect(fetchEvalSessions({ code: '123456' })).rejects.toMatchObject({ kind: 'network' });
  });
});

describe('la fin d’une priorité', () => {
  const remediation = open().remediation!;

  it('une priorité est terminée quand tous ses exercices de la page sont réussis', () => {
    expect(finishedKeys(remediation, {})).toEqual([]);
    expect(finishedKeys(remediation, { ...allOrganes, 'organes-3': { done: true, best: 0.5 } })).toEqual([]);
    expect(finishedKeys(remediation, allOrganes)).toEqual(['organes']);
    // Un modèle compte dès qu'il est fait
    expect(finishedKeys(remediation, { 'rediger-1': { done: true } })).toEqual(['rediger']);
  });

  it('signale la priorité que l’exercice vient de terminer, une seule fois', () => {
    const before: Progress = { 'organes-1': { done: true, best: 1 }, 'organes-2': { done: true, best: 1 } };
    expect(priorityJustFinished(remediation, before, 'organes-3', 0.5)).toBeNull();
    expect(priorityJustFinished(remediation, before, 'organes-3', 1)).toBe('organes');
    expect(priorityJustFinished(remediation, allOrganes, 'organes-3', 1)).toBeNull();
    expect(priorityJustFinished(remediation, {}, 'rediger-1')).toBe('rediger');
  });

  it('l’élève sans souci termine « Pour aller plus loin » ; sans liste de priorités, rien à fêter', () => {
    expect(priorityJustFinished(open([]).remediation!, {}, 'plus-loin-1', 1)).toBe('plus-loin');
    const libre = open(null).remediation!;
    expect(libre.trie).toBe(false);
    expect(priorityJustFinished(libre, {}, 'plus-loin-1', 1)).toBeNull();
  });
});

describe('ce que l’élève lit en haut de sa séance', () => {
  const page = (progress: Progress, bonus?: Parameters<typeof OpenPage>[0]['bonus'], standalone = true) =>
    renderToStaticMarkup(<OpenPage view={open()} progress={progress} onDone={() => {}} bonus={bonus} standalone={standalone} />);

  it('au départ : le nombre de priorités, pas de points promis', () => {
    const html = page({}, { gagne: 0, jusquau: null, clos: false });
    expect(html).toContain('2 priorités à travailler');
    expect(html).not.toContain('Bonus gagné');
    expect(html).toContain('Chaque priorité terminée te rapporte 0,5 point de bonus sur ce devoir.');
    expect(html).not.toContain('1,5');
    expect(html).not.toContain('moyenne');
  });

  it('une priorité terminée : le décompte, l’anneau plein et le bonus réellement enregistré', () => {
    const html = page(allOrganes, { gagne: 0.5, jusquau: '2027-01-14', clos: false });
    expect(html).toContain('1 priorité sur 2 terminée');
    expect(html).toContain('Bonus gagné : +0,5');
    expect(html).toContain('jusqu’au 14 janvier inclus');
    expect(html).toContain('ee-ring--done');
  });

  it('date limite passée : le bonus est clos, les exercices restent', () => {
    const html = page(allOrganes, { gagne: 0.5, jusquau: '2027-01-14', clos: true });
    expect(html).toContain('Le bonus de ce devoir est clos depuis le 14 janvier');
    expect(html).not.toContain('te rapporte');
    expect(html).toContain('Bonus gagné : +0,5');
    expect(html).toContain('ee-souci-rediger');
  });

  it('bonus fixé par le professeur, ou serveur muet : la page ne parle pas de points', () => {
    for (const html of [page(allOrganes, { gagne: null, jusquau: null, clos: false }), page(allOrganes)]) {
      expect(html).not.toContain('Bonus gagné');
      expect(html).not.toContain('point de bonus');
      expect(html).toContain('Un exercice compte quand il est réussi.');
    }
  });

  it('dans l’espace élève, pas de renvoi vers l’espace élève', () => {
    expect(page({})).toContain('Voir ma note et mon détail');
    expect(page({}, undefined, false)).not.toContain('Voir ma note et mon détail');
  });

  it('écrit les points à la française', () => {
    expect(bonusText(0.5)).toBe('+0,5');
    expect(bonusText(1)).toBe('+1');
    expect(bonusText(1.5)).toBe('+1,5');
  });
});
