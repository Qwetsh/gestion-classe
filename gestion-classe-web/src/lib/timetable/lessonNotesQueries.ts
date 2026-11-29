/**
 * Titre et note d'un cours de l'emploi du temps (migrations 044 et 105, table lesson_notes).
 *
 * Une note n'est pas une séance : rien n'est créé dans `sessions`. Elle est identifiée par
 * (user_id, starts_at, label), ce qui vaut pour toutes les sources (Pronote en direct, .ics,
 * saisie manuelle). class_id / group_id sont recopiés pour que le téléphone la retrouve.
 *
 * Une ligne porte un titre (« Activité 2 — La digestion »), une note (« rendre les copies »), ou
 * les deux. Le téléphone ne connaît que la note : une ligne sans note est écrite « vue ».
 */
import { supabase } from '../supabase';
import type { TimetableLesson } from './weekView';

export interface LessonNote {
  id: string;
  startsAt: Date;
  endsAt: Date;
  label: string;
  classId: string | null;
  groupId: string | null;
  /** Titre du cours (migration 105), rappelé sur la fiche du cours suivant. */
  title: string | null;
  /** Note pour ce cours ; vide si la ligne ne porte qu'un titre. */
  content: string;
  done: boolean;
  updatedAt: Date;
}

/** Ce que l'enseignant écrit sur un cours : un titre, une note, ou les deux. */
export interface LessonNoteFields {
  title: string;
  content: string;
}

/** Clé de rapprochement note <-> cours : heure de début (à la minute) + libellé. */
export function lessonNoteKey(startsAt: Date, label: string): string {
  const t = new Date(startsAt);
  t.setSeconds(0, 0);
  return `${t.getTime()}|${label.trim().toLowerCase()}`;
}

/**
 * Ligne à écrire après une modification du titre ou de la note, ou null s'il faut la supprimer
 * (titre et note vides).
 *
 * `done` : le téléphone affiche un bandeau pour toute ligne non vue, sans regarder la note. Une
 * ligne sans note est donc « vue » d'office ; une note nouvelle ou changée redevient « à voir » ;
 * changer seulement le titre ne touche pas à l'état de la note.
 */
export function nextNoteRow(
  prev: Pick<LessonNote, 'content' | 'done'> | null,
  next: LessonNoteFields,
): { title: string | null; content: string; done: boolean } | null {
  const title = next.title.trim() || null;
  const content = next.content.trim();
  if (!title && !content) return null;
  const done = !content ? true : prev && prev.content === content ? prev.done : false;
  return { title, content, done };
}

const COLS = 'id, starts_at, ends_at, label, class_id, group_id, title, content, done, updated_at';

type Row = {
  id: string;
  starts_at: string;
  ends_at: string;
  label: string;
  class_id: string | null;
  group_id: string | null;
  title: string | null;
  content: string;
  done: boolean;
  updated_at: string;
};

function fromRow(r: Row): LessonNote {
  return {
    id: r.id,
    startsAt: new Date(r.starts_at),
    endsAt: new Date(r.ends_at),
    label: r.label,
    classId: r.class_id,
    groupId: r.group_id,
    title: r.title?.trim() || null,
    content: r.content ?? '',
    done: !!r.done,
    updatedAt: new Date(r.updated_at),
  };
}

/** Notes dont le cours commence dans [from, to[. Table absente : liste vide (l'accueil s'en passe). */
export async function fetchLessonNotes(userId: string, from: Date, to: Date): Promise<LessonNote[]> {
  const { data, error } = await supabase
    .from('lesson_notes')
    .select(COLS)
    .eq('user_id', userId)
    .gte('starts_at', from.toISOString())
    .lt('starts_at', to.toISOString());
  if (error) {
    console.warn('[lessonNotes] lecture impossible :', error.message);
    return [];
  }
  return ((data || []) as Row[]).map(fromRow);
}

/** Indexe les notes par clé de cours (cf. lessonNoteKey). */
export function indexLessonNotes(notes: LessonNote[]): Map<string, LessonNote> {
  const map = new Map<string, LessonNote>();
  for (const n of notes) map.set(lessonNoteKey(n.startsAt, n.label), n);
  return map;
}

export function noteForLesson(notes: Map<string, LessonNote>, lesson: Pick<TimetableLesson, 'start' | 'label'>): LessonNote | null {
  return notes.get(lessonNoteKey(lesson.start, lesson.label)) ?? null;
}

/**
 * Écrit le titre et la note d'un cours (une seule ligne par cours). Les deux vides = suppression.
 * `prev` : la ligne actuelle, pour garder l'état « vu » quand seule l'autre partie change.
 */
