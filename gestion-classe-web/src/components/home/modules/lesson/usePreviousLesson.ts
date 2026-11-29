import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../../../hooks/useAuth';
import { useHomeData } from '../../HomeDataContext';
import type { PlacedLesson } from '../../../../lib/timetable/weekView';
import { fetchTitledNotesBefore, pickPreviousLesson, type LessonNote, type PreviousLesson } from '../../../../lib/timetable/lessonNotesQueries';

/**
 * Cours précédent de la classe, pour s'en souvenir en préparant celui-ci : titres lus en base (le
 * cours précédent peut être dans une semaine qui n'est pas chargée), complétés par les titres de la
 * semaine affichée (à jour dès l'enregistrement) et, à défaut, par le nom des tableaux de cours.
 */
export function usePreviousLesson(lesson: PlacedLesson): PreviousLesson | null {
  const { user } = useAuth();
  const { lessonNotes, nearbyLessonBoards } = useHomeData();
  const [fetched, setFetched] = useState<LessonNote[]>([]);
  const startMs = lesson.start.getTime();

  useEffect(() => {
    if (!user || !lesson.classId) return;
    let cancelled = false;
    fetchTitledNotesBefore(user.id, lesson.classId, new Date(startMs))
      .then(rows => { if (!cancelled) setFetched(rows); });
    return () => { cancelled = true; };
  }, [user, lesson.classId, startMs]);

  return useMemo(
    () => pickPreviousLesson(lesson, [...fetched, ...lessonNotes.values()], nearbyLessonBoards),
    [lesson, fetched, lessonNotes, nearbyLessonBoards],
  );
}
