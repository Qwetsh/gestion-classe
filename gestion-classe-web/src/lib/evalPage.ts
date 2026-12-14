/**
 * Page du QR code personnel de la fiche de correction (`/e#<jeton>`, PLAN_remediation_qr.md, lot 2) :
 * ce que la page lit et calcule, sans écran.
 *
 *  - Le jeton est après le # : il n'est jamais dans une adresse envoyée à un serveur. Il part dans le
 *    corps d'un POST vers la fonction serveur eval-eleve, qui ne rend ni la note ni le détail.
 *  - Ce que l'élève a fait est gardé dans son téléphone (localStorage), rangé sous une empreinte du
 *    jeton, jamais sous le jeton lui-même. Les exercices terminés partent aussi au serveur (appel
 *    "progress" : fait et meilleur score, jamais une réponse), pour le professeur (bonus
 *    d'entraînement). Ce qui n'a pas pu partir (pas de réseau, exercices faits avant ce changement)
 *    repart à la visite suivante.
 *  - Un exercice compte quand il est réussi (`isSucceeded`, eval-eleve/logic.ts), en autant d'essais
 *    qu'il faut : c'est ce que montrent le compteur de chaque souci et la mention « Réussi ».
 *  - Lot 5 : la correction (le cours de correction de l'éval, au format téléphone) est lue à part,
 *    quand l'élève l'ouvre, par l'appel "correction" de la même fonction, derrière les mêmes verrous.
 *  - Lot 2 : quatre types d'exercices se font dans la page (qcm, vrai_faux, ordre, modele) ; les
 *    autres (trous, tri, construire) viendront au lot 4 et restent pour l'instant sur le livret papier.
 */
import { supabase } from './supabase';
import { seedSignedUrls } from './boardMedia';
import type { CourseDoc } from './course/courseDoc';
import {
  BONUS_PER_PRIORITY, EVAL_TOKEN, MAX_PROGRESS_ITEMS, PAGE_TYPES, finishedPriorities, isPageExercise, isSucceeded, parseBonusInfo,
  parseEvalView, type BonusInfo, type EvalView, type PublicExercise, type PublicSouci,
} from '../../../supabase/functions/eval-eleve/logic';
import { studentBody, type StudentKey } from './studentKey';

export { BONUS_PER_PRIORITY, EVAL_TOKEN, type BonusInfo, type EvalView, type PublicExercise, type PublicSouci };

export type OpenView = Extract<EvalView, { state: 'open' }>;

// ---------------------------------------------------------------------------------------------
// Lecture
// ---------------------------------------------------------------------------------------------

/** `network` : pas de réponse (hors ligne) ; `server` : la fonction a répondu par une panne. */
export class EvalPageError extends Error {
  kind: 'network' | 'server';
  constructor(kind: EvalPageError['kind']) {
    super(kind);
    this.kind = kind;
  }
}

/**
 * Par où la séance s'adresse au serveur : le jeton du QR, ou, depuis l'espace élève (code déjà
 * tapé), le code et l'éval. Le serveur suit le même chemin dans les deux cas, derrière les mêmes
 * verrous.
 */
export type EvalAccess = { token: string } | { key: StudentKey; assessmentId: string };

const accessBody = (access: string | EvalAccess): Record<string, string> => {
  if (typeof access === 'string') return { token: access };
  return 'token' in access ? { token: access.token } : { ...studentBody(access.key), assessmentId: access.assessmentId };
};

