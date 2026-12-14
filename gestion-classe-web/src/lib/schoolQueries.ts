/**
 * Collèges partagés, lot F (PLAN_college_partage.md) : lectures et écritures de la page
 * « Mon collège », du questionnaire de l'accueil et de la fiche élève.
 *
 * Tout passe par les fonctions de la base (migrations 043, 096, 114, 115) : elles vérifient
 * elles-mêmes qui a le droit de quoi. Ce fichier ne fait que les appeler et mettre en forme
 * leurs réponses ; la mise en forme est pure et testée (__tests__/schoolQueries.test.ts).
 */

import { supabase } from './supabase';

// ── Mon collège ───────────────────────────────────────────────────────────────────────────

export type SchoolRole = 'admin' | 'member';
export type SchoolStatus = 'active' | 'pending';

export interface SchoolMember {
  userId: string;
  displayName: string;
  subject: string | null;
  role: SchoolRole;
  status: SchoolStatus;
  isMe: boolean;
}

export interface MySchool {
  id: string;
  name: string;
  city: string | null;
  uai: string | null;
  verified: boolean;
  myRole: SchoolRole;
  myStatus: SchoolStatus;
  myDisplayName: string;
  mySubject: string | null;
  /** Devenu administrateur sans l'avoir demandé (l'administrateur est parti). */
  promotedAt: string | null;
  schoolYear: string;
  /** Une seule année d'habitude ; deux de juillet à septembre. */
  schoolYears: string[];
  /** Vide tant que ma demande est en attente. */
  members: SchoolMember[];
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

/** Réponse de get_my_school() → objet typé ; null si je n'ai pas de collège. */
export function parseMySchool(raw: unknown): MySchool | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== 'string') return null;
  const members = Array.isArray(o.members) ? o.members : [];
  const years = Array.isArray(o.school_years) ? o.school_years.filter((y): y is string => typeof y === 'string') : [];
  return {
    id: o.id,
    name: str(o.name),
    city: strOrNull(o.city),
    uai: strOrNull(o.uai),
    verified: o.verified === true,
    myRole: o.my_role === 'admin' ? 'admin' : 'member',
    myStatus: o.my_status === 'active' ? 'active' : 'pending',
    myDisplayName: str(o.my_display_name),
    mySubject: strOrNull(o.my_subject),
    promotedAt: strOrNull(o.my_promoted_at),
    schoolYear: str(o.school_year),
    schoolYears: years.length > 0 ? years : [str(o.school_year)],
    members: members
      .filter((m): m is Record<string, unknown> => !!m && typeof m === 'object' && typeof (m as Record<string, unknown>).user_id === 'string')
      .map((m) => ({
        userId: m.user_id as string,
        displayName: str(m.display_name),
        subject: strOrNull(m.subject),
        role: m.role === 'admin' ? 'admin' : 'member',
        status: m.status === 'active' ? 'active' : 'pending',
        isMe: m.is_me === true,
      })),
  };
}

export async function fetchMySchool(): Promise<MySchool | null> {
  const { data, error } = await supabase.rpc('get_my_school');
  if (error) throw error;
  return parseMySchool(data);
}

/** Demandes en attente, pour l'administrateur (pastille de l'accueil). */
export function pendingRequests(school: MySchool | null): SchoolMember[] {
  if (!school || school.myRole !== 'admin' || school.myStatus !== 'active') return [];
  return school.members.filter((m) => m.status === 'pending');
}

export interface SchoolSearchResult {
  id: string;
  name: string;
  city: string | null;
  uai: string | null;
  memberCount: number;
  verified: boolean;
}

export async function searchSchools(query: string): Promise<SchoolSearchResult[]> {
  const { data, error } = await supabase.rpc('search_schools', { p_query: query });
  if (error) throw error;
  return (data ?? []).map((s) => ({
    id: s.id, name: s.name, city: s.city || null, uai: s.uai || null,
    memberCount: Number(s.member_count) || 0, verified: !!s.verified,
  }));
}

export interface TeacherProfile { displayName: string; subject: string }

