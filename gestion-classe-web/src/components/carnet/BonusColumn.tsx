import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import {
  bonusCellText,
  bonusKey,
  fetchBonusColumns,
  fetchSavedBonuses,
  parseBonusCell,
  resetBonus,
  saveManualBonus,
  type SavedBonus,
  type SavedBonuses,
} from '../../lib/trainingBonus';

/**
 * Carnet : colonne « Bonus entraînement » (migration 112, demande de Thomas du 14/12/2026), à droite
 * de chaque éval qui a des exercices de remédiation. Le bonus se remplit tout seul quand l'élève
 * termine ses priorités sur la page de son QR (0,5 par priorité, 1,5 au plus) et s'ajoute à la note
 * dans la moyenne (20 au plus).
 *
 * La case se modifie : une valeur tapée est gardée telle quelle (le calcul automatique ne la change
 * plus) ; une case vidée revient au calcul.
 */

type Assessment = { id: string; series_id: string | null; name: string };

/** Bonus enregistrés des évals affichées et évals qui ont une colonne de bonus. */
export function useTrainingBonuses(userId: string, assessments: readonly Assessment[], onError: (message: string) => void) {
  const [saved, setSaved] = useState<SavedBonuses>(new Map());
  const [columns, setColumns] = useState<Set<string>>(new Set());

  useEffect(() => {
    let alive = true;
    if (assessments.length === 0) {
      setSaved(new Map());
      setColumns(new Set());
      return;
    }
    // Le bonus n'empêche pas d'afficher la grille : il arrive après.
    (async () => {
      const s = await fetchSavedBonuses({ assessmentIds: assessments.map((a) => a.id) });
      const c = await fetchBonusColumns(assessments, s);
      if (alive) { setSaved(s); setColumns(c); }
    })().catch(() => { if (alive) { setSaved(new Map()); setColumns(new Set()); } });
    return () => { alive = false; };
  }, [assessments]);

  const save = useCallback(async (assessment: Assessment, studentId: string, text: string): Promise<boolean> => {
    const value = parseBonusCell(text);
    if (value === undefined) return false;
    const key = bonusKey(assessment.id, studentId);
    try {
      const next: SavedBonus | undefined = value === null
        ? await resetBonus(userId, assessment, studentId)
        : await saveManualBonus(userId, assessment.id, studentId, value);
      setSaved((prev) => {
        const m = new Map(prev);
        if (next) m.set(key, next);
        else m.delete(key);
        return m;
      });
      return true;
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Bonus non enregistré');
      return false;
    }
  }, [userId, onError]);

  return { saved, columns, save };
}

const TITLE = 'Bonus d’entraînement : 0,5 point par priorité terminée sur la page du QR, tous ses exercices réussis (1,5 au plus), ajouté à la note dans la moyenne (20 au plus).';

export function BonusHeader({ assessment, style, onOpen }: {
  assessment: Assessment;
  style: CSSProperties;
  /** Ouvre le suivi des exercices de l'éval (qui a travaillé, date limite du bonus). */
  onOpen: (assessment: Assessment) => void;
}) {
  return (
    <th
      style={{ ...style, minWidth: 64, maxWidth: 80, textAlign: 'right', verticalAlign: 'top', fontWeight: 400 }}
      title={`${assessment.name} — ${TITLE}\nTaper une valeur la fixe ; vider la case revient au calcul.\nCliquer sur l’en-tête : suivi des exercices et date limite.`}
    >
      <button
        type="button" className="gc-colhead__meta" onClick={() => onOpen(assessment)}
        style={{ whiteSpace: 'normal', background: 'none', border: 'none', padding: 0, font: 'inherit', color: 'var(--indigo-ink)', cursor: 'pointer', textAlign: 'right', textDecoration: 'underline dotted' }}
      >
        Bonus entr.
      </button>
    </th>
  );
}

export function BonusCell({ assessment, student, bonus, onSave, style }: {
  assessment: Assessment;
  student: { id: string; pseudo: string };
  bonus: SavedBonus | undefined;
  onSave: (assessment: Assessment, studentId: string, text: string) => Promise<boolean>;
  style: CSSProperties;
}) {
  const shown = bonusCellText(bonus);
  const [draft, setDraft] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const manual = bonus?.source === 'manuel';

  const commit = async () => {
    if (draft === null) return;
    if (draft.trim() === shown || (draft.trim() === '' && !bonus)) { setDraft(null); return; }
    const ok = await onSave(assessment, student.id, draft);
    setBad(!ok);
    if (ok) setDraft(null);
  };

  return (
    <td style={{ ...style, padding: 0 }}>
      <input
        value={draft ?? shown}
        onChange={(e) => { setDraft(e.target.value); setBad(false); }}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={() => { void commit(); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') { setDraft(null); setBad(false); }
        }}
        inputMode="decimal"
        placeholder="·"
        aria-label={`${student.pseudo} — bonus d’entraînement, ${assessment.name}`}
        title={bad
          ? 'Un nombre de 0 à 20 (par exemple 1,5), ou vide pour revenir au calcul.'
          : manual ? 'Fixé à la main : le calcul automatique ne le change plus. Vider la case pour y revenir.' : TITLE}
        style={{
          width: '100%', boxSizing: 'border-box', textAlign: 'right', padding: '0 10px', height: 35,
          border: 'none', outline: 'none', fontSize: 12, fontVariantNumeric: 'tabular-nums',
          background: bad ? 'var(--neg-soft)' : 'transparent',
          color: bad ? 'var(--neg)' : manual ? 'var(--indigo-ink)' : 'var(--pos)',
          fontStyle: manual ? 'italic' : 'normal',
        }}
      />
    </td>
  );
}