export async function saveLessonNote(
  userId: string,
  lesson: Pick<TimetableLesson, 'start' | 'end' | 'label' | 'classId' | 'groupId'>,
  fields: LessonNoteFields,
  prev: Pick<LessonNote, 'content' | 'done'> | null,
): Promise<LessonNote | null> {
  const startsAt = new Date(lesson.start);
  startsAt.setSeconds(0, 0);
  const row = nextNoteRow(prev, fields);
  if (!row) {
    await deleteLessonNote(userId, startsAt, lesson.label);
    return null;
  }
  const { data, error } = await supabase
    .from('lesson_notes')
    .upsert(
      {
        user_id: userId,
        starts_at: startsAt.toISOString(),
        ends_at: new Date(lesson.end).toISOString(),
        label: lesson.label,
        class_id: lesson.classId ?? null,
        group_id: lesson.groupId ?? null,
        title: row.title,
        content: row.content,
        done: row.done,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,starts_at,label' },
    )
    .select(COLS)
    .single();
  if (error) throw error;
  return fromRow(data as Row);
}

export async function deleteLessonNote(userId: string, startsAt: Date, label: string): Promise<void> {
  const t = new Date(startsAt);
  t.setSeconds(0, 0);
  const { error } = await supabase
    .from('lesson_notes')
    .delete()
    .eq('user_id', userId)
    .eq('starts_at', t.toISOString())
    .eq('label', label);
  if (error) throw error;
}

export async function setLessonNoteDone(noteId: string, done: boolean): Promise<void> {
  const { error } = await supabase
    .from('lesson_notes')
    .update({ done, updated_at: new Date().toISOString() })
    .eq('id', noteId);
  if (error) throw error;
}

// ---- Cours précédent ----

/** Ce dont on se souvient du cours précédent d'une classe. */
export interface PreviousLesson {
  title: string;
  startsAt: Date;
  /** `title` : titre écrit sur ce cours ; `board` : à défaut, nom du tableau posé dessus. */
  source: 'title' | 'board';
}

type LessonSlot = { start: Date; label: string; classId: string | null; groupId: string | null };
type Dated = { startsAt: Date; label: string; classId: string | null; groupId: string | null };

/** Un cours de demi-groupe ne se rappelle que les cours de son groupe ou de la classe entière. */
function sameAudience(lesson: LessonSlot, other: Dated): boolean {
  if (!lesson.classId || other.classId !== lesson.classId) return false;
  if (lesson.groupId && other.groupId && other.groupId !== lesson.groupId) return false;
  return true;
}

/**
 * Le cours précédent de la même classe (ou du même demi-groupe) dont on connaît le titre : le plus
 * récent avant ce cours ; titre écrit en priorité, sinon nom du tableau posé sur le cours.
 */
export function pickPreviousLesson(
  lesson: LessonSlot,
  titled: (Dated & { title: string | null })[],
  boards: (Dated & { title: string })[],
): PreviousLesson | null {
  const selfKey = lessonNoteKey(lesson.start, lesson.label);
  const before = (d: Dated) => d.startsAt.getTime() < lesson.start.getTime()
    && lessonNoteKey(d.startsAt, d.label) !== selfKey && sameAudience(lesson, d);
  const byKey = new Map<string, PreviousLesson>();
  for (const b of boards) {
    if (!before(b) || !b.title.trim()) continue;
    byKey.set(lessonNoteKey(b.startsAt, b.label), { title: b.title.trim(), startsAt: b.startsAt, source: 'board' });
  }
  // Un titre écrit l'emporte sur le nom du tableau du même cours
  for (const n of titled) {
    if (!before(n) || !n.title?.trim()) continue;
    byKey.set(lessonNoteKey(n.startsAt, n.label), { title: n.title.trim(), startsAt: n.startsAt, source: 'title' });
  }
  let best: PreviousLesson | null = null;
  for (const p of byKey.values()) if (!best || p.startsAt > best.startsAt) best = p;
  return best;
}

/** Derniers cours titrés d'une classe avant `before`, du plus récent au plus ancien. */
export async function fetchTitledNotesBefore(userId: string, classId: string, before: Date, limit = 10): Promise<LessonNote[]> {
  const { data, error } = await supabase
    .from('lesson_notes')
    .select(COLS)
    .eq('user_id', userId)
    .eq('class_id', classId)
    .lt('starts_at', before.toISOString())
    .not('title', 'is', null)
    .order('starts_at', { ascending: false })
    .limit(limit);
  if (error) {
    console.warn('[lessonNotes] cours précédent illisible :', error.message);
    return [];
  }
  return ((data || []) as Row[]).map(fromRow);
}
