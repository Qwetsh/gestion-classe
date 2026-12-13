import { supabase } from './supabase';
import { fromJson } from './dbJson';
import { studentArgs, type StudentKey } from './studentKey';
import type { StampData } from '../components/student/StudentStamps';
import type { HouseId } from './academyQueries';

/** Ce que rend la RPC `get_student_dashboard` à l'espace élève (/eleve). */
export interface DashboardData {
  pseudo: string;
  class_name: string;
  trimester: number;
  school_year: string;
  is_witness?: boolean;
  tabs?: { stamps: boolean; annales: boolean };
  grade: number;
  participations: number;
  malus: number;
  absences: number;
  target: number;
  class_rank: number;
  class_total: number;
  overall_rank: number;
  overall_total: number;
  top10_class: { rank: number; grade: number }[];
  top10_overall: { rank: number; grade: number }[];
  my_class_rank_among_classes: number;
  total_classes: number;
  my_class_avg: number;
  all_classes_ranking: { rank: number; class_name: string; avg_grade: number; student_count: number }[];
}

/** Rang écrit comme on le dit : « 1er », « 6e ». */
export const ordinal = (n: number): string => (n === 1 ? '1er' : `${n}e`);

/* ---------- un code, plusieurs professeurs (élève partagé d'un collège) ---------- */

/** Un professeur chez qui le code ouvre l'espace de l'élève (fonction get_student_spaces). */
export interface StudentSpace {
  student_id: string;
  /** Nom affiché du professeur, ou « Professeur » s'il n'est pas membre actif d'un établissement. */
  teacher: string;
  subject: string | null;
  class_name: string;
}

/** Liste lue sans rien supposer : une entrée incomplète est écartée. */
export function parseStudentSpaces(raw: unknown): StudentSpace[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((item): StudentSpace[] => {
    if (!item || typeof item !== 'object') return [];
    const r = item as Record<string, unknown>;
    if (typeof r.student_id !== 'string' || !r.student_id) return [];
    return [{
      student_id: r.student_id,
      teacher: typeof r.teacher === 'string' && r.teacher.trim() ? r.teacher : 'Professeur',
      subject: typeof r.subject === 'string' && r.subject.trim() ? r.subject : null,
      class_name: typeof r.class_name === 'string' ? r.class_name : '',
    }];
  });
}

/** Ligne principale d'un choix : « SVT · M. Durand », ou le seul nom. */
export const spaceTitle = (s: StudentSpace): string => (s.subject ? `${s.subject} · ${s.teacher}` : s.teacher);

export type DashboardAnswer =
  | { kind: 'ok'; data: DashboardData }
  | { kind: 'invalid' }
  /** Le code ouvre l'espace de l'élève chez plusieurs professeurs : il faut en choisir un. */
  | { kind: 'choose'; spaces: StudentSpace[] };

/** L'espace de l'élève ; lève une erreur si le serveur ne répond pas. */
export async function fetchStudentDashboard(key: StudentKey): Promise<DashboardAnswer> {
  const { data, error } = await supabase.rpc('get_student_dashboard', studentArgs(key));
  if (error) throw error;
  // La fonction renvoie « bavardages » (nom historique du type d'événement) ; l'interface parle de
  // « malus » depuis le renommage des libellés.
  const result = fromJson<(DashboardData & { error?: string; spaces?: unknown; bavardages?: number }) | null>(data);
  if (!result) throw new Error('réponse vide');
  if (result.error === 'choose_space') {
    const spaces = parseStudentSpaces(result.spaces);
    return spaces.length > 0 ? { kind: 'choose', spaces } : { kind: 'invalid' };
  }
  if (result.error) return { kind: 'invalid' };
  return { kind: 'ok', data: { ...result, malus: Number(result.malus ?? result.bavardages ?? 0) } };
}

/** Les tampons de l'élève ; null si le serveur refuse ou ne répond pas. */
export async function fetchStudentStamps(key: StudentKey): Promise<StampData | null> {
  const { data, error } = await supabase.rpc('get_student_stamps', studentArgs(key));
  if (error || !data) return null;
  const stamps = fromJson<(StampData & { error?: string }) | null>(data);
  return stamps && !stamps.error ? stamps : null;
}

export interface StudentAcademy {
  enabled: boolean;
  house: HouseId | null;
  test_completed: boolean;
  classId: string | null;
}

/** L'Académie de la classe de l'élève ; null si elle ne répond pas. */
export async function fetchStudentAcademy(key: StudentKey): Promise<StudentAcademy | null> {
  const { data, error } = await supabase.rpc('get_student_academy', studentArgs(key));
  if (error) return null;
  const a = fromJson<{ error?: string; enabled?: boolean; house?: HouseId | null; test_completed?: boolean; class_id?: string | null } | null>(data);
  if (!a || a.error) return null;
  return { enabled: a.enabled ?? false, house: a.house ?? null, test_completed: a.test_completed ?? false, classId: a.class_id ?? null };
}

/** Choisit le bonus d'une carte pleine ; lève une erreur en cas de refus réseau. */
export async function selectStudentBonus(key: StudentKey, bonusId: string): Promise<void> {
  const { error } = await supabase.rpc('select_student_bonus', { ...studentArgs(key), p_bonus_id: bonusId });
  if (error) throw error;
}

/* ---------- le professeur choisi, gardé sur l'appareil ---------- */

type Store = Pick<Storage, 'getItem' | 'setItem'>;
const SPACE_KEY = 'gc-eleve-professeur';
const SPACE_MAX = 20;

function browserStore(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Fiches choisies sur cet appareil. On ne garde que leurs identifiants, jamais le code : sur un
 * ordinateur partagé, la liste ne permet d'ouvrir aucun espace.
 */
function readChosen(store: Store | null): string[] {
  try {
    const raw = JSON.parse(store?.getItem(SPACE_KEY) ?? '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function writeChosen(ids: string[], store: Store | null): void {
  try {
    store?.setItem(SPACE_KEY, JSON.stringify(ids.slice(-SPACE_MAX)));
  } catch {
    /* stockage plein ou refusé : le choix sera redemandé à la prochaine visite */
  }
}

/** Le professeur déjà choisi sur cet appareil parmi ceux de ce code, s'il y en a un. */
export function rememberedSpace(spaces: StudentSpace[], store: Store | null = browserStore()): string | null {
  const chosen = readChosen(store);
  return spaces.find((s) => chosen.includes(s.student_id))?.student_id ?? null;
}

/** Garde le choix ; les autres professeurs du même code sont oubliés. */
export function rememberSpace(studentId: string, spaces: StudentSpace[], store: Store | null = browserStore()): void {
  const others = new Set(spaces.map((s) => s.student_id));
  writeChosen([...readChosen(store).filter((id) => !others.has(id)), studentId], store);
}

/** Oublie le choix fait pour ce code (« Changer de professeur », ou fiche disparue). */
export function forgetSpace(spaces: StudentSpace[], store: Store | null = browserStore()): void {
  const ids = new Set(spaces.map((s) => s.student_id));
  writeChosen(readChosen(store).filter((id) => !ids.has(id)), store);
}
