import { useEffect, useRef, useState } from 'react';
import type { PlacedLesson } from '../../../../lib/timetable/weekView';
import type { LessonNote } from '../../../../lib/timetable/lessonNotesQueries';
import { useHomeData } from '../../HomeDataContext';
import { useUIFeedback } from '../../../../contexts/UIFeedbackContext';
import { usePreviousLesson } from './usePreviousLesson';

const shortDate = (d: Date) => d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });

/**
 * Titre du cours (« Activité 2 — La digestion »), modifiable d'un clic sur un cours à venir, et le
 * cours précédent de la classe en rappel. Entrée ou clic ailleurs enregistre, Échap annule.
 */
export function LessonTitle({
  lesson, note, editable, boardTitle,
}: {
  lesson: PlacedLesson;
  note: LessonNote | null;
  editable: boolean;
  /** Nom du tableau posé sur le cours : proposé comme titre tant qu'il n'y en a pas. */
  boardTitle: string | null;
}) {
  const { saveNote } = useHomeData();
  const { toast } = useUIFeedback();
  const previous = usePreviousLesson(lesson);
  const saved = note?.title ?? '';
  const [draft, setDraft] = useState(saved);
  const [flash, setFlash] = useState(false);
  const busy = useRef(false);

  useEffect(() => { setDraft(saved); }, [saved]);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(false), 1500);
    return () => clearTimeout(t);
  }, [flash]);

  const save = async (value: string) => {
    if (busy.current || value.trim() === saved) { setDraft(value.trim() || saved); return; }
    busy.current = true;
    try {
      await saveNote(lesson, { title: value });
      setFlash(true);
    } catch (err) {
      console.error(err);
      toast('Impossible d’enregistrer le titre.');
      setDraft(saved);
    } finally {
      busy.current = false;
    }
  };

  return (
    <>
      <div className="lp-title">
        {editable ? (
          <input
            className="lp-title__input"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onBlur={() => save(draft)}
            onKeyDown={e => {
              if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); }
              if (e.key === 'Escape') { e.stopPropagation(); setDraft(saved); requestAnimationFrame(() => (e.target as HTMLInputElement).blur()); }
            }}
            placeholder="Titre du cours"
            aria-label="Titre du cours"
            maxLength={200}
            autoComplete="off"
          />
        ) : (
          saved && <div className="lp-title__static">{saved}</div>
        )}
        {flash && <span className="lp-title__saved">Enregistré</span>}
        {editable && !saved && boardTitle && (
          <button type="button" className="wtt__link lp-title__suggest" onClick={() => { setDraft(boardTitle); save(boardTitle); }}>
            Reprendre « {boardTitle} »
          </button>
        )}
      </div>
      {previous && (
        <div className="lp-prev" title={previous.source === 'board' ? 'Nom du tableau posé sur ce cours' : undefined}>
          <span className="lp-prev__label">Cours précédent · {shortDate(previous.startsAt)}</span>
          <span className="lp-prev__title">{previous.title}</span>
        </div>
      )}
    </>
  );
}
