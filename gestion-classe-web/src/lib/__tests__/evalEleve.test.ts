import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DAYS, EVAL_TOKEN, deriveToken, evalView, parseLinksRequest, priorities, publicDefinition, publicExercise, tokenHash,
} from '../../../../supabase/functions/eval-eleve/logic';

// QR code personnel de la fiche de correction (PLAN_remediation_qr.md, lot 1) : ce que calcule la
// fonction serveur eval-eleve et ce qu'elle laisse sortir vers la page du QR.

const SECRET = 'secret-de-test-assez-long-pour-hmac-0123456789';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const S1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const S2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const exemple: unknown = JSON.parse(readFileSync(new URL('./fixtures/remediation-exemple.json', import.meta.url), 'utf8'));

describe('jeton du lien', () => {
  it('fait 20 caractères sûrs dans une adresse, et la réimpression redonne le même', async () => {
    const t = await deriveToken(SECRET, A, S1, 1);
    expect(t).toMatch(EVAL_TOKEN);
    expect(t).toHaveLength(20);
    expect(await deriveToken(SECRET, A, S1, 1)).toBe(t);
    // Majuscules ou minuscules dans l'identifiant : même jeton
    expect(await deriveToken(SECRET, A.toUpperCase(), S1.toUpperCase(), 1)).toBe(t);
  });

  it('change avec l\'élève, l\'éval, la génération et le secret', async () => {
    const base = await deriveToken(SECRET, A, S1, 1);
    const others = await Promise.all([
      deriveToken(SECRET, A, S2, 1),
      deriveToken(SECRET, B, S1, 1),
      deriveToken(SECRET, A, S1, 2),
      deriveToken(`${SECRET}-autre`, A, S1, 1),
    ]);
    expect(new Set([base, ...others]).size).toBe(5);
  });

  it('refuse un secret trop court ou une entrée invalide', async () => {
    await expect(deriveToken('court', A, S1, 1)).rejects.toThrow();
    await expect(deriveToken(SECRET, 'pas-un-uuid', S1, 1)).rejects.toThrow();
    await expect(deriveToken(SECRET, A, S1, 0)).rejects.toThrow();
  });

  it('n\'est gardé en base que par son empreinte SHA-256', async () => {
    expect(await tokenHash('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(await tokenHash(await deriveToken(SECRET, A, S1, 1))).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('demande de liens du professeur', () => {
  it('prend l\'éval, les élèves (tous par défaut) et une durée de 60 jours par défaut', () => {
    expect(parseLinksRequest({ assessmentId: A })).toEqual({ assessmentId: A, studentIds: null, days: DEFAULT_DAYS });
    expect(parseLinksRequest({ assessmentId: A.toUpperCase(), studentIds: [S1, S1, S2], days: 30 }))
      .toEqual({ assessmentId: A, studentIds: [S1, S2], days: 30 });
  });

  it('refuse ce qui est mal formé', () => {
    expect(parseLinksRequest({})).toBeNull();
    expect(parseLinksRequest({ assessmentId: 'x' })).toBeNull();
    expect(parseLinksRequest({ assessmentId: A, studentIds: [] })).toBeNull();
    expect(parseLinksRequest({ assessmentId: A, studentIds: ['x'] })).toBeNull();
    expect(parseLinksRequest({ assessmentId: A, studentIds: S1 })).toBeNull();
    expect(parseLinksRequest({ assessmentId: A, days: 0 })).toBeNull();
    expect(parseLinksRequest({ assessmentId: A, days: 366 })).toBeNull();
    expect(parseLinksRequest({ assessmentId: A, days: 1.5 })).toBeNull();
  });
});

describe('ce qui sort de la définition des exercices', () => {
  const def = publicDefinition(exemple)!;

  it('garde les soucis et les sept types d\'exercices de l\'exemple', () => {
    expect(def.soucis.map((s) => s.cle)).toEqual(['organes', 'absorption', 'rediger', 'plus-loin']);
    expect(def.soucis.flatMap((s) => s.exercices.map((e) => e.type)).sort())
      .toEqual(['construire', 'modele', 'ordre', 'qcm', 'qcm', 'tri', 'trous', 'vrai_faux'].sort());
    expect(def.plafond).toBe(3);
    expect(def.sansSouci).toBe('plus-loin');
  });

  it('ne laisse pas sortir le déclencheur, sauf les libellés de ses questions', () => {
    const absorption = def.soucis.find((s) => s.cle === 'absorption')!;
    expect(absorption.questions).toEqual(['Q3 Absorption', 'Q4 Villosités']);
    expect(absorption.document?.lignes).toEqual([['Lisse', '0,5'], ['Avec villosités', '200']]);
    const text = JSON.stringify(def);
    expect(text).not.toContain('declencheur');
    expect(text).not.toContain('seuil');
    expect(text).not.toContain('livret');
    expect(text).not.toContain('priorite_si_insuffisante');
  });

  it('écarte un champ inconnu, un type inconnu et un exercice mal formé', () => {
    expect(publicExercise({ id: 'x-1', type: 'qcm', consigne: 'Q ?', choix: ['a', 'b'], bonne: 0, eleve: 'Nom Prénom' }))
      .toEqual({ id: 'x-1', type: 'qcm', consigne: 'Q ?', choix: ['a', 'b'], bonne: 0 });
    expect(publicExercise({ id: 'x-2', type: 'dessin', consigne: 'Dessine' })).toBeNull();
    expect(publicExercise({ id: 'x-3', type: 'qcm', consigne: 'Q ?', choix: 'a' })).toBeNull();
    expect(publicExercise({ id: 'X 4', type: 'qcm', consigne: 'Q ?', choix: ['a'], bonne: 0 })).toBeNull();
    expect(publicExercise({ id: 'x-5', type: 'vrai_faux', affirmations: [{ texte: 'a' }] })).toBeNull();
  });

  it('refuse une définition d\'une autre version du format', () => {
    expect(publicDefinition({ v: 2, soucis: [] })).toBeNull();
    expect(publicDefinition(null)).toBeNull();
    expect(publicDefinition({ v: 1, soucis: [{ cle: 'Majuscule', titre: 't', competence: 'c' }] })?.soucis).toEqual([]);
  });
});

describe('priorités de l\'élève', () => {
  const def = publicDefinition(exemple)!;

  it('suit l\'ordre attribué, sans clé inconnue ni doublon, au plus trois', () => {
    expect(priorities(def, ['absorption', 'inconnu', 'organes', 'absorption', 'rediger', 'plus-loin']))
      .toEqual({ priorites: ['absorption', 'organes', 'rediger'], trie: true });
  });

  it('donne « Pour aller plus loin » à une liste vide : tout élève reçoit quelque chose', () => {
    expect(priorities(def, [])).toEqual({ priorites: ['plus-loin'], trie: true });
  });

  it('sans liste du tout : pas de priorités, tous les exercices sans tri', () => {
    expect(priorities(def, null)).toEqual({ priorites: [], trie: false });
  });

  it('respecte un plafond plus bas', () => {
    const two = publicDefinition({ ...(exemple as Record<string, unknown>), plafond: 2 })!;
    expect(priorities(two, ['organes', 'absorption', 'rediger']).priorites).toEqual(['organes', 'absorption']);
  });
});

describe('réponse de la page du QR', () => {
  it('tout ce qui n\'est pas attendu devient « plus valable »', () => {
    for (const raw of [null, undefined, 'x', 3, [], {}, { state: 'autre' }, { state: 'expired', name: 'fuite' }]) {
      expect(evalView(raw)).toEqual({ state: 'expired' });
    }
    expect(evalView({ state: 'pending', prenom: 'Lina' })).toEqual({ state: 'pending' });
  });

  it('ne transmet jamais la note, même si la base la rendait par erreur', () => {
    const view = evalView({
      state: 'open', prenom: ' Lina ', grade: 4.5, details: [{ q: 1 }], comment: 'Revoir',
      assessment: { name: 'Évaluation d\'essai', date: '2026-12-01', grade: 4.5 },
      has_correction: true,
      remediation: { definition: exemple, soucis: ['organes'] },
    });
    expect(view.state).toBe('open');
    const text = JSON.stringify(view);
    expect(text).not.toMatch(/grade|details|comment|4\.5|Revoir/);
    if (view.state !== 'open') return;
    expect(view.prenom).toBe('Lina');
    expect(view.evaluation).toEqual({ nom: 'Évaluation d\'essai', date: '2026-12-01' });
    expect(view.correction).toBe(true);
    expect(view.remediation?.priorites).toEqual(['organes']);
  });

  it('exercices fermés ou définition illisible : pas de remédiation, la page reste ouverte', () => {
    const closed = evalView({ state: 'open', prenom: 'Lina', assessment: { name: 'E', date: null }, has_correction: false, remediation: null });
    expect(closed).toEqual({ state: 'open', prenom: 'Lina', evaluation: { nom: 'E', date: null }, correction: false, remediation: null });
    const broken = evalView({ state: 'open', prenom: 'Lina', assessment: { name: 'E' }, remediation: { definition: { v: 9 }, soucis: null } });
    expect(broken.state === 'open' && broken.remediation).toBeNull();
  });
});
