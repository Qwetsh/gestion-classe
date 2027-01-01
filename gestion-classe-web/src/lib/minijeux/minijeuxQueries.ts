/**
 * Mini-jeux ouverts avec le code élève (migrations 117 et 118) : lecture et ouverture côté professeur.
 * Les tables sont fermées ; tout passe par ces fonctions de la base, qui vérifient que la classe est
 * à moi et que j'y ai ouvert le jeu.
 */
import { supabase } from '../supabase';
import { fromJson } from '../dbJson';
import { fetchClasses, fetchUpcomingLessons } from '../coursePlacements';
import type { ClassFollowUp } from './followUp';

export interface GameClass {
  class_id: string;
  nom: string;
  ouvert: boolean;
  /** Ouvert au moins une fois : le suivi se lit, même si le jeu est refermé. */
  deja_ouvert: boolean;
  eleves: number;
  cette_semaine: number;
}

export interface Game {
  id: string;
  nom: string;
  description: string | null;
  url: string;
  image_url: string | null;
  classes: GameClass[];
}

export async function fetchGames(): Promise<Game[]> {
  const { data, error } = await supabase.rpc('minijeux_mes_jeux');
  if (error) throw error;
  return fromJson<Game[] | null>(data) ?? [];
}

export async function setGameOpen(gameId: string, classId: string, open: boolean): Promise<void> {
  const { error } = await supabase.rpc('minijeu_ouvrir', { p_jeu: gameId, p_class_id: classId, p_ouvert: open });
  if (error) throw error;
}

/** `since` borne les réponses comptées ; l'état des élèves (su, à revoir) tient toujours compte de tout. */
export async function fetchClassFollowUp(gameId: string, classId: string, since: Date | null): Promise<ClassFollowUp> {
  const { data, error } = await supabase.rpc('minijeu_suivi_classe', {
    p_jeu: gameId, p_class_id: classId, ...(since ? { p_depuis: since.toISOString() } : {}),
  });
  if (error) throw error;
  const raw = fromJson<Partial<ClassFollowUp>>(data);
  return { eleves: raw.eleves ?? [], formes: raw.formes ?? [], erreurs: raw.erreurs ?? [] };
}

const DAY = 86_400_000;

export interface LessonsAround {
  previous: Date | null;
  next: Date | null;
}

/** Cours d'avant et d'après avec cette classe, d'après l'emploi du temps (vides s'il n'est pas enregistré). */
export async function fetchLessonsAround(userId: string, classId: string, now: Date): Promise<LessonsAround> {
  const classes = await fetchClasses(userId);
  const lessons = (await fetchUpcomingLessons(userId, new Date(now.getTime() - 45 * DAY), new Date(now.getTime() + 30 * DAY), classes))
    .filter((l) => l.classId === classId);
  return {
    previous: lessons.filter((l) => l.end <= now).at(-1)?.start ?? null,
    next: lessons.find((l) => l.end > now)?.start ?? null,
  };
}
