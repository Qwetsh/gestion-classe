import { useState } from 'react';
import type { PlacedLesson } from '../../../../lib/timetable/weekView';
import type { LessonNote } from '../../../../lib/timetable/lessonNotesQueries';
import { useHomeData } from '../../HomeDataContext';
import { useUIFeedback } from '../../../../contexts/UIFeedbackContext';
import { LessonRow } from './LessonRow';

/**
 * « Note pour ce cours » : écrite à l'avance, rappelée au moment du cours (accueil + téléphone).
 * Fermée par défaut : « Ajouter une note » ; une note existante se lit, se marque vue, se modifie.
 */
export function NoteRow({
  lesson, note, past, current, open, onToggle,
}: {
  lesson: PlacedLesson;
  note: LessonNote | null;
  past: boolean;
  current: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const { saveNote, setNoteDone } = useHomeData();
  const { toast } = useUIFeedback();
  const content = note?.content ?? '';
  const [draft, setDraft] = useState(content);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!content && past) return null;

  const submit = async (value: string) => {
    setSaving(true);
    try {
      await saveNote(lesson, { content: value });
      setDraft(value.trim());
      setEditing(false);
      if (!value.trim()) onToggle();
    } catch (err) {
      console.error(err);
      toast('Impossible d’enregistrer la note.');
    } finally {
      setSaving(false);
    }
  };

  const writing = !past && (editing || !content);
  const first = content.split('\n')[0];
  const summary = !content ? 'Ajouter une note' : open && !writing ? '' : first;
  const tone = !content ? 'muted' : note?.done ? 'done' : undefined;

  return (
    <LessonRow
      label="Note"
      summary={summary}
      tone={tone}
      open={open}
      live={!!content && !note?.done && current}
      onToggle={() => { setEditing(false); setDraft(content); onToggle(); }}
    >
      {writing ? (
        <>
          <textarea
            className="wtt-pop__note-input"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            placeholder="Ex. : rendre les copies, interro 10 min, faire passer Léa à l’oral…"
            rows={3}
            autoFocus
            onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit(draft); }}
          />
          <div className="lp-acts lp-acts--end">
            {content && (
              <button type="button" className="wtt-pop__btn" onClick={() => submit('')} disabled={saving}>Supprimer</button>
            )}
            <button type="button" className="wtt-pop__btn" onClick={() => { setDraft(content); setEditing(false); if (!content) onToggle(); }} disabled={saving}>
              Annuler
            </button>
            <button
              type="button"
              className="wtt-pop__btn wtt-pop__btn--primary"
              onClick={() => submit(draft)}
              disabled={saving || draft.trim() === content}
            >
              {saving ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </div>
          <span className="wtt-pop__muted">Rappelée sur le téléphone au début du cours. Ctrl + Entrée pour enregistrer.</span>
        </>
      ) : note && (
        <>
          <div className={`wtt-pop__note ${note.done ? 'wtt-pop__note--done' : ''}`}>{content}</div>
          {!past && (
            <div className="lp-acts">
              <button
                type="button"
                className="wtt__link"
                onClick={() => setNoteDone(note, !note.done).catch(() => toast('Impossible de mettre à jour la note.'))}
                title={note.done ? 'Remettre en avant' : 'Ne plus mettre en avant'}
              >
                {note.done ? 'Remettre en avant' : 'Vu'}
              </button>
              <button type="button" className="wtt__link wtt__link--muted" onClick={() => { setDraft(content); setEditing(true); }}>Modifier</button>
            </div>
          )}
        </>
      )}
    </LessonRow>
  );
}
