import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from '../../../Modal';
import type { PlacedLesson } from '../../../../lib/timetable/weekView';
import { lessonDisplayName, type LessonBoard } from '../../../../lib/timetable/lessonBoardsQueries';
import { formatTime } from '../../homeHelpers';

export interface CopyCandidate {
  lesson: PlacedLesson;
  key: string;
  /** Tableau déjà posé sur ce cours : pas de copie possible. */
  existing: LessonBoard | null;
}

/** Cochés d'office : le premier cours à venir de chaque classe (ou demi-groupe) sans tableau. */
function defaultChecked(lesson: PlacedLesson, candidates: CopyCandidate[]): Set<string> {
  const seen = new Set<string>([`${lesson.classId}|${lesson.groupId ?? ''}`]);
  const checked = new Set<string>();
  for (const c of candidates) {
    const group = `${c.lesson.classId}|${c.lesson.groupId ?? ''}`;
    if (seen.has(group)) continue;
    seen.add(group);
    if (!c.existing) checked.add(c.key);
  }
  return checked;
}

/** Copier le tableau d'un cours vers les autres cours du niveau de la semaine affichée. */
export function CopyBoardDialog({
  board, lesson, level, candidates, busy, onCopy, onClose,
}: {
  board: LessonBoard;
  lesson: PlacedLesson;
  level: string | null;
  candidates: CopyCandidate[];
  busy: boolean;
  onCopy: (targets: PlacedLesson[]) => void;
  onClose: () => void;
}) {
  const [checked, setChecked] = useState<Set<string>>(() => defaultChecked(lesson, candidates));
  const targets = candidates.filter(c => checked.has(c.key) && !c.existing);

  return createPortal(
    <Modal
      isOpen
      onClose={busy ? () => {} : onClose}
      title={`Copier pour les autres ${level ?? 'classes'}`}
      size="md"
      zIndex={70}
      footer={
        <div className="lp-acts lp-acts--end">
          <button type="button" className="wtt-pop__btn" onClick={onClose} disabled={busy}>Annuler</button>
          <button
            type="button"
            className="wtt-pop__btn wtt-pop__btn--primary"
            onClick={() => onCopy(targets.map(c => c.lesson))}
            disabled={busy || targets.length === 0}
          >
            {busy ? 'Copie…' : `Copier pour ${targets.length} cours`}
          </button>
        </div>
      }
    >
      <p className="wtt-pop__muted" style={{ marginBottom: 8 }}>
        « {board.title} » : même base pour ces cours ; chaque copie se modifie ensuite à part.
      </p>
      <div className="wtt-pop__dup">
        {candidates.map(c => (
          <label key={c.key} className={`wtt-pop__dup-row ${c.existing ? 'is-disabled' : ''}`}>
            <input
              type="checkbox"
              checked={!c.existing && checked.has(c.key)}
              disabled={!!c.existing || busy}
              onChange={e => setChecked(prev => {
                const next = new Set(prev);
                if (e.target.checked) next.add(c.key); else next.delete(c.key);
                return next;
              })}
            />
            <span className="wtt-pop__dup-name">{lessonDisplayName(c.lesson)}</span>
            <span className="wtt-pop__muted">
              {c.existing ? 'a déjà un tableau' : `${c.lesson.start.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric' })} · ${formatTime(c.lesson.start)}`}
            </span>
          </label>
        ))}
      </div>
    </Modal>,
    document.body,
  );
}
