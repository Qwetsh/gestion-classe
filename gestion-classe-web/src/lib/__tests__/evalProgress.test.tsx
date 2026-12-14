import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// Exercices terminés sur la page du QR, envoyés au serveur (appel "progress") pour le professeur.
// La page ne passe que par la fonction serveur : toute autre porte vers la base fait échouer le test.
const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../supabase', () => {
  const forbidden = () => { throw new Error('la page du QR ne doit pas toucher la base'); };
  return { supabase: { functions: { invoke: (...args: unknown[]) => invoke(...args) }, from: forbidden, rpc: forbidden, storage: { from: forbidden } } };
});

import { EvalPageError, mergeServerDone, sendEvalProgress, unsentItems } from '../evalPage';
import {
  MAX_PROGRESS_ITEMS, bestScore, evalView, knownExercises, parseEvalView, parseProgressItems,
} from '../../../../supabase/functions/eval-eleve/logic';
import { OpenPage } from '../../pages/EvalStudent';

const exemple: unknown = JSON.parse(readFileSync(new URL('./fixtures/remediation-exemple.json', import.meta.url), 'utf8'));
const TOKEN = 'Ab3_-Ab3_-Ab3_-Ab3_-';
const open = () => evalView({
  state: 'open', prenom: 'Lina', assessment: { name: 'Éval', date: null }, has_correction: false,
  remediation: { definition: exemple, soucis: ['organes'] },
});

beforeEach(() => invoke.mockReset());

describe('ce que le serveur accepte (parseProgressItems)', () => {
  const known = new Set(['organes-1', 'organes-2', 'rediger-1']);

  it('garde le fait et le score, sans doublon, en gardant le meilleur score', () => {
    expect(parseProgressItems([{ id: 'organes-1', score: 0.5 }, { id: 'organes-1', score: 1 }, { id: 'rediger-1' }], known))
      .toEqual([{ id: 'organes-1', score: 1 }, { id: 'rediger-1', score: null }]);
  });

  it('ignore un exercice inconnu de la page, refuse un envoi mal formé', () => {
    expect(parseProgressItems([{ id: 'autre-1', score: 1 }], known)).toEqual([]);
    expect(parseProgressItems([], known)).toBeNull();
    expect(parseProgressItems('organes-1', known)).toBeNull();
    expect(parseProgressItems([{ id: 'Organes 1' }], known)).toBeNull();
    expect(parseProgressItems([{ id: 'organes-1', score: 2 }], known)).toBeNull();
    expect(parseProgressItems([{ id: 'organes-1', score: '1' }], known)).toBeNull();
    expect(parseProgressItems(Array.from({ length: MAX_PROGRESS_ITEMS + 1 }, () => ({ id: 'organes-1' })), known)).toBeNull();
  });

  it('le meilleur score ne baisse jamais ; un modèle reste sans score', () => {
    expect(bestScore(0.8, 0.4)).toBe(0.8);
    expect(bestScore(null, 0.4)).toBe(0.4);
    expect(bestScore(0.4, null)).toBe(0.4);
    expect(bestScore(null, null)).toBeNull();
  });

  it('les exercices connus sont ceux de la page, priorités ou non', () => {
    const view = open();
    if (view.state !== 'open') throw new Error('page fermée');
    expect([...knownExercises(view.remediation)].sort()).toEqual(
      ['absorption-1', 'absorption-2', 'absorption-3', 'organes-1', 'organes-2', 'organes-3', 'plus-loin-1', 'rediger-1'],
    );
  });
});

