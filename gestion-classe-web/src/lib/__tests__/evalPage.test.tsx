import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// La page du QR (/e#<jeton>, lot 2) ne passe que par la fonction serveur eval-eleve, jamais
// directement par la base : toute autre porte vers la base fait échouer le test.
const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../supabase', () => {
  const forbidden = () => { throw new Error('la page du QR ne doit pas toucher la base'); };
  return { supabase: { functions: { invoke: (...args: unknown[]) => invoke(...args) }, from: forbidden, rpc: forbidden, storage: { from: forbidden } } };
});

import {
  EvalPageError, checkOrder, fetchEvalView, initialOrder, judgeAffirmation, moveItem, paperOnly, parseProgress, progressKey, questionPhrase,
  recordDone, sections, souciIntro, souciProgress, tokenFromHash, type OrdreExercise, type PublicSouci,
} from '../evalPage';
import { evalView } from '../../../../supabase/functions/eval-eleve/logic';
import { OpenPage } from '../../pages/EvalStudent';

const exemple: unknown = JSON.parse(readFileSync(new URL('./fixtures/remediation-exemple.json', import.meta.url), 'utf8'));
const TOKEN = 'Ab3_-Ab3_-Ab3_-Ab3_-';

/** Ce que rend la base pour une page ouverte, par la fonction serveur (la note s'y glisse par erreur). */
const rawOpen = (soucis: string[] | null) => ({
  state: 'open', prenom: 'Lina', grade: 13.5, details: [{ q: 'Q1' }], comment: 'Revoir les organes',
  assessment: { name: 'Évaluation d’essai', date: '2026-12-01' },
  has_correction: true,
  remediation: { definition: exemple, soucis },
});

beforeEach(() => invoke.mockReset());

describe('jeton de l’adresse', () => {
  it('se lit après le #, et un jeton mal formé ne compte pas', () => {
    expect(tokenFromHash(`#${TOKEN}`)).toBe(TOKEN);
    expect(tokenFromHash('')).toBeNull();
    expect(tokenFromHash('#trop-court')).toBeNull();
    expect(tokenFromHash(`#${TOKEN}x`)).toBeNull();
  });
});

describe('lecture par la fonction serveur', () => {
  it('envoie le jeton dans le corps d’un appel à eval-eleve, et rien d’autre', async () => {
    invoke.mockResolvedValue({ data: { state: 'pending' }, error: null });
    expect(await fetchEvalView(TOKEN)).toEqual({ state: 'pending' });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('eval-eleve', { body: { action: 'get', token: TOKEN } });
  });

  it('distingue « pas de connexion » d’une panne du serveur', async () => {
    invoke.mockResolvedValue({ data: null, error: { context: {} } });
    await expect(fetchEvalView(TOKEN)).rejects.toMatchObject({ kind: 'network' });
    invoke.mockResolvedValue({ data: null, error: { context: { status: 500 } } });
    await expect(fetchEvalView(TOKEN)).rejects.toBeInstanceOf(EvalPageError);
  });

  it('lit ce que rend vraiment la fonction serveur : nom de l’éval, priorités et exercices', async () => {
    const serveur = evalView(rawOpen(['absorption']));
    invoke.mockResolvedValue({ data: JSON.parse(JSON.stringify(serveur)), error: null });
    const view = await fetchEvalView(TOKEN);
    expect(view).toEqual(serveur);
    if (view.state !== 'open') throw new Error('page fermée');
    expect(view.evaluation.nom).toBe('Évaluation d’essai');
    expect(view.remediation?.priorites).toEqual(['absorption']);
    expect(view.remediation?.soucis.length).toBeGreaterThan(0);
    expect(view.remediation?.soucis.some((s) => s.exercices.length > 0)).toBe(true);
  });

  it('ne garde jamais la note, même si la réponse la contenait', async () => {
    const serveur = evalView(rawOpen(['absorption']));
    invoke.mockResolvedValue({ data: { ...serveur, grade: 13.5, details: [{ q: 'Q1' }], comment: 'Revoir les organes' }, error: null });
    const view = await fetchEvalView(TOKEN);
    expect(JSON.stringify(view)).not.toMatch(/grade|details|comment|13\.5|Revoir/);
  });

  it('ignore une priorité inconnue et un exercice mal formé venus du serveur', async () => {
    const serveur = evalView(rawOpen(['absorption']));
    if (serveur.state !== 'open' || !serveur.remediation) throw new Error('exemple sans remédiation');
    const [premier, ...autres] = serveur.remediation.soucis;
    const abime = { ...premier, exercices: [...premier.exercices, { id: 'x-1', type: 'qcm', consigne: 'sans choix' }] };
    invoke.mockResolvedValue({ data: { ...serveur, remediation: { ...serveur.remediation, priorites: ['inconnu', 'absorption'], soucis: [abime, ...autres] } }, error: null });
    const view = await fetchEvalView(TOKEN);
    if (view.state !== 'open') throw new Error('page fermée');
    expect(view.remediation?.priorites).toEqual(['absorption']);
    expect(view.remediation?.soucis[0].exercices).toEqual(premier.exercices);
  });
});

