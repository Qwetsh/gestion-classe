import { beforeEach, describe, expect, it, vi } from 'vitest';
import { deriveToken } from '../../../../supabase/functions/eval-eleve/logic';

/**
 * QR code personnel de la fiche (PLAN_remediation_qr.md, lot 3) : ce que l'export demande au
 * serveur et lit en base avant de dessiner les fiches. Le serveur est simulé avec la vraie
 * dérivation des jetons (eval-eleve/logic.ts) : même éval, même élève, même génération, même jeton.
 */

const SECRET = 'secret-de-test-assez-long-pour-eval-eleve';
const A = '11111111-1111-4111-8111-111111111111';
const SERIES = '22222222-2222-4222-8222-222222222222';
const S1 = '33333333-3333-4333-8333-333333333331';
const S2 = '33333333-3333-4333-8333-333333333332';
const OTHER = '33333333-3333-4333-8333-333333333339';

const server = vi.hoisted(() => ({
  generation: 1,
  offline: false,
  classStudents: new Set<string>(),
  calls: [] as { action: string; studentIds?: string[]; days?: number }[],
  tables: {} as Record<string, unknown[]>,
}));

vi.mock('../supabase', () => {
  // Constructeur de requête : chaque méthode se renvoie elle-même, `await` rend la table simulée
  const query = (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'gt', 'in', 'or']) q[m] = () => q;
    q.then = (resolve: (v: unknown) => unknown) =>
      Promise.resolve(server.offline ? { data: null, error: new Error('hors ligne') } : { data: server.tables[table] ?? [], error: null }).then(resolve);
    return q;
  };
  return {
    supabase: {
      from: query,
      functions: {
        invoke: async (_name: string, { body }: { body: { action: string; assessmentId: string; studentIds?: string[]; days?: number } }) => {
          server.calls.push({ action: body.action, studentIds: body.studentIds, days: body.days });
          if (server.offline) return { data: null, error: new Error('Failed to send a request to the Edge Function') };
          if (body.action === 'revoke') {
            server.generation += 1;
            return { data: { generation: server.generation }, error: null };
          }
          const ids = (body.studentIds ?? []).filter((id) => server.classStudents.has(id));
          const links = await Promise.all(ids.map(async (studentId) => ({
            studentId,
            token: await deriveToken(SECRET, body.assessmentId, studentId, server.generation),
            expiresAt: '2027-02-01T00:00:00Z',
          })));
          return { data: { generation: server.generation, links }, error: null };
        },
      },
    },
  };
});

import {
  definitionFor,
  evalUrl,
  fetchEvalLinksStatus,
  prepareQr,
  printedPriorities,
  qrNotice,
  revokeEvalLinks,
  type RemediationSetRow,
} from '../correctionQr';

const def = (titles: Record<string, string>, sansSouci?: string) => ({
  v: 1,
  plafond: 3,
  ...(sansSouci ? { sans_souci: sansSouci } : {}),
  soucis: Object.entries(titles).map(([cle, titre]) => ({ cle, titre, competence: 'Exploiter des documents', exercices: [] })),
});

beforeEach(() => {
  server.generation = 1;
  server.offline = false;
  server.classStudents = new Set([S1, S2]);
  server.calls = [];
  server.tables = {};
});

describe('adresse du QR', () => {
  it('met le jeton après le #, jamais dans le chemin', () => {
    expect(evalUrl('AbCdEfGhIjKlMnOpQrSt', 'https://qwetsh.github.io', '/gestion-classe/')).toBe('https://qwetsh.github.io/gestion-classe/e#AbCdEfGhIjKlMnOpQrSt');
  });
  it('tient dans 62 caractères sur le site publié (QR version 4)', () => {
    expect(evalUrl('A'.repeat(20), 'https://qwetsh.github.io', '/gestion-classe/').length).toBeLessThanOrEqual(62);
  });
});