/** Le jeton tel qu'il est dans l'adresse (`#<jeton>`), ou null s'il est absent ou mal formé. */
export function tokenFromHash(hash: string): string | null {
  const token = hash.replace(/^#/, '').trim();
  return EVAL_TOKEN.test(token) ? token : null;
}

/**
 * Ce que voit l'élève pour ce jeton, à l'instant. La fonction serveur rend déjà une EvalView :
 * on la relit avec `parseEvalView`, pas avec `evalView` (qui attend la forme brute de la base et
 * faisait tomber le nom de l'éval et tous les exercices).
 */
export async function fetchEvalView(access: string | EvalAccess): Promise<EvalView> {
  const { data, error } = await supabase.functions.invoke<unknown>('eval-eleve', { body: { action: 'get', ...accessBody(access) } });
  if (error) {
    const status = (error as { context?: { status?: number } }).context?.status;
    throw new EvalPageError(status ? 'server' : 'network');
  }
  return parseEvalView(data);
}

/** La correction d'une éval, telle que la page peut l'afficher. */
export type EvalCorrection =
  | { state: 'expired' }
  | { state: 'pending' }
  | { state: 'open'; correction: null | { title: string; doc: CourseDoc; images: Record<string, string> } };

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Relit la réponse de l'appel "correction" : un document de cours (version, contenu) et les adresses
 * signées de ses images (https seulement). Tout ce qui n'est pas attendu devient « plus valable »,
 * comme pour la page.
 */
export function parseEvalCorrection(raw: unknown): EvalCorrection {
  if (!isObject(raw)) return { state: 'expired' };
  if (raw.state === 'pending') return { state: 'pending' };
  if (raw.state !== 'open') return { state: 'expired' };
  const c = raw.correction;
  if (!isObject(c) || !isObject(c.doc) || typeof c.doc.version !== 'number' || !isObject(c.doc.content)) return { state: 'open', correction: null };
  const images: Record<string, string> = {};
  if (isObject(c.images)) {
    for (const [path, url] of Object.entries(c.images)) if (typeof url === 'string' && url.startsWith('https://')) images[path] = url;
  }
  const doc = { version: c.doc.version, content: c.doc.content, ...(isObject(c.doc.settings) ? { settings: c.doc.settings } : {}) } as unknown as CourseDoc;
  return { state: 'open', correction: { title: typeof c.title === 'string' ? c.title : '', doc, images } };
}

/** La correction de l'éval de ce jeton, à l'instant ; les adresses de ses images sont posées là où le rendu des cours les cherche. */
export async function fetchEvalCorrection(access: string | EvalAccess): Promise<EvalCorrection> {
  const { data, error } = await supabase.functions.invoke<unknown>('eval-eleve', { body: { action: 'correction', ...accessBody(access) } });
  if (error) {
    const status = (error as { context?: { status?: number } }).context?.status;
    throw new EvalPageError(status ? 'server' : 'network');
  }
  const result = parseEvalCorrection(data);
  if (result.state === 'open' && result.correction) seedSignedUrls(result.correction.images);
  return result;
}

// ---------------------------------------------------------------------------------------------
// Mise en page
// ---------------------------------------------------------------------------------------------

// Les types d'exercices que la page sait faire faire (lot 2) : définis avec le calcul du bonus.
export { PAGE_TYPES, isPageExercise };

/** Les soucis en deux groupes : les priorités de l'élève, dans l'ordre, puis tous les autres. */
export function sections(remediation: NonNullable<OpenView['remediation']>): { priorites: PublicSouci[]; autres: PublicSouci[] } {
  const byKey = new Map(remediation.soucis.map((s) => [s.cle, s]));
  const priorites = remediation.priorites.map((k) => byKey.get(k)).filter((s): s is PublicSouci => !!s);
  const first = new Set(priorites.map((s) => s.cle));
  return { priorites, autres: remediation.soucis.filter((s) => !first.has(s.cle)) };
}

/** « à la question 7 », « aux questions 3 et 4 », « aux questions 5, 6 a et 8 » ; null sans numéro lisible. */
export function questionPhrase(labels: readonly string[] | undefined): string | null {
  const nums: string[] = [];
  for (const label of labels ?? []) {
    const m = /^\s*Q\s*(\d+)(?:\s*([a-z])(?![\p{L}]))?/iu.exec(label);
    if (!m) continue;
    const n = m[2] ? `${m[1]} ${m[2].toLowerCase()}` : m[1];
    if (!nums.includes(n)) nums.push(n);
  }
  if (nums.length === 0) return null;
  if (nums.length === 1) return `à la question ${nums[0]}`;
  return `aux questions ${nums.slice(0, -1).join(', ')} et ${nums[nums.length - 1]}`;
}

const lowerFirst = (s: string): string => (s ? s.charAt(0).toLocaleLowerCase('fr') + s.slice(1) : s);

/**
 * L'en-tête d'un souci : « Tu as perdu des points à la question 7. Ces exercices t'entraînent à la
 * compétence Exploiter des documents : lire des anticorps… ». Le `pourquoi` de la définition remplace
 * la première phrase. Sans question (Pour aller plus loin) : seulement la compétence.
 */
export function souciIntro(souci: PublicSouci): string {
  const phrase = questionPhrase(souci.questions);
  const why = souci.pourquoi?.trim() || (phrase ? `Tu as perdu des points ${phrase}.` : '');
  const what = `Ces exercices t’entraînent à la compétence ${souci.competence} : ${lowerFirst(souci.titre.trim())}.`;
  return why ? `${why} ${what}` : what;
}

/** Combien d'exercices d'un souci restent sur le livret papier pour l'instant. */
export const paperOnly = (souci: PublicSouci): number => souci.exercices.filter((e) => !isPageExercise(e)).length;

// ---------------------------------------------------------------------------------------------
// Correction des exercices (dans le téléphone, sans note)
// ---------------------------------------------------------------------------------------------

export interface QcmExercise extends PublicExercise { type: 'qcm'; consigne: string; choix: string[]; bonne: number; explication?: string }
export interface Affirmation { texte: string; vrai: boolean; corrections?: string[]; bonne?: number; piege?: number; explication?: string }
export interface VraiFauxExercise extends PublicExercise { type: 'vrai_faux'; consigne?: string; affirmations: Affirmation[]; explication?: string }
export interface OrdreExercise extends PublicExercise { type: 'ordre'; consigne: string; elements: string[]; affichage?: number[]; explication?: string }
export interface ModeleExercise extends PublicExercise { type: 'modele'; consigne: string; modele: string; points: string[] }

/**
 * L'ordre montré au départ : `affichage` s'il désigne bien chaque élément une fois, sinon un
 * mélange fixe (jamais l'ordre juste, sauf pour un seul élément).
 */
export function initialOrder(ex: OrdreExercise): number[] {
  const n = ex.elements.length;
  const a = ex.affichage;
  if (a && a.length === n && new Set(a).size === n && a.every((i) => i >= 0 && i < n)) return [...a];
  // Repli : décalage d'un cran (le premier passe en dernier) ; aucun élément à sa place dès 2
  return Array.from({ length: n }, (_, i) => (i + 1) % n);
}

/** Pour chaque place, l'élément qui y est est-il le bon ? */
export const checkOrder = (order: readonly number[]): boolean[] => order.map((v, i) => v === i);

/** Déplace l'élément de la place `from` d'un cran (vers le haut : -1, vers le bas : +1). */
export function moveItem(order: readonly number[], from: number, step: -1 | 1): number[] {
  const to = from + step;
  if (from < 0 || from >= order.length || to < 0 || to >= order.length) return [...order];
  const next = [...order];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** Réponse à une affirmation : vrai ou faux, et pour une affirmation fausse, la correction choisie. */
export interface VraiFauxAnswer { vrai: boolean | null; correction: number | null }

/**
 * L'affirmation est-elle bien traitée ? Vraie : il suffit de dire vrai. Fausse : dire faux, puis
 * choisir la bonne correction s'il y en a. `piege` : la correction qui dit seulement « non », qui ne
 * suffit pas. `pending` : il reste la correction à choisir.
 */
export function judgeAffirmation(a: Affirmation, answer: VraiFauxAnswer): 'right' | 'wrong' | 'trap' | 'pending' | 'unanswered' {
  if (answer.vrai === null) return 'unanswered';
  if (answer.vrai !== a.vrai) return 'wrong';
  if (a.vrai || !a.corrections || a.corrections.length === 0 || a.bonne === undefined) return 'right';
  if (answer.correction === null) return 'pending';
  if (answer.correction === a.bonne) return 'right';
  return answer.correction === a.piege ? 'trap' : 'wrong';
}

// ---------------------------------------------------------------------------------------------
// Ce que l'élève a fait, gardé dans son téléphone
// ---------------------------------------------------------------------------------------------

/** Par exercice : fait, et meilleur score (0 à 1 ; absent pour un modèle, qui n'a pas de score). */
export type Progress = Record<string, { done: true; best?: number }>;

/** Clé de stockage : une empreinte courte du jeton (le jeton lui-même n'est pas recopié). */
export async function progressKey(token: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`eval-eleve-progress|${token}`)));
  return `gc-eval-progress:${Array.from(digest.slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** Progression lue depuis le stockage ; ce qui est illisible est ignoré. */
export function parseProgress(raw: string | null): Progress {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const out: Progress = {};
    for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
      if (!/^[a-z0-9][a-z0-9-]{0,59}$/.test(id) || !entry || typeof entry !== 'object') continue;
      const best = (entry as { best?: unknown }).best;
      out[id] = typeof best === 'number' && best >= 0 && best <= 1 ? { done: true, best } : { done: true };
    }
    return out;
  } catch {
    return {};
  }
}

/** Note un exercice fait ; le meilleur score ne baisse jamais. */
export function recordDone(progress: Progress, id: string, score?: number): Progress {
  const before = progress[id]?.best;
  const clamped = score === undefined ? undefined : Math.min(1, Math.max(0, score));
  const best = clamped === undefined ? before : before === undefined ? clamped : Math.max(before, clamped);
  return { ...progress, [id]: best === undefined ? { done: true } : { done: true, best } };
}

/** L'exercice est réussi (il compte), d'après ce que le téléphone en sait. */
export function exerciseSucceeded(exercise: PublicExercise, progress: Progress): boolean {
  const entry = progress[exercise.id];
  return isSucceeded(exercise, entry ? entry.best ?? null : undefined);
}

/** Combien d'exercices faisables dans la page sont réussis, sur combien. */
export function souciProgress(souci: PublicSouci, progress: Progress): { done: number; total: number } {
  const page = souci.exercices.filter(isPageExercise);
  return { done: page.filter((e) => exerciseSucceeded(e, progress)).length, total: page.length };
}

export function loadProgress(key: string): Progress {
  try {
    return parseProgress(window.localStorage.getItem(key));
  } catch {
    return {};
  }
}

export function saveProgress(key: string, progress: Progress): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(progress));
  } catch {
    // Stockage plein ou interdit (navigation privée) : la page marche quand même, sans mémoire
  }
}

// ---------------------------------------------------------------------------------------------
// Ce que l'élève a fait, envoyé au serveur
// ---------------------------------------------------------------------------------------------

const EXERCISE_ID = /^[a-z0-9][a-z0-9-]{0,59}$/;

/**
 * Ajoute à la progression du téléphone ce que le serveur sait (autre téléphone) : les exercices
 * faits, et parmi eux les réussis (meilleur score à 1 ; pour un modèle, « fait » suffit).
 */
export function mergeServerDone(progress: Progress, faits: readonly string[], reussis: readonly string[] = []): Progress {
  const won = new Set(reussis);
  let next = progress;
  for (const id of new Set([...faits, ...reussis])) {
    const local = progress[id];
    if (local && (!won.has(id) || local.best === 1)) continue;
    if (next === progress) next = { ...progress };
    next[id] = won.has(id) ? { done: true, best: 1 } : { done: true };
  }
  return next;
}

/**
 * Les exercices faits dans le téléphone que le serveur ne connaît pas encore, ou qu'il ne sait pas
 * réussis alors que le téléphone a un score de 1 (au plus un envoi), parmi ceux de la page
 * (`known` : un exercice retiré de la définition depuis ne repart pas).
 */
export function unsentItems(
  progress: Progress, faits: ReadonlySet<string>, known: ReadonlySet<string>, reussis: ReadonlySet<string> = new Set(),
): { id: string; score?: number }[] {
  return Object.entries(progress)
    .filter(([id, p]) => known.has(id) && (!faits.has(id) || (p.best === 1 && !reussis.has(id))))
    .slice(0, MAX_PROGRESS_ITEMS)
    .map(([id, p]) => (p.best === undefined ? { id } : { id, score: p.best }));
}

/** Ce que le serveur sait après un envoi : exercices faits, réussis, et bonus enregistré. */
export interface ServerProgress { faits: string[]; reussis: string[]; bonus?: BonusInfo }

/**
 * Envoie des exercices terminés. Rend ce que le serveur sait ensuite, ou null si la page n'est plus
 * ouverte (lien coupé, corrections retenues) : il n'y a alors plus rien à envoyer.
 */
export async function sendEvalProgress(access: string | EvalAccess, items: readonly { id: string; score?: number }[]): Promise<ServerProgress | null> {
  const { data, error } = await supabase.functions.invoke<unknown>('eval-eleve', { body: { action: 'progress', ...accessBody(access), items } });
  if (error) {
    const status = (error as { context?: { status?: number } }).context?.status;
    throw new EvalPageError(status ? 'server' : 'network');
  }
  if (!isObject(data) || data.state !== 'open' || !Array.isArray(data.faits)) return null;
  const ids = (raw: unknown): string[] => (Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string' && EXERCISE_ID.test(id)) : []);
  const bonus = parseBonusInfo(data.bonus);
  return { faits: ids(data.faits), reussis: ids(data.reussis), ...(bonus ? { bonus } : {}) };
}

// ---------------------------------------------------------------------------------------------
// Priorités terminées et bonus, tels que la page les montre
// ---------------------------------------------------------------------------------------------

/** Les priorités de l'élève dont tous les exercices de la page sont réussis, d'après le téléphone. */
export function finishedKeys(remediation: NonNullable<OpenView['remediation']>, progress: Progress): string[] {
  const scores = new Map(Object.entries(progress).map(([id, p]) => [id, p.best ?? null] as const));
  return finishedPriorities(remediation.soucis, remediation.priorites, scores);
}

/** La priorité que cet exercice vient de terminer (elle ne l'était pas avant), ou null. */
export function priorityJustFinished(
  remediation: NonNullable<OpenView['remediation']>, progress: Progress, id: string, score?: number,
): string | null {
  if (!remediation.trie) return null;
  const before = new Set(finishedKeys(remediation, progress));
  return finishedKeys(remediation, recordDone(progress, id, score)).find((k) => !before.has(k)) ?? null;
}

/** « 14 janvier » : une date limite telle que l'élève la lit. */
export function shortDate(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
}

/** « +0,5 » : des points de bonus tels que l'élève les lit. */
export const bonusText = (points: number): string => `+${String(points).replace('.', ',')}`;

// ---------------------------------------------------------------------------------------------
// Les séances ouvertes à l'élève, pour l'onglet Notes de son espace
// ---------------------------------------------------------------------------------------------

export interface EvalSession { assessmentId: string; correction: boolean; priorites: number; terminees: number }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const count = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 3 ? v : 0);

/** Relit la liste des séances rendue par le serveur ; une entrée mal formée tombe. */
export function parseEvalSessions(raw: unknown): EvalSession[] {
  if (!isObject(raw) || !Array.isArray(raw.sessions)) return [];
  const out: EvalSession[] = [];
  for (const s of raw.sessions) {
    if (!isObject(s) || typeof s.assessmentId !== 'string' || !UUID.test(s.assessmentId)) continue;
    out.push({ assessmentId: s.assessmentId, correction: s.correction === true, priorites: count(s.priorites), terminees: Math.min(count(s.terminees), count(s.priorites)) });
  }
  return out;
}

/**
 * Les évals pour lesquelles l'élève a une séance ouverte (correction, exercices) : celles dont son
 * professeur a préparé les QR, derrière les mêmes verrous que le QR.
 */
export async function fetchEvalSessions(key: StudentKey): Promise<EvalSession[]> {
  const { data, error } = await supabase.functions.invoke<unknown>('eval-eleve', { body: { action: 'sessions', ...studentBody(key) } });
  if (error) {
    const status = (error as { context?: { status?: number } }).context?.status;
    throw new EvalPageError(status ? 'server' : 'network');
  }
  return parseEvalSessions(data);
}
