import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useHomeData } from '../HomeDataContext';
import { formatTime, getInitials, shortGroup } from '../homeHelpers';
import { sameDay, type PlacedLesson } from '../../../lib/timetable/weekView';
import type { WeekSession } from '../../../lib/timetable/enrichmentQueries';
import { noteForLesson } from '../../../lib/timetable/lessonNotesQueries';
import { boardForLesson } from '../../../lib/timetable/lessonBoardsQueries';
import { LessonRow, type RowId } from './lesson/LessonRow';
import { LessonTitle } from './lesson/LessonTitle';
import { NoteRow } from './lesson/NoteRow';
import { BoardRow } from './lesson/BoardRow';
import { JournalRow } from './lesson/JournalRow';

const POPOVER_WIDTH = 340;
const MARGIN = 8;

/** Une fenêtre ouverte depuis la fiche (choix d'activité, copie, confirmation) la laisse ouverte. */
const DIALOG = '.gc-modal, .gc-overlay';

/**
 * Fiche d'un cours de l'emploi du temps (accueil) : titre du cours et rappel du précédent, puis une
 * ligne par sujet (note, tableau, cahier de texte, élèves à surveiller) qui dit où en est la
 * préparation ; un clic déplie la ligne pour agir. Les choix longs s'ouvrent dans une fenêtre.
 */