export async function createSchool(school: { name: string; city: string; uai: string }, me: TeacherProfile): Promise<void> {
  const { error } = await supabase.rpc('create_school', {
    p_name: school.name, p_city: school.city, p_uai: school.uai,
    p_display_name: me.displayName, p_subject: me.subject,
  });
  if (error) throw error;
}

export async function joinSchool(schoolId: string, me: TeacherProfile): Promise<void> {
  const { error } = await supabase.rpc('join_school', {
    p_school_id: schoolId, p_display_name: me.displayName, p_subject: me.subject,
  });
  if (error) throw error;
}

export async function updateMySchoolProfile(me: TeacherProfile): Promise<void> {
  const { error } = await supabase.rpc('update_my_school_profile', {
    p_display_name: me.displayName, p_subject: me.subject,
  });
  if (error) throw error;
}

export async function approveSchoolMember(userId: string): Promise<void> {
  const { error } = await supabase.rpc('approve_school_member', { p_user_id: userId });
  if (error) throw error;
}

export interface LeaveResult { recoded: number; schoolDeleted: boolean }

/**
 * Quitter le collège (userId absent), retirer ma demande, refuser une demande ou retirer un
 * membre (administrateur). Sans `force`, la base refuse de faire disparaître un collège qui a
 * des demandes en attente (erreur « pending_requests »).
 */
export async function removeSchoolMember(userId: string | null, force = false): Promise<LeaveResult> {
  const { data, error } = await supabase.rpc('remove_school_member', {
    ...(userId ? { p_user_id: userId } : {}), p_force: force,
  });
  if (error) throw error;
  const o = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  return { recoded: Number(o.recoded) || 0, schoolDeleted: o.school_deleted === true };
}

export async function dismissSchoolPromotion(): Promise<void> {
  const { error } = await supabase.rpc('dismiss_school_promotion');
  if (error) throw error;
}

// ── Classes du collège ────────────────────────────────────────────────────────────────────

export interface SchoolClass {
  id: string;
  name: string;
  studentCount: number;
  teachers: string[];
  mine: boolean;
}

export async function listSchoolClasses(schoolYear: string): Promise<SchoolClass[]> {
  const { data, error } = await supabase.rpc('list_school_classes', { p_school_year: schoolYear });
  if (error) throw error;
  return (data ?? []).map((c) => ({
    id: c.id, name: c.name, studentCount: Number(c.student_count) || 0,
    teachers: (c.teachers ?? []).filter(Boolean), mine: !!c.mine,
  }));
}

export interface MyClass { id: string; name: string; schoolClassId: string | null }

export async function fetchMyClasses(userId: string): Promise<MyClass[]> {
  const { data, error } = await supabase
    .from('classes')
    .select('id, name, school_class_id')
    .eq('user_id', userId)
    .eq('is_deleted', false)
    .order('name');
  if (error) throw error;
  return (data ?? []).map((c) => ({ id: c.id, name: c.name, schoolClassId: c.school_class_id }));
}

/** Rattache une de mes classes à une classe du collège, ou crée celle-ci (`newName`). */
export async function linkClassToSchoolClass(
  classId: string,
  target: { schoolClassId: string } | { newName: string; schoolYear: string },
): Promise<void> {
  const { error } = await supabase.rpc('link_class_to_school_class', 'schoolClassId' in target
    ? { p_class_id: classId, p_school_class_id: target.schoolClassId }
    : { p_class_id: classId, p_new_name: target.newName, p_school_year: target.schoolYear });
  if (error) throw error;
}

/** Crée une classe à moi, du nom de la classe du collège, et l'y rattache. */
export async function createClassForSchoolClass(userId: string, name: string, schoolClassId: string): Promise<string> {
  const { data, error } = await supabase.from('classes').insert({ name, user_id: userId }).select('id').single();
  if (error) throw error;
  await linkClassToSchoolClass(data.id, { schoolClassId });
  return data.id;
}

export async function unlinkClass(classId: string): Promise<void> {
  const { error } = await supabase.from('classes').update({ school_class_id: null }).eq('id', classId);
  if (error) throw error;
}

