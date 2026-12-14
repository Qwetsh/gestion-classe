/**
 * QR code personnel de la fiche de correction (PLAN_remediation_qr.md, lot 3) : ce qu'il faut,
 * avant de dessiner le PDF, pour mettre sur la fiche de chaque élève son QR et la ligne
 * « Tes priorités ».
 *
 *  - Les jetons sont créés par la fonction serveur eval-eleve (action `links`) : dérivés d'un
 *    secret, ils ne sont jamais calculés ici, et la base n'en garde que l'empreinte. Réimprimer
 *    redonne le même jeton (même éval, même élève, même génération) ; « Couper les liens »
 *    (action `revoke`) change la génération, et tous les QR déjà imprimés meurent.
 *  - Le jeton va après le # de l'adresse (`/e#<jeton>`) : il n'est jamais envoyé dans une adresse.
 *  - Les priorités viennent de remediation_sets et remediation_assignments (migration 108), lues
 *    avec les droits du professeur. Sans liste pour un élève, pas de ligne.
 *  - En cas d'échec (hors ligne), la fiche sort sans QR : l'appelant le dit au professeur.
 */
import { supabase } from './supabase';
import {
  DEFAULT_DAYS,
  EVAL_TOKEN,
  priorities,
  publicDefinition,
} from '../../../supabase/functions/eval-eleve/logic';

export { DEFAULT_DAYS };

/** Durées proposées dans la fenêtre d'export (jours). */
export const LINK_DAYS = [30, 60, 90, 180, 365] as const;

/** Adresse que porte le QR : la page `/e`, le jeton après le #. */
export function evalUrl(token: string, origin: string = window.location.origin, base: string = import.meta.env.BASE_URL): string {
  return `${origin}${base.replace(/\/$/, '')}/e#${token}`;
}

export class EvalLinksError extends Error {}

/**
 * Jetons des élèves pour l'éval (créés ou redonnés par le serveur). L'expiration est repoussée
 * à `days` jours s'il le faut, jamais avancée. Lève EvalLinksError si le serveur ne répond pas.
 */
export async function fetchEvalLinks(assessmentId: string, studentIds: string[], days: number = DEFAULT_DAYS): Promise<Map<string, string>> {
  const tokens = new Map<string, string>();
  // Le serveur accepte 200 élèves par appel
  for (let i = 0; i < studentIds.length; i += 200) {
    const { data, error } = await supabase.functions.invoke<{ links?: { studentId?: unknown; token?: unknown }[] }>('eval-eleve', {
      body: { action: 'links', assessmentId, studentIds: studentIds.slice(i, i + 200), days },
    });
    if (error || !data || !Array.isArray(data.links)) throw new EvalLinksError('Liens non créés');
    for (const l of data.links) {
      if (typeof l.studentId === 'string' && typeof l.token === 'string' && EVAL_TOKEN.test(l.token)) tokens.set(l.studentId, l.token);
    }
  }
  return tokens;
}

/** « Couper les liens » de l'éval : tous les QR déjà imprimés répondent « plus valable ». */
export async function revokeEvalLinks(assessmentId: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke<{ generation?: unknown }>('eval-eleve', {
    body: { action: 'revoke', assessmentId },
  });
  if (error || typeof data?.generation !== 'number') throw new EvalLinksError('Liens non coupés');
}

/** Liens encore valables de l'éval : combien, et jusqu'à quand au plus tard. */
export async function fetchEvalLinksStatus(assessmentId: string): Promise<{ count: number; until: string | null }> {
  const { data, error } = await supabase
    .from('assessment_student_links')
    .select('expires_at')
    .eq('assessment_id', assessmentId)
    .gt('expires_at', new Date().toISOString());
  if (error) throw error;
  const rows = data ?? [];
  const until = rows.reduce<string | null>((max, r) => (max === null || r.expires_at > max ? r.expires_at : max), null);
  return { count: rows.length, until };
}

// ---------------------------------------------------------------------------------------------
// « Tes priorités »
// ---------------------------------------------------------------------------------------------

export interface RemediationSetRow {
  assessment_id: string | null;
  series_id: string | null;
  subject_version: string | null;
  definition: unknown;
}

/**
 * La définition qui s'applique à un élève, comme la fonction de la base (_eval_link_get) : celle
 * de l'éval l'emporte sur celle de sa série, une version de sujet précise sur « toutes versions ».
 */
export function definitionFor(sets: readonly RemediationSetRow[], assessmentId: string, subjectVersion: string | null): unknown {
  const usable = sets.filter((s) => s.subject_version === null || s.subject_version === subjectVersion);
  const rank = (s: RemediationSetRow) => (s.assessment_id === assessmentId ? 2 : 0) + (s.subject_version !== null ? 1 : 0);
  return [...usable].sort((a, b) => rank(b) - rank(a))[0]?.definition ?? null;
}

