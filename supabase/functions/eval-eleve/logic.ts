/**
 * QR code personnel de la fiche de correction (PLAN_remediation_qr.md, lot 1) : ce que la fonction
 * serveur eval-eleve calcule et ce qu'elle a le droit de rendre. Fonctions pures, sans dépendance,
 * Web Crypto seulement : lues par Deno et par les tests du site (src/lib/__tests__/evalEleve.test.ts).
 *
 *  - Le jeton (20 caractères base64url, 120 bits) est dérivé par HMAC-SHA256 d'un secret du serveur,
 *    de l'éval, de l'élève et de la génération des liens : la réimpression redonne le même QR, et
 *    « Couper les liens » (nouvelle génération) les change tous. La base n'en garde que l'empreinte.
 *  - La page du QR ne reçoit jamais la note ni le détail par question. Des exercices, seuls les champs
 *    connus de chaque type sortent (formats.md du Correcteur, rubrique remediation.json) ; le
 *    déclencheur, qui sert à attribuer les soucis, reste sur le serveur, sauf les libellés de ses
 *    questions (« Tu as perdu des points à la question 7 »).
 */

/** Jeton du lien, tel qu'il est placé après le # de l'adresse. */
export const EVAL_TOKEN = /^[A-Za-z0-9_-]{20}$/;
export const TOKEN_LENGTH = 20;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/** Durée de vie d'un lien : 60 jours par défaut, de 1 à 365. */
export const DEFAULT_DAYS = 60;
export const MAX_DAYS = 365;
/** Le secret doit être assez long pour que le jeton ne se devine pas. */
export const MIN_SECRET_LENGTH = 32;

const enc = new TextEncoder();

function base64url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Jeton d'un élève pour une éval et une génération. Même entrée, même jeton. */
export async function deriveToken(secret: string, assessmentId: string, studentId: string, generation: number): Promise<string> {
  if (secret.length < MIN_SECRET_LENGTH) throw new Error('eval-eleve: secret trop court');
  if (!isUuid(assessmentId) || !isUuid(studentId) || !Number.isInteger(generation) || generation < 1) {
    throw new Error('eval-eleve: entrée invalide');
  }
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const message = `eval-eleve|v1|${assessmentId.toLowerCase()}|${studentId.toLowerCase()}|${generation}`;
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
  return base64url(mac).slice(0, TOKEN_LENGTH);
}

/** Empreinte gardée en base (SHA-256, hexadécimal). */
export async function tokenHash(token: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(token)));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

// ---------------------------------------------------------------------------------------------
// Demandes
// ---------------------------------------------------------------------------------------------

export interface LinksRequest { assessmentId: string; studentIds: string[] | null; days: number }

/** Demande de liens d'un professeur : éval, élèves (tous si absent), durée. Null si mal formée. */
export function parseLinksRequest(body: Record<string, unknown>): LinksRequest | null {
  if (!isUuid(body.assessmentId)) return null;
  let studentIds: string[] | null = null;
  if (body.studentIds !== undefined && body.studentIds !== null) {
    if (!Array.isArray(body.studentIds) || body.studentIds.length === 0 || body.studentIds.length > 200) return null;
    if (!body.studentIds.every(isUuid)) return null;
    studentIds = [...new Set(body.studentIds.map((s) => s.toLowerCase()))];
  }
  let days = DEFAULT_DAYS;
  if (body.days !== undefined && body.days !== null) {
    if (typeof body.days !== 'number' || !Number.isInteger(body.days) || body.days < 1 || body.days > MAX_DAYS) return null;
    days = body.days;
  }
  return { assessmentId: body.assessmentId.toLowerCase(), studentIds, days };
}

/** Code de l'élève (6 chiffres), tel qu'il le tape dans son espace. */
export const STUDENT_CODE = /^\d{6}$/;

export interface CodeRequest { code: string; studentId: string | null; assessmentId: string | null }

/**
 * Appel venu de l'espace élève : le code déjà tapé, la fiche choisie (un même code peut mener à
 * plusieurs professeurs) et, pour ouvrir une séance, l'éval. Null si mal formé.
 */
export function parseCodeRequest(body: Record<string, unknown>): CodeRequest | null {
  if (typeof body.code !== 'string' || !STUDENT_CODE.test(body.code)) return null;
  const optional = (v: unknown): string | null | undefined => (v === undefined || v === null ? null : isUuid(v) ? v.toLowerCase() : undefined);
  const studentId = optional(body.studentId);
  const assessmentId = optional(body.assessmentId);
  if (studentId === undefined || assessmentId === undefined) return null;
  return { code: body.code, studentId, assessmentId };
}