describe('prepareQr', () => {
  const assessment = { id: A, series_id: null };
  const toUrl = (t: string) => evalUrl(t, 'https://qwetsh.github.io', '/gestion-classe/');
  const prepare = (ids: string[], days?: number) => prepareQr(assessment, ids, days, toUrl);

  it('demande les jetons au serveur, avec la durée choisie', async () => {
    const qr = await prepare([S1, S2], 90);
    expect(qr.missing).toBe(0);
    expect(qr.urls.get(S1)).toMatch(/\/e#[A-Za-z0-9_-]{20}$/);
    expect(qr.urls.get(S1)).not.toBe(qr.urls.get(S2));
    expect(server.calls[0]).toEqual({ action: 'links', studentIds: [S1, S2], days: 90 });
  });

  it('réimprimer un seul élève redonne le même QR', async () => {
    const first = await prepare([S1, S2]);
    const again = await prepare([S2]);
    expect(again.urls.get(S2)).toBe(first.urls.get(S2));
  });

  it('après « Couper les liens », un nouvel export donne d’autres QR', async () => {
    const before = await prepare([S1]);
    await revokeEvalLinks(A);
    const after = await prepare([S1]);
    expect(after.urls.get(S1)).not.toBe(before.urls.get(S1));
  });

  it('hors ligne : aucune fiche n’a de QR, et l’export le sait', async () => {
    server.offline = true;
    const qr = await prepare([S1, S2]);
    expect(qr.urls.size).toBe(0);
    expect(qr.missing).toBe(2);
    await expect(revokeEvalLinks(A)).rejects.toThrow();
  });

  it('un élève hors de la classe de l’éval n’a pas de jeton', async () => {
    const qr = await prepare([S1, OTHER]);
    expect(qr.urls.has(OTHER)).toBe(false);
    expect(qr.missing).toBe(1);
  });

  it('demande les jetons par paquets de 200 élèves au plus', async () => {
    const many = Array.from({ length: 250 }, (_, i) => `33333333-3333-4333-8333-${String(i).padStart(12, '0')}`);
    server.classStudents = new Set(many);
    const qr = await prepare(many);
    expect(server.calls.map((c) => c.studentIds?.length)).toEqual([200, 50]);
    expect(qr.urls.size).toBe(250);
  });

  it('lit les priorités envoyées en base', async () => {
    server.tables.remediation_sets = [{ assessment_id: A, series_id: null, subject_version: null, definition: def({ ganglions: 'Les ganglions', anticorps: 'Lire des anticorps' }) }];
    server.tables.remediation_assignments = [{ student_id: S1, soucis: ['anticorps', 'ganglions'] }];
    server.tables.assessment_grades = [{ student_id: S1, subject_version: null }];
    const qr = await prepare([S1, S2]);
    expect(qr.priorites.get(S1)).toEqual(['Lire des anticorps', 'Les ganglions']);
    expect(qr.priorites.has(S2)).toBe(false);
  });
});

describe('fetchEvalLinksStatus', () => {
  it('compte les liens valables et rend la date la plus lointaine', async () => {
    server.tables.assessment_student_links = [{ expires_at: '2027-01-10T00:00:00Z' }, { expires_at: '2027-02-01T00:00:00Z' }];
    expect(await fetchEvalLinksStatus(A)).toEqual({ count: 2, until: '2027-02-01T00:00:00Z' });
  });
  it('aucun lien', async () => {
    expect(await fetchEvalLinksStatus(A)).toEqual({ count: 0, until: null });
  });
});

describe('« Tes priorités »', () => {
  const sets: RemediationSetRow[] = [
    { assessment_id: null, series_id: SERIES, subject_version: null, definition: def({ serie: 'Définition de la série' }) },
    { assessment_id: A, series_id: null, subject_version: null, definition: def({ eval: 'Définition de l’éval' }) },
    { assessment_id: A, series_id: null, subject_version: 'B', definition: def({ versionb: 'Sujet B' }) },
  ];

  it('choisit la définition comme la base : l’éval avant la série, une version avant « toutes »', () => {
    expect(definitionFor(sets, A, 'B')).toBe(sets[2].definition);
    expect(definitionFor(sets, A, 'A')).toBe(sets[1].definition);
    expect(definitionFor(sets.slice(0, 1), A, null)).toBe(sets[0].definition);
    expect(definitionFor([], A, null)).toBeNull();
  });

  it('écrit les titres dans l’ordre, 3 au plus, sans clé inconnue', () => {
    const d = def({ a: 'Un', b: 'Deux', c: 'Trois', d: 'Quatre' });
    const sets1 = [{ assessment_id: A, series_id: null, subject_version: null, definition: d }];
    const out = printedPriorities(A, sets1, [{ student_id: S1, soucis: ['c', 'x', 'a', 'b'] }], new Map());
    expect(out.get(S1)).toEqual(['Trois', 'Un', 'Deux']);
  });

  it('une liste vide reçoit « Pour aller plus loin » ; un élève sans liste n’a pas de ligne', () => {
    const d = def({ a: 'Un', 'plus-loin': 'Pour aller plus loin' }, 'plus-loin');
    const sets1 = [{ assessment_id: A, series_id: null, subject_version: null, definition: d }];
    const out = printedPriorities(A, sets1, [{ student_id: S1, soucis: [] }], new Map());
    expect(out.get(S1)).toEqual(['Pour aller plus loin']);
    expect(out.has(S2)).toBe(false);
  });

  it('sans définition lisible pour sa version de sujet : pas de ligne', () => {
    const sets1 = [{ assessment_id: A, series_id: null, subject_version: 'B', definition: def({ a: 'Un' }) }];
    const out = printedPriorities(A, sets1, [{ student_id: S1, soucis: ['a'] }], new Map([[S1, 'A']]));
    expect(out.size).toBe(0);
  });
});

describe('message au professeur', () => {
  it('ne dit rien quand toutes les fiches ont leur QR', () => {
    expect(qrNotice(0, 25, false)).toBeNull();
  });
  it('dit que le PDF est sorti sans QR quand le serveur ne répond pas', () => {
    expect(qrNotice(25, 25, false)).toMatch(/sans QR code/);
    expect(qrNotice(1, 1, true)).toMatch(/sans QR code/);
  });
  it('compte les fiches sans QR', () => {
    expect(qrNotice(2, 25, false)).toMatch(/^2 fiches sur 25 sans QR code/);
  });
});