/**
 * Titres des priorités imprimées pour chaque élève, dans l'ordre. Un élève sans liste n'a pas de
 * ligne ; une liste vide reçoit « Pour aller plus loin » si la définition en a un (tout élève reçoit
 * quelque chose : le QR ne désigne personne).
 */
export function printedPriorities(
  assessmentId: string,
  sets: readonly RemediationSetRow[],
  assignments: readonly { student_id: string; soucis: string[] }[],
  versions: ReadonlyMap<string, string | null>,
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const a of assignments) {
    const def = publicDefinition(definitionFor(sets, assessmentId, versions.get(a.student_id) ?? null));
    if (!def) continue;
    const titles = new Map(def.soucis.map((s) => [s.cle, s.titre]));
    const list = priorities(def, a.soucis).priorites.map((k) => titles.get(k)).filter((t): t is string => !!t);
    if (list.length > 0) out.set(a.student_id, list);
  }
  return out;
}

/** Les définitions de remédiation qui peuvent s'appliquer à l'éval : la sienne et celles de sa série. */
export async function fetchRemediationSets(assessment: { id: string; series_id: string | null }): Promise<RemediationSetRow[]> {
  const owner = assessment.series_id
    ? `assessment_id.eq.${assessment.id},series_id.eq.${assessment.series_id}`
    : `assessment_id.eq.${assessment.id}`;
  const setsRes = await supabase.from('remediation_sets').select('assessment_id, series_id, subject_version, definition').or(owner);
  if (setsRes.error) throw setsRes.error;
  return setsRes.data ?? [];
}

/** Priorités de remédiation des élèves pour l'éval, lues en base (vide si rien n'a été envoyé). */
export async function fetchPrintedPriorities(
  assessment: { id: string; series_id: string | null },
  studentIds: string[],
): Promise<Map<string, string[]>> {
  if (studentIds.length === 0) return new Map();
  const sets = await fetchRemediationSets(assessment);
  if (sets.length === 0) return new Map();

  const [assignRes, gradesRes] = await Promise.all([
    supabase.from('remediation_assignments').select('student_id, soucis').eq('assessment_id', assessment.id).in('student_id', studentIds),
    supabase.from('assessment_grades').select('student_id, subject_version').eq('assessment_id', assessment.id).in('student_id', studentIds),
  ]);
  if (assignRes.error) throw assignRes.error;
  if (gradesRes.error) throw gradesRes.error;
  const versions = new Map((gradesRes.data ?? []).map((g) => [g.student_id, g.subject_version]));
  return printedPriorities(assessment.id, sets, assignRes.data ?? [], versions);
}

// ---------------------------------------------------------------------------------------------
// Ce que l'export met sur les fiches
// ---------------------------------------------------------------------------------------------

export interface QrAttachment {
  /** Adresse du QR de chaque élève (absente si le jeton n'a pas pu être créé). */
  urls: Map<string, string>;
  priorites: Map<string, string[]>;
  /** Fiches qui sortent sans QR (jetons non créés : hors ligne, élève changé de classe). */
  missing: number;
}

/** Jetons et priorités pour les élèves de l'export ; jamais d'exception : un échec sort sans QR. */
export async function prepareQr(
  assessment: { id: string; series_id: string | null },
  studentIds: string[],
  days: number = DEFAULT_DAYS,
  toUrl: (token: string) => string = (token) => evalUrl(token),
): Promise<QrAttachment> {
  const [links, prios] = await Promise.allSettled([
    fetchEvalLinks(assessment.id, studentIds, days),
    fetchPrintedPriorities(assessment, studentIds),
  ]);
  const urls = new Map<string, string>();
  if (links.status === 'fulfilled') for (const [id, token] of links.value) urls.set(id, toUrl(token));
  return {
    urls,
    priorites: prios.status === 'fulfilled' ? prios.value : new Map(),
    missing: studentIds.filter((id) => !urls.has(id)).length,
  };
}

/**
 * Ce que l'export dit au professeur quand des fiches sortent sans QR (null si toutes l'ont).
 * `unchecked` : la réimpression n'a pas pu vérifier si l'éval a des QR.
 */
export function qrNotice(missing: number, total: number, unchecked: boolean): string | null {
  if (unchecked) return 'Fiche téléchargée sans QR code : impossible de vérifier les liens de cette éval (pas de connexion ?). Réimprime-la une fois en ligne.';
  if (missing <= 0) return null;
  if (missing >= total) {
    return `PDF téléchargé sans QR code : les liens n’ont pas pu être créés (pas de connexion ?). Réessaie une fois en ligne.`;
  }
  return `${missing} fiche${missing > 1 ? 's' : ''} sur ${total} sans QR code : élève${missing > 1 ? 's' : ''} absent${missing > 1 ? 's' : ''} de la classe de l’éval.`;
}