export function LessonPopover({
  lesson, session, anchor, now, color, onClose, onManageLinks,
}: {
  lesson: PlacedLesson;
  /** séance rattachée à ce cours (cf. assignSessions) */
  session: WeekSession | null;
  anchor: DOMRect;
  now: Date;
  color: string;
  onClose: () => void;
  onManageLinks: () => void;
}) {
  const { alertsByClass, lessonNotes, lessonBoards } = useHomeData();
  const ref = useRef<HTMLDivElement>(null);

  const past = lesson.end < now;
  const current = lesson.start <= now && lesson.end > now;
  const canceled = lesson.status === 'canceled';
  const note = noteForLesson(lessonNotes, lesson);
  const lessonBoard = boardForLesson(lessonBoards, lesson);
  const alerts = lesson.classId && !past && !canceled ? (alertsByClass.get(lesson.classId) ?? []) : [];

  // Le jour du cours, une note pas encore vue est dépliée d'office
  const [openRow, setOpenRow] = useState<RowId | null>(
    () => (note?.content && !note.done && !past && sameDay(lesson.start, now) ? 'note' : null),
  );
  const toggle = (row: RowId) => setOpenRow(prev => (prev === row ? null : row));

  // À droite du cours s'il y a la place, sinon à gauche ; toujours dans la fenêtre.
  // Mesure après chaque rendu (la fiche grandit quand une ligne se déplie), appliquée au style.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = anchor.right + MARGIN;
    if (left + POPOVER_WIDTH > vw - MARGIN) left = anchor.left - POPOVER_WIDTH - MARGIN;
    left = Math.max(MARGIN, Math.min(left, vw - POPOVER_WIDTH - MARGIN));
    const top = Math.max(MARGIN, Math.min(anchor.top, vh - h - MARGIN));
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  });

  // Fermeture : Échap, clic ailleurs, défilement ou redimensionnement (l'ancre bouge)
  useEffect(() => {
    const dialogOpen = () => !!document.querySelector(DIALOG);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !dialogOpen()) onClose(); };
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (ref.current?.contains(target) || target.closest('.wtt__lesson') || target.closest(DIALOG)) return;
      // Un texte en cours de frappe ne se perd pas sur un clic malheureux
      if (ref.current?.querySelector('textarea:focus')) return;
      onClose();
    };
    const onMove = () => { if (!dialogOpen()) onClose(); };
    // Défiler dans la fiche, ou dans une fenêtre ouverte depuis elle, ne la ferme pas
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && ref.current?.contains(e.target)) return;
      if (dialogOpen()) return;
      onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('resize', onMove);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('resize', onMove);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [onClose]);

  const title = lesson.className
    ? lesson.groupName ? `${lesson.className} · ${shortGroup(lesson.groupName)}` : lesson.className
    : lesson.label;
  const day = lesson.start.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const when = sameDay(lesson.start, now) ? "Aujourd'hui" : day.charAt(0).toUpperCase() + day.slice(1);
  const showLaunch = (current || (!past && sameDay(lesson.start, now))) && !canceled;

  // Portail : un ancêtre transformé (grille de l'accueil) fausserait le position: fixed
  return createPortal(
    <div
      ref={ref}
      className="wtt-pop lp"
      role="dialog"
      aria-label={`Cours ${title}`}
      style={{ left: -9999, top: -9999, width: POPOVER_WIDTH, ['--lesson-color' as string]: color }}
    >
      <div className="lp-head">
        <div className="lp-head__class">
          {title}
          {current && <span className="wtt__badge wtt__badge--live">En cours</span>}
          {canceled && <span className="wtt__badge wtt__badge--neg">Annulé</span>}
          {lesson.status === 'modified' && <span className="wtt__badge">Modifié</span>}
        </div>
        <div className="lp-head__when">
          {when} · {formatTime(lesson.start)} – {formatTime(lesson.end)}
          {lesson.room && <> · {lesson.room}</>}
          {lesson.subject && <> · <span style={{ textTransform: 'capitalize' }}>{lesson.subject.toLowerCase()}</span></>}
        </div>
        <button type="button" className="wtt-pop__close lp-head__close" onClick={onClose} aria-label="Fermer">×</button>
        {lesson.classId && (
          <LessonTitle
            lesson={lesson}
            note={note}
            editable={!past && !canceled}
            boardTitle={lessonBoard?.title ?? null}
          />
        )}
      </div>

      {!lesson.classId ? (
        <div className="wtt-pop__section">
          <p className="wtt-pop__muted">Ce cours n'est relié à aucune de vos classes.</p>
          <button type="button" className="wtt__link" onClick={onManageLinks}>Modifier la correspondance</button>
        </div>
      ) : (
        <>
          {session ? (
            <div className="wtt-pop__section">
              <div className="lp-sub">Séance enregistrée</div>
              {session.topic && <div className="wtt-pop__topic">{session.topic}</div>}
              <div className="wtt-pop__counts">
                <span className="wtt__count wtt__count--pos">+{session.pos} bonus</span>
                <span className="wtt__count wtt__count--neg">−{session.neg} malus</span>
                <span className="wtt__count">{session.abs} abs.</span>
              </div>
              <Link to={`/sessions/${session.id}`} className="wtt-pop__action">Voir la séance</Link>
            </div>
          ) : past && !canceled ? (
            <div className="wtt-pop__section">
              <p className="wtt-pop__muted">Aucune séance enregistrée sur ce créneau.</p>
            </div>
          ) : null}

          <div className="lp-rows">
            {!canceled && (
              <NoteRow
                lesson={lesson}
                note={note}
                past={past}
                current={current}
                open={openRow === 'note'}
                onToggle={() => toggle('note')}
              />
            )}
            <BoardRow
              lesson={lesson}
              past={past}
              canceled={canceled}
              hasTitle={!!note?.title}
              open={openRow === 'board'}
              onToggle={() => toggle('board')}
              onClose={onClose}
            />
            {!canceled && (
              <JournalRow
                lesson={lesson}
                title={title}
                past={past}
                open={openRow === 'journal'}
                onToggle={() => toggle('journal')}
                onClose={onClose}
              />
            )}
            {alerts.length > 0 && (
              <LessonRow
                label="À surveiller"
                summary={<>
                  {alerts.length} élève{alerts.length > 1 ? 's' : ''}
                  <span className="lp-row__summary--muted"> · {alerts.slice(0, 3).map(a => a.pseudo.split(' ')[0]).join(', ')}{alerts.length > 3 ? '…' : ''}</span>
                </>}
                open={openRow === 'alerts'}
                onToggle={() => toggle('alerts')}
              >
                {alerts.map(a => (
                  <Link key={a.id} to={`/students?class=${lesson.classId}&student=${a.id}`} className="wtt-pop__student">
                    <span className="dash__avatar" style={{ width: 26, height: 26, fontSize: 11 }}>{getInitials(a.pseudo)}</span>
                    <span style={{ minWidth: 0 }}>
                      <span className="wtt-pop__student-name">{a.pseudo}</span>
                      <span className="wtt-pop__muted">{a.reason}</span>
                    </span>
                  </Link>
                ))}
              </LessonRow>
            )}
          </div>

          <div className="lp-foot">
            {showLaunch && (
              lessonBoard ? (
                <Link to={`/classe?board=${lessonBoard.boardId}`} className="wtt-pop__btn wtt-pop__btn--primary" title={lessonBoard.isCourse
                  ? 'Ouvre l’écran de classe ; le cours s’affiche quand la séance démarre sur le téléphone, qui le fait avancer'
                  : 'Ouvre l’écran de classe ; le tableau s’affiche quand la séance démarre sur le téléphone'}>
                  Lancer la séance
                </Link>
              ) : (
                <Link to="/classe" className="wtt-pop__btn wtt-pop__btn--primary">Mode classe</Link>
              )
            )}
            <Link to={`/classes?class=${lesson.classId}`} className="wtt__link wtt__link--muted">Plan de classe</Link>
            <Link to={`/students?class=${lesson.classId}`} className="wtt__link wtt__link--muted">Élèves</Link>
          </div>
        </>
      )}
    </div>,
    document.body,
  );
}
