import { createPortal } from 'react-dom';
import { Modal } from '../../../Modal';
import { useAuth } from '../../../../hooks/useAuth';
import type { PlacedLesson } from '../../../../lib/timetable/weekView';
import { lessonDisplayName } from '../../../../lib/timetable/lessonBoardsQueries';
import { formatTime } from '../../homeHelpers';
import { ActivityPicker, type LinkedActivity, type PickedActivity } from '../ActivityPicker';

/**
 * Choisir une activité de la bibliothèque pour un cours, dans une fenêtre au centre de l'écran
 * (la fiche du cours est trop étroite pour lire une liste) :
 * - `link` : le cours reçoit une copie de l'activité ou de sa correction ;
 * - `white` : un tableau blanc s'ouvre au nom de l'activité (ou vide).
 */
export function ActivityDialog({
  mode, lesson, level, last, busy, onLink, onPick, onEmpty, onClose,
}: {
  mode: 'link' | 'white';
  lesson: PlacedLesson;
  level: string | null;
  last: { title: string } | null;
  busy: boolean;
  onLink: (target: LinkedActivity) => void;
  onPick: (activity: PickedActivity) => void;
  onEmpty: () => void;
  onClose: () => void;
}) {
  const { user } = useAuth();
  if (!user) return null;
  const day = lesson.start.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const title = `${mode === 'link' ? 'Lier une activité' : 'Tableau blanc : quelle activité ?'} · ${lessonDisplayName(lesson)}`;

  // Portail : la fiche du cours défile et a sa propre position fixe
  return createPortal(
    <Modal isOpen onClose={busy ? () => {} : onClose} title={title} size="2xl" zIndex={70}>
      <p className="wtt-pop__muted" style={{ marginBottom: 10 }}>
        {day} à {formatTime(lesson.start)}{level ? ` · bibliothèque ${level}` : ''}
      </p>
      <ActivityPicker
        userId={user.id}
        level={level}
        last={last}
        busy={busy}
        inDialog
        onLink={mode === 'link' ? onLink : undefined}
        onPick={mode === 'white' ? onPick : undefined}
        onEmpty={mode === 'white' ? onEmpty : undefined}
        onCancel={onClose}
      />
    </Modal>,
    document.body,
  );
}