describe('ce que la page lit et envoie', () => {
  it('lit les exercices faits rendus par "get", réduits à ceux de la page', () => {
    const served = JSON.parse(JSON.stringify({ ...open(), faits: ['organes-1', 'inconnu-1', 'organes-1', 3] }));
    const view = parseEvalView(served);
    expect(view.state === 'open' && view.faits).toEqual(['organes-1']);
    expect('reussis' in view).toBe(false);
    const won = parseEvalView(JSON.parse(JSON.stringify({ ...open(), faits: ['organes-1', 'organes-2'], reussis: ['organes-2', 'inconnu-1'] })));
    expect(won.state === 'open' && won.reussis).toEqual(['organes-2']);
    // Sans liste du serveur (pas d'exercices), pas de champ
    expect('faits' in parseEvalView(JSON.parse(JSON.stringify(open())))).toBe(false);
  });

  it('envoie le jeton et les exercices dans le corps de l’appel "progress"', async () => {
    invoke.mockResolvedValue({ data: { state: 'open', faits: ['organes-1', 'organes-2', 'Mal formé'] }, error: null });
    expect(await sendEvalProgress(TOKEN, [{ id: 'organes-2', score: 1 }])).toEqual({ faits: ['organes-1', 'organes-2'], reussis: [] });
    expect(invoke).toHaveBeenCalledWith('eval-eleve', { body: { action: 'progress', token: TOKEN, items: [{ id: 'organes-2', score: 1 }] } });
  });

  it('page refermée : plus rien à envoyer ; sans réseau : erreur « network »', async () => {
    invoke.mockResolvedValue({ data: { state: 'pending' }, error: null });
    expect(await sendEvalProgress(TOKEN, [{ id: 'organes-1' }])).toBeNull();
    invoke.mockResolvedValue({ data: null, error: { context: {} } });
    await expect(sendEvalProgress(TOKEN, [{ id: 'organes-1' }])).rejects.toMatchObject({ kind: 'network' });
    invoke.mockResolvedValue({ data: null, error: { context: { status: 500 } } });
    await expect(sendEvalProgress(TOKEN, [{ id: 'organes-1' }])).rejects.toBeInstanceOf(EvalPageError);
  });

  it('rattrape : ce que le serveur sait rejoint le téléphone, ce que le téléphone a de plus repart', () => {
    const local = { 'organes-1': { done: true as const, best: 0.5 }, 'rediger-1': { done: true as const }, 'retire-1': { done: true as const } };
    expect(mergeServerDone(local, ['organes-1', 'organes-2'])).toEqual({ ...local, 'organes-2': { done: true } });
    expect(mergeServerDone(local, ['organes-1'])).toBe(local);
    const known = new Set(['organes-1', 'organes-2', 'rediger-1']);
    expect(unsentItems(local, new Set(['organes-1']), known)).toEqual([{ id: 'rediger-1' }]);
    expect(unsentItems(local, new Set(), known)).toEqual([{ id: 'organes-1', score: 0.5 }, { id: 'rediger-1' }]);
  });

  it('rattrape aussi la réussite : celle du serveur rejoint le téléphone, celle du téléphone repart', () => {
    const local = { 'organes-1': { done: true as const, best: 0.5 }, 'organes-2': { done: true as const, best: 1 }, 'rediger-1': { done: true as const } };
    // Réussi sur un autre téléphone : le score du téléphone monte à 1 ; ce qui est déjà à jour ne bouge pas
    expect(mergeServerDone(local, ['organes-1', 'organes-2'], ['organes-1'])).toEqual({ ...local, 'organes-1': { done: true, best: 1 } });
    expect(mergeServerDone(local, ['organes-2'], ['organes-2'])).toBe(local);
    expect(mergeServerDone({}, ['organes-1'], ['organes-1'])).toEqual({ 'organes-1': { done: true, best: 1 } });
    // Essayé puis réussi sans réseau : le serveur le sait fait, pas réussi, donc le score repart
    const known = new Set(['organes-1', 'organes-2', 'rediger-1']);
    const faits = new Set(['organes-1', 'organes-2', 'rediger-1']);
    expect(unsentItems(local, faits, known, new Set())).toEqual([{ id: 'organes-2', score: 1 }]);
    expect(unsentItems(local, faits, known, new Set(['organes-2']))).toEqual([]);
  });
});

describe('ce que l’élève lit', () => {
  it('sait que son professeur voit les exercices terminés, et quand l’envoi a échoué', () => {
    const view = open();
    if (view.state !== 'open') throw new Error('page fermée');
    const html = renderToStaticMarkup(<OpenPage view={view} progress={{}} onDone={() => {}} />);
    expect(html).toContain('Ton professeur voit les exercices que tu termines ici, pas tes réponses.');
    expect(html).not.toContain('reste dans ton téléphone');
    expect(html).not.toContain('Pas de connexion');
    expect(renderToStaticMarkup(<OpenPage view={view} progress={{}} onDone={() => {}} unsent />)).toContain('n’ont pas encore été envoyés à ton professeur');
  });
});
