import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { PlacedLesson } from '../../../../lib/timetable/weekView';
import { journalForLesson, journalHeadline } from '../../../../lib/timetable/lessonJournalQueries';
import { useHomeData } from '../../HomeDataContext';
import { useUIFeedback } from '../../../../contexts/UIFeedbackContext';
import { LessonRow } from './LessonRow';

/** Cahier de texte du cours : écrit à l'avance ou après le cours, recopié dans Pronote. */
export function JournalRow({
  lesson, title, past, open, onToggle, onClose,
}: {
  lesson: PlacedLesson;
  /** Classe du cours, pour le titre de la fenêtre du cahier. */
  title: string;
  past: boolean;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
}) {
  const { lessonJournal, openJournal, copyJournal } = useHomeData();
  const { toast } = useUIFeedback();
  const journal = journalForLesson(lessonJournal, lesson);
  const [copying, setCopying] = useState(false);

  const copyEntry = async () => {
    if (!journal) return;
    setCopying(true);
    try {
      await copyJournal(journal);
      toast('Entrée copiée : à coller dans Pronote.', 'success');
    } catch (err) {
      console.error(err);
      toast('Impossible de copier l’entrée.');
    } finally {
      setCopying(false);
    }
  };
  const edit = () => { openJournal({ ...lesson, title }); onClose(); };

  const summary = !journal ? 'À écrire' : journal.copiedAt ? 'Recopiée dans Pronote' : 'À recopier dans Pronote';
  // Avant le cours, une entrée pas encore écrite n'est pas un retard
  const tone = !journal ? (past ? 'todo' : 'muted') : journal.copiedAt ? 'ok' : 'todo';

  return (
    <LessonRow label="Cahier" summary={summary} tone={tone} open={open} onToggle={onToggle}>
      {journal ? (
        <>
          <button type="button" className="wtt-pop__board" onClick={edit} title="Lire et retoucher l’entrée">
            <span className="journal-headline">{journalHeadline(journal.content, 140)}</span>
          </button>
          <div className="lp-acts">
            <button
              type="button"
              className={`wtt-pop__btn ${journal.copiedAt ? '' : 'wtt-pop__btn--primary'}`}
              onClick={copyEntry}
              disabled={copying}
              title="Copie le texte pour le coller dans Pronote"
            >
              {copying ? 'Copie…' : 'Copier pour Pronote'}
            </button>
            <Link to={`/cahier-de-texte?class=${lesson.classId}`} className="wtt__link wtt__link--muted">Tout le cahier</Link>
          </div>
        </>
      ) : (
        <div className="lp-acts">
          <button type="button" className="wtt-pop__btn" onClick={edit}>Écrire l’entrée</button>
          <Link to={`/cahier-de-texte?class=${lesson.classId}`} className="wtt__link wtt__link--muted">Tout le cahier</Link>
        </div>
      )}
    </LessonRow>
  );
}