describe('mise en page des soucis', () => {
  const view = evalView(rawOpen(['absorption', 'organes']));
  const remediation = view.state === 'open' ? view.remediation! : null;

  it('met les priorités d’abord, dans l’ordre, puis tous les autres', () => {
    const { priorites, autres } = sections(remediation!);
    expect(priorites.map((s) => s.cle)).toEqual(['absorption', 'organes']);
    expect(autres.map((s) => s.cle)).toEqual(['rediger', 'plus-loin']);
  });

  it('écrit l’en-tête d’un souci à partir des questions du barème', () => {
    expect(questionPhrase(['Q7 Infection récente'])).toBe('à la question 7');
    expect(questionPhrase(['Q3 Absorption', 'Q4 Villosités'])).toBe('aux questions 3 et 4');
    expect(questionPhrase(['Q5 Comparer', 'Q6 a Valeurs', 'Q8 Deux réactions'])).toBe('aux questions 5, 6 a et 8');
    expect(questionPhrase(['Q6 b Origine'])).toBe('à la question 6 b');
    expect(questionPhrase(['Synthèse'])).toBeNull();
    expect(questionPhrase(undefined)).toBeNull();

    const organes = remediation!.soucis.find((s) => s.cle === 'organes')!;
    expect(souciIntro(organes)).toBe('Tu as perdu des points à la question 1. Ces exercices t’entraînent à la compétence Restituer mes connaissances : nommer les organes du tube digestif.');
    // Le « pourquoi » de la définition remplace la première phrase
    const absorption = remediation!.soucis.find((s) => s.cle === 'absorption')!;
    expect(souciIntro(absorption)).toMatch(/^Tu as perdu des points aux questions 3 et 4\. Ces exercices/);
    // Pour aller plus loin : pas de question, seulement la compétence
    const plusLoin = remediation!.soucis.find((s) => s.cle === 'plus-loin')!;
    expect(souciIntro(plusLoin)).toBe('Ces exercices t’entraînent à la compétence Exploiter des documents : pour aller plus loin.');
  });

  it('compte les exercices restés sur le livret papier (types du lot 4)', () => {
    const absorption = remediation!.soucis.find((s) => s.cle === 'absorption')!;
    expect(paperOnly(absorption)).toBe(3);
    expect(paperOnly(remediation!.soucis.find((s) => s.cle === 'organes')!)).toBe(0);
  });
});

describe('correction des exercices', () => {
  const ordre: OrdreExercise = { id: 'o-1', type: 'ordre', consigne: 'Ordre', elements: ['A', 'B', 'C', 'D', 'E'], affichage: [2, 0, 4, 1, 3] };

  it('remettre dans l’ordre : départ mélangé, déplacements, vérification place par place', () => {
    expect(initialOrder(ordre)).toEqual([2, 0, 4, 1, 3]);
    // Affichage absent ou faux : un mélange fixe, jamais l'ordre juste
    for (const n of [2, 3, 4, 5, 6]) {
      const order = initialOrder({ ...ordre, elements: Array.from({ length: n }, (_, i) => String(i)), affichage: undefined });
      expect([...order].sort()).toEqual(Array.from({ length: n }, (_, i) => i));
      expect(checkOrder(order).every(Boolean)).toBe(false);
    }
    expect(initialOrder({ ...ordre, affichage: [0, 0, 1, 2, 3] })).not.toEqual([0, 0, 1, 2, 3]);
    expect(moveItem([2, 0, 4, 1, 3], 1, -1)).toEqual([0, 2, 4, 1, 3]);
    expect(moveItem([2, 0, 4, 1, 3], 0, -1)).toEqual([2, 0, 4, 1, 3]);
    expect(checkOrder([0, 1, 3, 2, 4])).toEqual([true, true, false, false, true]);
  });

  it('vrai ou faux : une affirmation fausse demande aussi la bonne correction, et le piège ne suffit pas', () => {
    const vraie = { texte: 'v', vrai: true };
    const fausse = { texte: 'f', vrai: false, corrections: ['Non.', 'Ce qui est juste.'], bonne: 1, piege: 0 };
    expect(judgeAffirmation(vraie, { vrai: null, correction: null })).toBe('unanswered');
    expect(judgeAffirmation(vraie, { vrai: true, correction: null })).toBe('right');
    expect(judgeAffirmation(vraie, { vrai: false, correction: null })).toBe('wrong');
    expect(judgeAffirmation(fausse, { vrai: false, correction: null })).toBe('pending');
    expect(judgeAffirmation(fausse, { vrai: false, correction: 1 })).toBe('right');
    expect(judgeAffirmation(fausse, { vrai: false, correction: 0 })).toBe('trap');
    expect(judgeAffirmation(fausse, { vrai: true, correction: null })).toBe('wrong');
    expect(judgeAffirmation({ texte: 'f', vrai: false }, { vrai: false, correction: null })).toBe('right');
  });
});