// ---------------------------------------------------------------------------------------------
// Ce qui sort vers la page du QR
// ---------------------------------------------------------------------------------------------

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const int = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : undefined);
const strs = (v: unknown): string[] | undefined => (Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : undefined);
const ints = (v: unknown): number[] | undefined => (Array.isArray(v) && v.every((x) => int(x) !== undefined) ? (v as number[]) : undefined);

/** Garde les champs présents et bien typés ; un champ obligatoire absent fait tomber l'objet. */
function pick(src: Record<string, unknown>, required: Record<string, (v: unknown) => unknown>, optional: Record<string, (v: unknown) => unknown> = {}): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  for (const [k, f] of Object.entries(required)) {
    const v = f(src[k]);
    if (v === undefined) return null;
    out[k] = v;
  }
  for (const [k, f] of Object.entries(optional)) {
    const v = f(src[k]);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

const EXERCISE_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;
const SOUCI_KEY = /^[a-z0-9][a-z0-9-]{0,39}$/;

const affirmation = (v: unknown) => (isRecord(v) && typeof v.vrai === 'boolean'
  ? pick(v, { texte: str, vrai: (x) => x }, { corrections: strs, bonne: int, piege: int, explication: str }) ?? undefined
  : undefined);
const affirmations = (v: unknown) => {
  if (!Array.isArray(v) || v.length === 0) return undefined;
  const out = v.map(affirmation);
  return out.every((a) => a !== undefined) ? out : undefined;
};
const triElements = (v: unknown) => (Array.isArray(v) && v.length > 0
  && v.every((e) => Array.isArray(e) && e.length === 2 && typeof e[0] === 'string' && int(e[1]) !== undefined)
  ? v : undefined);

/** Les champs de chaque type d'exercice (formats.md, rubrique remediation.json). */
const EXERCISE_FIELDS: Record<string, { required: Record<string, (v: unknown) => unknown>; optional?: Record<string, (v: unknown) => unknown> }> = {
  qcm: { required: { consigne: str, choix: strs, bonne: int }, optional: { explication: str } },
  vrai_faux: { required: { affirmations }, optional: { consigne: str, explication: str } },
  ordre: { required: { consigne: str, elements: strs }, optional: { affichage: ints, explication: str } },
  trous: { required: { consigne: str, texte: str, banque: strs, reponses: strs }, optional: { explication: str } },
  tri: { required: { consigne: str, colonnes: strs, elements: triElements }, optional: { explication: str } },
  construire: { required: { consigne: str, valeur: strs, reference: strs, mot: strs, bonne: ints, phrase: str }, optional: { explication: str } },
  modele: { required: { consigne: str, modele: str, points: strs } },
};

export type PublicExercise = { id: string; type: string } & Record<string, unknown>;

/** Un exercice tel qu'il sort, ou null s'il est d'un type inconnu ou mal formé. */
export function publicExercise(v: unknown): PublicExercise | null {
  if (!isRecord(v) || typeof v.id !== 'string' || !EXERCISE_ID.test(v.id) || typeof v.type !== 'string') return null;
  const fields = EXERCISE_FIELDS[v.type];
  if (!fields) return null;
  const body = pick(v, fields.required, fields.optional);
  return body ? { id: v.id, type: v.type, ...body } : null;
}

const documentTable = (v: unknown) => (isRecord(v)
  ? pick(v, {}, {
      titre: str,
      entetes: strs,
      lignes: (x) => (Array.isArray(x) && x.every((l) => strs(l) !== undefined) ? x : undefined),
      parts: ints,
      note: str,
    }) ?? undefined
  : undefined);

export interface PublicSouci {
  cle: string;
  titre: string;
  competence: string;
  numero?: number;
  rappel?: string;
  pourquoi?: string;
  /** Libellés des questions du barème qui déclenchent ce souci (« Q7 Infection récente… »). */
  questions?: string[];
  document?: Record<string, unknown>;
  exercices: PublicExercise[];
}

export interface PublicDefinition { soucis: PublicSouci[]; plafond: number; sansSouci: string | null }

/** La définition (remediation.json, v 1) réduite à ce que l'élève peut voir. Null si illisible. */
export function publicDefinition(def: unknown): PublicDefinition | null {
  if (!isRecord(def) || def.v !== 1 || !Array.isArray(def.soucis)) return null;
  const soucis: PublicSouci[] = [];
  const seen = new Set<string>();
  for (const raw of def.soucis) {
    if (!isRecord(raw) || typeof raw.cle !== 'string' || !SOUCI_KEY.test(raw.cle) || seen.has(raw.cle)) continue;
    const head = pick(raw, { cle: str, titre: str, competence: str }, { numero: int, rappel: str, pourquoi: str });
    if (!head) continue;
    const exercices = Array.isArray(raw.exercices) ? raw.exercices.map(publicExercise).filter((e): e is PublicExercise => e !== null) : [];
    const souci = { ...head, exercices } as unknown as PublicSouci;
    const questions = isRecord(raw.declencheur) ? strs(raw.declencheur.questions) : undefined;
    if (questions && questions.length > 0) souci.questions = questions;
    const document = documentTable(raw.document);
    if (document && Object.keys(document).length > 0) souci.document = document;
    seen.add(raw.cle);
    soucis.push(souci);
  }
  const plafond = int(def.plafond) !== undefined ? Math.min(3, Math.max(1, def.plafond as number)) : 3;
  const sansSouci = typeof def.sans_souci === 'string' && seen.has(def.sans_souci) ? def.sans_souci : null;
  return { soucis, plafond, sansSouci };
}

/**
 * Les priorités d'un élève, dans l'ordre : ses clés connues de la définition, sans doublon, au plus
 * `plafond`. Une liste vide reçoit le souci « sans souci » (Pour aller plus loin) : tout élève reçoit
 * quelque chose, le QR ne désigne personne. Pas de liste du tout (copie corrigée hors Correcteur,
 * rattrapage) : pas de priorités, tous les exercices sans tri.
 */
export function priorities(def: PublicDefinition, assigned: readonly string[] | null): { priorites: string[]; trie: boolean } {
  if (assigned === null) return { priorites: [], trie: false };
  const known = new Set(def.soucis.map((s) => s.cle));
  const list = [...new Set(assigned.filter((k) => known.has(k)))].slice(0, def.plafond);
  if (list.length === 0 && def.sansSouci) list.push(def.sansSouci);
  return { priorites: list, trie: true };
}

// ---------------------------------------------------------------------------------------------
// Bonus d'entraînement (demande de Thomas, 14/12/2026)
// ---------------------------------------------------------------------------------------------

/** Les types d'exercices que la page du QR sait faire faire (lot 2) ; les autres restent sur le livret. */
export const PAGE_TYPES = new Set(['qcm', 'vrai_faux', 'ordre', 'modele']);
export const isPageExercise = (e: PublicExercise): boolean => PAGE_TYPES.has(e.type);

export const BONUS_PER_PRIORITY = 0.5;
export const BONUS_MAX = 1.5;

/** Exercices faits d'un élève : meilleur score de 0 à 1, ou null pour un exercice sans score (modèle). */
export type DoneScores = ReadonlyMap<string, number | null>;

/**
 * Un exercice compte quand il est réussi (décision de Thomas, 14/12/2026, après relecture : « fait
 * quel que soit le score » se gagnait en cliquant au hasard). Réussi : tout juste, en autant
 * d'essais qu'il faut (le meilleur score ne baisse jamais). Un modèle n'a pas de score : il compte
 * dès que l'élève a comparé sa réponse. `best` absent : exercice pas encore fait.
 */
export const isSucceeded = (e: PublicExercise, best: number | null | undefined): boolean =>
  best !== undefined && (e.type === 'modele' || (best !== null && best >= 1));

/** Les exercices réussis parmi ceux de la page, dans l'ordre de la définition. */
export function succeededExercises(soucis: readonly PublicSouci[], done: DoneScores): string[] {
  const out = new Set<string>();
  for (const s of soucis) for (const e of s.exercices) if (isPageExercise(e) && isSucceeded(e, done.get(e.id))) out.add(e.id);
  return [...out];
}

/**
 * Les priorités terminées : celles dont tous les exercices faisables sur la page sont réussis
 * (`isSucceeded`). Une priorité sans exercice faisable sur la page ne peut pas l'être. Seules les
 * priorités de l'élève comptent : les autres exercices restent ouverts, sans bonus.
 */
export function finishedPriorities(soucis: readonly PublicSouci[], priorites: readonly string[], done: DoneScores): string[] {
  const byKey = new Map(soucis.map((s) => [s.cle, s]));
  return priorites.filter((k) => {
    const page = byKey.get(k)?.exercices.filter(isPageExercise) ?? [];
    return page.length > 0 && page.every((e) => isSucceeded(e, done.get(e.id)));
  });
}

/** Points de bonus : 0,5 par priorité terminée, 1,5 au plus. */
export const trainingPoints = (finished: number): number => Math.min(BONUS_MAX, finished * BONUS_PER_PRIORITY);

/** Ce que la page sait du bonus de l'élève : ce qui est réellement enregistré, jamais une promesse. */
export interface BonusInfo {
  /** Points enregistrés pour ses exercices ; null si le professeur a fixé le bonus lui-même. */
  gagne: number | null;
  /** Dernier jour pour gagner du bonus (AAAA-MM-JJ) ; null : pas de date limite. */
  jusquau: string | null;
  /** La date limite est passée : le bonus ne bouge plus, les exercices restent ouverts. */
  clos: boolean;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Une date limite (AAAA-MM-JJ) telle qu'elle est en base, ou null. */
export const bonusUntil = (v: unknown): string | null => (typeof v === 'string' && ISO_DATE.test(v) ? v : null);
/** Le bonus est clos le lendemain de la date limite (`today` : AAAA-MM-JJ, heure de Paris). */
export const bonusClosed = (until: string | null, today: string): boolean => until !== null && today > until;

/** Relit le bonus rendu par le serveur ; tout ce qui n'est pas attendu tombe. */
export function parseBonusInfo(raw: unknown): BonusInfo | undefined {
  if (!isRecord(raw) || typeof raw.clos !== 'boolean') return undefined;
  const gagne = raw.gagne === null ? null : typeof raw.gagne === 'number' && raw.gagne >= 0 && raw.gagne <= 20 ? raw.gagne : undefined;
  if (gagne === undefined) return undefined;
  return { gagne, jusquau: bonusUntil(raw.jusquau), clos: raw.clos };
}

export type EvalView =
  | { state: 'expired' }
  | { state: 'pending' }
  | {
      state: 'open';
      prenom: string;
      evaluation: { nom: string; date: string | null };
      correction: boolean;
      remediation: null | { priorites: string[]; trie: boolean; soucis: PublicSouci[] };
      /** Exercices que le serveur sait faits par l'élève (rendus par "get" quand il y a des exercices). */
      faits?: string[];
      /** Parmi eux, ceux qu'il a réussis (`isSucceeded`) : les seuls qui comptent pour le bonus. */
      reussis?: string[];
      /** Son bonus d'entraînement (rendu par "get" quand il y a des exercices). */
      bonus?: BonusInfo;
    };

const EXPIRED: EvalView = { state: 'expired' };

/**
 * Réponse de la page du QR, à partir de ce qu'a rendu la base (_eval_link_get, migration 108).
 * Tout ce qui n'est pas exactement attendu devient « plus valable » : jamais d'erreur bavarde.
 */
export function evalView(raw: unknown): EvalView {
  if (!isRecord(raw)) return EXPIRED;
  if (raw.state === 'pending') return { state: 'pending' };
  if (raw.state !== 'open') return EXPIRED;
  const assessment = isRecord(raw.assessment) ? raw.assessment : {};
  const prenom = (str(raw.prenom) ?? '').trim().slice(0, 40);
  let remediation: Extract<EvalView, { state: 'open' }>['remediation'] = null;
  if (isRecord(raw.remediation)) {
    const def = publicDefinition(raw.remediation.definition);
    if (def) {
      const assigned = raw.remediation.soucis === null || raw.remediation.soucis === undefined ? null : strs(raw.remediation.soucis) ?? null;
      remediation = { ...priorities(def, assigned), soucis: def.soucis };
    }
  }
  return {
    state: 'open',
    prenom,
    evaluation: { nom: str(assessment.name) ?? '', date: str(assessment.date) ?? null },
    correction: raw.has_correction === true,
    remediation,
  };
}

/**
 * Côté page : relit la réponse de la fonction serveur, qui est déjà une EvalView (et non la forme
 * brute de la base que lit `evalView`). Même liste blanche : un champ inconnu (une note glissée par
 * erreur) ne passe pas, un exercice mal formé tombe, une priorité inconnue est ignorée.
 */
export function parseEvalView(raw: unknown): EvalView {
  if (!isRecord(raw)) return EXPIRED;
  if (raw.state === 'pending') return { state: 'pending' };
  if (raw.state !== 'open') return EXPIRED;
  const evaluation = isRecord(raw.evaluation) ? raw.evaluation : {};
  let remediation: Extract<EvalView, { state: 'open' }>['remediation'] = null;
  if (isRecord(raw.remediation) && Array.isArray(raw.remediation.soucis)) {
    const soucis: PublicSouci[] = [];
    const seen = new Set<string>();
    for (const s of raw.remediation.soucis) {
      if (!isRecord(s) || typeof s.cle !== 'string' || !SOUCI_KEY.test(s.cle) || seen.has(s.cle)) continue;
      const head = pick(s, { cle: str, titre: str, competence: str }, { numero: int, rappel: str, pourquoi: str, questions: strs });
      if (!head) continue;
      const exercices = Array.isArray(s.exercices) ? s.exercices.map(publicExercise).filter((e): e is PublicExercise => e !== null) : [];
      const souci = { ...head, exercices } as unknown as PublicSouci;
      const document = documentTable(s.document);
      if (document && Object.keys(document).length > 0) souci.document = document;
      seen.add(s.cle);
      soucis.push(souci);
    }
    const priorites = [...new Set((strs(raw.remediation.priorites) ?? []).filter((k) => seen.has(k)))].slice(0, 3);
    remediation = { priorites, trie: raw.remediation.trie === true, soucis };
  }
  return {
    state: 'open',
    prenom: (str(raw.prenom) ?? '').trim().slice(0, 40),
    evaluation: { nom: str(evaluation.nom) ?? '', date: str(evaluation.date) ?? null },
    correction: raw.correction === true,
    remediation,
    ...(Array.isArray(raw.faits) ? { faits: knownDone(raw.faits, remediation) } : {}),
    ...(Array.isArray(raw.reussis) ? { reussis: knownDone(raw.reussis, remediation) } : {}),
    ...(parseBonusInfo(raw.bonus) ? { bonus: parseBonusInfo(raw.bonus) } : {}),
  };
}

// ---------------------------------------------------------------------------------------------
// Exercices faits, envoyés par la page
// ---------------------------------------------------------------------------------------------

/**
 * La page envoie les exercices que l'élève termine (« progress »). Le serveur n'en garde que le fait
 * et le meilleur score (0 à 1, absent pour un modèle) : jamais de réponse. Ce qui est enregistré sert
 * au professeur (qui a fait l'effort, bonus d'entraînement) ; le QR étant personnel, le jeton suffit
 * à savoir de quel élève il s'agit.
 */
export interface ProgressItem { id: string; score: number | null }
/** Au plus 100 exercices par envoi (la page renvoie d'un coup ce qui n'était pas encore parti). */
export const MAX_PROGRESS_ITEMS = 100;

/** Meilleur des deux scores ; un exercice sans score (modèle) n'en reçoit pas. */
export const bestScore = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.max(a, b));

/** Les identifiants des exercices que l'élève voit sur sa page. */
export function knownExercises(remediation: Extract<EvalView, { state: 'open' }>['remediation']): Set<string> {
  const ids = new Set<string>();
  for (const s of remediation?.soucis ?? []) for (const e of s.exercices) ids.add(e.id);
  return ids;
}

/** Les exercices faits d'une liste, réduits à ceux de la page, sans doublon. */
function knownDone(raw: unknown[], remediation: Extract<EvalView, { state: 'open' }>['remediation']): string[] {
  const known = knownExercises(remediation);
  return [...new Set(raw.filter((id): id is string => typeof id === 'string' && known.has(id)))];
}

/**
 * Les exercices faits envoyés par la page, réduits à ceux de sa définition (`known`) : un
 * identifiant inconnu est ignoré (définition changée depuis), un envoi mal formé est refusé (null).
 */
export function parseProgressItems(raw: unknown, known: ReadonlySet<string>): ProgressItem[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_PROGRESS_ITEMS) return null;
  const out = new Map<string, number | null>();
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== 'string' || !EXERCISE_ID.test(item.id)) return null;
    let score: number | null = null;
    if (item.score !== undefined && item.score !== null) {
      if (typeof item.score !== 'number' || !Number.isFinite(item.score) || item.score < 0 || item.score > 1) return null;
      score = item.score;
    }
    if (!known.has(item.id)) continue;
    out.set(item.id, out.has(item.id) ? bestScore(out.get(item.id)!, score) : score);
  }
  return [...out].map(([id, score]) => ({ id, score }));
}