export interface SchoolClassStudent {
  identityId: string;
  pseudo: string;
  alreadyMine: boolean;
}

/**
 * Élèves d'une classe du collège à laquelle j'ai rattaché une de mes classes. Les aménagements
 * ne sont pas remontés à l'écran : ils sont copiés à la récupération, sans être affichés ici.
 */
export async function listSchoolClassStudents(schoolClassId: string): Promise<SchoolClassStudent[]> {
  const { data, error } = await supabase.rpc('list_school_class_students', { p_school_class_id: schoolClassId });
  if (error) throw error;
  return (data ?? [])
    .map((s) => ({ identityId: s.identity_id, pseudo: s.pseudo, alreadyMine: !!s.already_mine }))
    .sort((a, b) => a.pseudo.localeCompare(b.pseudo, 'fr'));
}

export async function importSchoolStudents(targetClassId: string, identityIds: string[]): Promise<{ imported: number; skipped: number }> {
  const { data, error } = await supabase.rpc('import_school_students', {
    p_target_class_id: targetClassId, p_identity_ids: identityIds,
  });
  if (error) throw error;
  const o = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  return { imported: Number(o.imported) || 0, skipped: Number(o.skipped) || 0 };
}

// ── Partagé avec ──────────────────────────────────────────────────────────────────────────

export interface Colleague { displayName: string; subject: string | null }

/** Pour chacun de mes élèves partagés, les collègues du collège qui l'ont aussi. */
export async function fetchSharedWith(studentIds: string[]): Promise<Map<string, Colleague[]>> {
  const out = new Map<string, Colleague[]>();
  if (studentIds.length === 0) return out;
  const { data, error } = await supabase.rpc('student_shared_with', { p_student_ids: studentIds });
  if (error) throw error;
  for (const r of data ?? []) {
    const list = out.get(r.student_id) ?? [];
    list.push({ displayName: r.display_name, subject: r.subject || null });
    out.set(r.student_id, list);
  }
  return out;
}

/** « SVT, Français » : la matière, à défaut le nom ; sans doublon ; vide si personne. */
export function sharedWithLabel(colleagues: Colleague[]): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const c of colleagues) {
    const label = (c.subject ?? '').trim() || c.displayName.trim();
    if (label && !seen.has(label.toLowerCase())) {
      seen.add(label.toLowerCase());
      parts.push(label);
    }
  }
  return parts.join(', ');
}

// ── Codes changés (départ d'un collège) ───────────────────────────────────────────────────

export interface CodeChange {
  studentId: string;
  pseudo: string;
  className: string;
  oldCode: string;
  newCode: string;
  changedAt: string;
}

/** Codes changés de mes élèves depuis `sinceDays` jours, pour la liste imprimable. */
export async function fetchCodeChanges(sinceDays = 60): Promise<CodeChange[]> {
  const since = new Date(Date.now() - sinceDays * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from('student_code_changes')
    .select('student_id, old_code, new_code, changed_at, students(pseudo, is_deleted, classes(name))')
    .gte('changed_at', since)
    .order('changed_at', { ascending: false });
  if (error) throw error;
  const latest = new Map<string, CodeChange>();
  for (const r of data ?? []) {
    const st = r.students;
    if (!st || st.is_deleted || latest.has(r.student_id)) continue;
    latest.set(r.student_id, {
      studentId: r.student_id, pseudo: st.pseudo, className: st.classes?.name ?? '',
      oldCode: r.old_code, newCode: r.new_code, changedAt: r.changed_at,
    });
  }
  return [...latest.values()].sort((a, b) =>
    a.className.localeCompare(b.className, 'fr') || a.pseudo.localeCompare(b.pseudo, 'fr'));
}

// ── Messages d'erreur ─────────────────────────────────────────────────────────────────────

const ERRORS: Record<string, string> = {
  already_member: 'Tu fais déjà partie d’un collège (ou ta demande est en attente).',
  uai_taken: 'Ce numéro UAI est déjà pris par un collège de l’app : cherche-le plutôt que d’en créer un.',
  school_not_found: 'Ce collège n’existe plus.',
  not_member: 'Ta demande n’a pas encore été acceptée.',
  school_not_verified: 'Ce collège n’est pas encore vérifié : la récupération d’élèves s’ouvrira après.',
  class_not_found: 'Classe introuvable (supprimée ?).',
  class_not_linked: 'Rattache d’abord une de tes classes à cette classe du collège.',
  school_class_not_found: 'Cette classe du collège n’existe plus.',
  forbidden: 'Seul l’administrateur du collège peut faire cela.',
  request_not_found: 'Cette demande n’existe plus (déjà acceptée ou retirée ?).',
  pending_requests: 'Des demandes sont en attente : le collège disparaîtrait avec elles.',
  not_authenticated: 'Il faut être connecté avec un compte enseignant.',
};

export function schoolErrorCode(e: unknown): string | null {
  const msg = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e ?? '');
  return Object.keys(ERRORS).find((code) => msg.includes(code)) ?? null;
}

