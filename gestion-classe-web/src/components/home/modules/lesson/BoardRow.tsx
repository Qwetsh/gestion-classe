import { useMemo, useState } from 'react';
import type { PlacedLesson } from '../../../../lib/timetable/weekView';
import { lessonNoteKey } from '../../../../lib/timetable/lessonNotesQueries';
import { boardForLesson, type LessonBoard } from '../../../../lib/timetable/lessonBoardsQueries';
import { levelFromClassName } from '../../../../lib/boardsQueries';
import { useHomeData } from '../../HomeDataContext';
import { useUIFeedback } from '../../../../contexts/UIFeedbackContext';
import type { LinkedActivity, PickedActivity } from '../ActivityPicker';
import { LessonRow } from './LessonRow';
import { ActivityDialog } from './ActivityDialog';
import { CopyBoardDialog, type CopyCandidate } from './CopyBoardDialog';

const shortDay = (d: Date) => d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

/**
 * Tableau du cours (migration 065) : créé ici, lié depuis la bibliothèque, copié vers les autres
 * classes du niveau, lancé le jour J. Les choix longs (activité, copie) s'ouvrent dans une fenêtre.
 */
export function BoardRow({
  lesson, past, canceled, hasTitle, open, onToggle, onClose,
}: {
  lesson: PlacedLesson;
  past: boolean;
  canceled: boolean;
  /** Le cours a déjà un titre : poser une activité ne le remplace pas. */
  hasTitle: boolean;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
}) {
  const {
    lastBoardByClass, openBoard, week, now, lessonBoards, nearbyLessonBoards,
    createBoardForLesson, duplicateBoardToLessons, removeBoardForLesson, saveNote,
  } = useHomeData();
  const { toast, confirm } = useUIFeedback();
  const lessonBoard = boardForLesson(lessonBoards, lesson);
  const level = levelFromClassName(lesson.className);
  const lastBoard = lesson.classId ? lastBoardByClass.get(lesson.classId) : undefined;
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<'link' | 'white' | 'copy' | null>(null);

  /** Cours à venir de la semaine affichée, même niveau, autres que celui-ci : cibles de copie. */
  const copyCandidates = useMemo<CopyCandidate[]>(() => {
    if (!level) return [];
    const selfKey = lessonNoteKey(lesson.start, lesson.label);
    return week.days
      .flatMap(d => d.lessons)
      .filter(l => l.classId && l.status !== 'canceled' && l.start > now
        && lessonNoteKey(l.start, l.label) !== selfKey
        && levelFromClassName(l.className) === level)
      .sort((a, b) => a.start.getTime() - b.start.getTime())
      .map(l => ({ lesson: l, key: lessonNoteKey(l.start, l.label), existing: boardForLesson(lessonBoards, l) }));
  }, [week, lessonBoards, level, lesson.start, lesson.label, now]);

  /** Autres tableaux de cours du même niveau, du plus proche au plus lointain : bases à reprendre. */
  const reuseSources = useMemo(() => {
    if (!level || lessonBoard) return [];
    const selfKey = lessonNoteKey(lesson.start, lesson.label);
    return nearbyLessonBoards
      .filter(b => b.level === level && lessonNoteKey(b.startsAt, b.label) !== selfKey)
      .sort((a, b) => Math.abs(a.startsAt.getTime() - lesson.start.getTime()) - Math.abs(b.startsAt.getTime() - lesson.start.getTime()))
      .slice(0, 3);
  }, [nearbyLessonBoards, level, lessonBoard, lesson.start, lesson.label]);

  /** Le cours prend le nom de l'activité posée s'il n'a pas encore de titre (sans bloquer). */
  const titleFrom = (title: string) => {
    if (hasTitle || !title.trim()) return;
    saveNote(lesson, { title }).catch(err => console.error(err));
  };

  const linkActivity = async (target: LinkedActivity) => {
    setBusy(true);
    try {
      await createBoardForLesson(lesson, target.board.id, 'board', target.board.title, target.chapter);
      titleFrom(target.board.title);
      setDialog(null);
      toast(`${target.variant === 'correction' ? 'Correction liée' : 'Activité liée'} au cours.`, 'success');
    } catch (err) {
      console.error(err);
      toast(err instanceof Error ? err.message : 'Impossible de lier l’activité.');
    } finally {
      setBusy(false);
    }
  };

  const createBoard = async (source?: LessonBoard, kind: 'course' | 'board' = 'board', activity?: PickedActivity) => {
    setBusy(true);
    try {
      const lb = await createBoardForLesson(lesson, source?.boardId, kind, activity?.title, activity?.chapter);
      if (activity) titleFrom(activity.title);
      setDialog(null);
      onClose();
      // Un tableau neuf s'ouvre avec l'interface de classe (menu radial, pastille) ; la copie d'un tableau préparé reste en préparation
      openBoard({ id: lb.boardId, title: lb.title, inClass: kind === 'board' && !source });
    } catch (err) {
      console.error(err);
      toast(err instanceof Error ? err.message : 'Impossible de créer le tableau.');
      setBusy(false);
    }
  };

  const duplicate = async (targets: PlacedLesson[]) => {
    if (!lessonBoard || targets.length === 0) return;
    setBusy(true);
    try {
      const { created, failed } = await duplicateBoardToLessons(lessonBoard, targets);
      if (created.length > 0) toast(`Tableau copié pour ${created.length} cours.`, 'success');
      if (failed.length > 0) toast(`Copie impossible pour : ${failed.join(', ')}.`);
      setDialog(null);
    } finally {
      setBusy(false);
    }
  };

  const removeBoard = async () => {
    if (!lessonBoard) return;
    const ok = await confirm({
      title: 'Retirer le tableau de ce cours ?',
      message: `« ${lessonBoard.title} » sera supprimé. Les copies faites pour les autres classes ne sont pas touchées.`,
      confirmLabel: 'Supprimer',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await removeBoardForLesson(lessonBoard);
    } catch (err) {
      console.error(err);
      toast('Impossible de supprimer le tableau.');
    }
  };

  // Rien à montrer pour un cours passé ou annulé sans tableau
  if (!lessonBoard && (past || canceled)) return null;
  const editable = !past && !canceled;

  return (
    <>
      <LessonRow
        label="Tableau"
        summary={lessonBoard ? (open ? '' : lessonBoard.title) : 'À préparer'}
        tone={lessonBoard ? undefined : 'todo'}
        open={open}
        onToggle={onToggle}
      >
        {lessonBoard ? (
          <>
            <button
              type="button"
              className="wtt-pop__board"
              onClick={() => { onClose(); openBoard({ id: lessonBoard.boardId, title: lessonBoard.title }); }}
              title={past ? 'Consulter le tableau préparé' : 'Ouvrir et modifier le tableau'}
            >
              <span className="wtt-pop__board-title">{lessonBoard.title}</span>
              <span className="wtt-pop__muted">
                {lessonBoard.isCourse ? 'Cours rédigé' : 'Tableau blanc'} · modifié le {shortDay(lessonBoard.updatedAt)}
              </span>
            </button>
            {(lessonBoard.isCourse || editable) && (
              <div className="lp-acts">
                {lessonBoard.isCourse && (
                  <button
                    type="button"
                    className="wtt-pop__btn"
                    onClick={() => { onClose(); openBoard({ id: lessonBoard.boardId, title: lessonBoard.title, present: true }); }}
                    title="Essai : voir le cours comme en classe, sans séance — ni télécommande du téléphone, ni plan de classe, et rien n’est gardé. Pour faire cours : « Lancer la séance »"
                  >
                    ▶ Essayer
                  </button>
                )}
                {editable && copyCandidates.length > 0 && (
                  <button type="button" className="wtt__link" onClick={() => setDialog('copy')} disabled={busy}>
                    Copier pour les autres {level}…
                  </button>
                )}
                {editable && (
                  <button type="button" className="wtt__link wtt__link--muted" onClick={removeBoard} disabled={busy}>
                    Retirer du cours
                  </button>
                )}
              </div>
            )}
          </>
        ) : (
          <>
            <button type="button" className="lp-choice" onClick={() => setDialog('link')} disabled={busy}
              title="Pose sur ce cours le tableau déjà préparé d'une activité de la bibliothèque (activité ou correction), écrans compris">
              <span>Lier une activité</span><small>de la bibliothèque, ou sa correction</small>
            </button>
            <button type="button" className="lp-choice" onClick={() => setDialog('white')} disabled={busy}
              title="Pages 16:9 pour écrire en direct : on choisit d'abord l'activité">
              <span>Tableau blanc</span><small>pages 16:9 en direct</small>
            </button>
            <button type="button" className="lp-choice" onClick={() => createBoard(undefined, 'course')} disabled={busy}
              title="Rédigé comme dans Word, imprimable en A4">
              <span>{busy && !dialog ? 'Création…' : 'Rédiger un cours'}</span><small>imprimable en A4</small>
            </button>
            {lastBoard && (
              <>
                <span className="wtt-pop__muted lp-sub">Dernier tableau projeté avec la classe :</span>
                <button
                  type="button"
                  className="wtt-pop__board"
                  onClick={() => { onClose(); openBoard({ id: lastBoard.boardId, title: lastBoard.title }); }}
                  title="Ouvrir le tableau"
                >
                  <span className="wtt-pop__board-title">{lastBoard.title}</span>
                  <span className="wtt-pop__muted">
                    {lastBoard.chapter ? `${lastBoard.chapter} · ` : ''}le {shortDay(lastBoard.usedAt)}
                  </span>
                </button>
              </>
            )}
            {reuseSources.length > 0 && (
              <>
                <span className="wtt-pop__muted lp-sub">Ou partir d’une copie du tableau de :</span>
                {reuseSources.map(b => (
                  <button key={b.id} type="button" className="wtt__link" style={{ alignSelf: 'flex-start', textAlign: 'left' }} onClick={() => createBoard(b)} disabled={busy}>
                    {b.title}
                  </button>
                ))}
              </>
            )}
          </>
        )}
      </LessonRow>

      {(dialog === 'link' || dialog === 'white') && (
        <ActivityDialog
          mode={dialog}
          lesson={lesson}
          level={level}
          last={lastBoard ? { title: lastBoard.title } : null}
          busy={busy}
          onLink={linkActivity}
          onPick={activity => createBoard(undefined, 'board', activity)}
          onEmpty={() => createBoard(undefined, 'board')}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'copy' && lessonBoard && (
        <CopyBoardDialog
          board={lessonBoard}
          lesson={lesson}
          level={level}
          candidates={copyCandidates}
          busy={busy}
          onCopy={duplicate}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
}