describe('ce que l’élève a fait, dans son téléphone', () => {
  it('garde le meilleur score, qui ne baisse jamais ; un modèle est seulement fait', () => {
    let p = recordDone({}, 'organes-1', 0);
    p = recordDone(p, 'organes-1', 1);
    p = recordDone(p, 'organes-1', 0.5);
    p = recordDone(p, 'rediger-1');
    expect(p).toEqual({ 'organes-1': { done: true, best: 1 }, 'rediger-1': { done: true } });
  });

  it('relit le stockage sans se fier à ce qu’il contient', () => {
    expect(parseProgress(null)).toEqual({});
    expect(parseProgress('pas du json')).toEqual({});
    expect(parseProgress('[1]')).toEqual({});
    expect(parseProgress('{"organes-1":{"done":true,"best":0.5},"Mauvais Id":{},"x-2":{"best":7}}'))
      .toEqual({ 'organes-1': { done: true, best: 0.5 }, 'x-2': { done: true } });
  });

  it('range la progression sous une empreinte, jamais sous le jeton', async () => {
    const key = await progressKey(TOKEN);
    expect(key).toMatch(/^gc-eval-progress:[0-9a-f]{24}$/);
    expect(key).not.toContain(TOKEN);
    expect(await progressKey(TOKEN)).toBe(key);
  });

  it('compte les exercices réussis par souci : un exercice raté reste à refaire, un modèle fait compte', () => {
    const souci = { cle: 's', titre: 't', competence: 'c', exercices: [
      { id: 's-1', type: 'qcm' }, { id: 's-2', type: 'modele' }, { id: 's-3', type: 'trous' },
    ] } as PublicSouci;
    expect(souciProgress(souci, { 's-1': { done: true, best: 1 }, 's-3': { done: true } })).toEqual({ done: 1, total: 2 });
    expect(souciProgress(souci, { 's-1': { done: true, best: 0 }, 's-2': { done: true } })).toEqual({ done: 1, total: 2 });
    expect(souciProgress(souci, { 's-1': { done: true } })).toEqual({ done: 0, total: 2 });
    expect(souciProgress(souci, { 's-1': { done: true, best: 1 }, 's-2': { done: true } })).toEqual({ done: 2, total: 2 });
  });
});

describe('la page ouverte', () => {
  const render = (soucis: string[] | null) => {
    const view = evalView(rawOpen(soucis));
    if (view.state !== 'open') throw new Error('page non ouverte');
    return renderToStaticMarkup(<OpenPage view={view} progress={{}} onDone={() => {}} />);
  };

  it('montre le prénom, l’éval, les priorités puis tous les exercices, jamais la note', () => {
    const html = render(['absorption', 'organes']);
    expect(html).toContain('Bonjour Lina');
    expect(html).toContain('Tes priorités');
    expect(html).toContain('Tous les exercices');
    expect(html.indexOf('Expliquer le passage des nutriments')).toBeLessThan(html.indexOf('Nommer les organes'));
    expect(html.indexOf('Nommer les organes')).toBeLessThan(html.indexOf('Rédiger une explication'));
    expect(html).not.toMatch(/13[,.]5|Revoir les organes|difficult/i);
    expect(html).toContain('Voir ma note et mon détail');
  });

  it('sans liste de priorités : tous les exercices, sans tri', () => {
    const html = render(null);
    expect(html).not.toContain('Tes priorités');
    expect(html).toContain('Les exercices');
  });

  it('exercices non ouverts : la page le dit simplement', () => {
    const view = evalView({ ...rawOpen(null), remediation: null });
    if (view.state !== 'open') throw new Error('page non ouverte');
    expect(renderToStaticMarkup(<OpenPage view={view} progress={{}} onDone={() => {}} />)).toContain('Pas d’exercices pour cette évaluation pour l’instant.');
  });
});