export function schoolErrorMessage(e: unknown): string {
  const code = schoolErrorCode(e);
  return code ? ERRORS[code] : 'Erreur inattendue. Réessaie dans un instant.';
}

// ── Questionnaire « Dans quel collège enseignes-tu ? » ────────────────────────────────────

export const SCHOOL_PROMPT_PREFERENCE = 'school_prompt';

export interface SchoolPromptState {
  /** « Plus tard » : plus rien jusqu'à cette date. */
  snoozedUntil?: string;
  /** « Je travaille seul » : plus jamais. */
  solo?: boolean;
}

export const SNOOZE_DAYS = 30;

export function sanitizeSchoolPrompt(raw: unknown): SchoolPromptState {
  if (!raw || typeof raw !== 'object') return {};
  const o = raw as Record<string, unknown>;
  return {
    ...(typeof o.snoozedUntil === 'string' ? { snoozedUntil: o.snoozedUntil } : {}),
    ...(o.solo === true ? { solo: true } : {}),
  };
}

export function snoozeSchoolPrompt(now: Date = new Date()): SchoolPromptState {
  return { snoozedUntil: new Date(now.getTime() + SNOOZE_DAYS * 86_400_000).toISOString() };
}

/** Le questionnaire se montre-t-il ? Jamais avec un collège (même en attente), ni « seul ». */
export function shouldAskSchool(state: SchoolPromptState, hasSchool: boolean, now: Date = new Date()): boolean {
  if (hasSchool || state.solo) return false;
  if (state.snoozedUntil) {
    const until = Date.parse(state.snoozedUntil);
    if (!Number.isNaN(until) && until > now.getTime()) return false;
  }
  return true;
}

export async function countMyClasses(userId: string): Promise<number> {
  const { count, error } = await supabase
    .from('classes')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('is_deleted', false);
  if (error) throw error;
  return count ?? 0;
}

type Ask = (o: { title: string; message: string; details?: string; confirmLabel?: string; variant?: 'warning' }) => Promise<boolean>;

/**
 * Avant de modifier le pseudo d'un élève partagé : le nouveau pseudo remplacera l'ancien chez les
 * collègues du collège qui l'ont aussi. Vrai s'il n'est pas partagé, ou si le professeur confirme.
 * Si la vérification échoue, on demande quand même, sans nommer les collègues.
 */
export async function confirmPseudoChange(studentId: string, ask: Ask): Promise<boolean> {
  let label: string;
  try {
    label = sharedWithLabel((await fetchSharedWith([studentId])).get(studentId) ?? []);
  } catch {
    label = 'des collègues, peut-être';
  }
  if (!label) return true;
  return ask({
    title: 'Élève partagé',
    message: `Cet élève est partagé avec ${label}. Le nouveau pseudo remplacera l’ancien chez eux aussi.`,
    details: 'Le code de l’élève ne change pas.',
    confirmLabel: 'Modifier pour tous',
    variant: 'warning',
  });
}
