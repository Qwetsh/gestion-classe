/**
 * Suivi des exercices d'entraînement d'une éval (PLAN_remediation_qr.md § 12) : qui a travaillé ses
 * priorités, et jusqu'à quand le bonus se gagne. Ouvert depuis l'en-tête de la colonne « Bonus
 * entr. » du carnet.
 *
 * Volontairement court : priorités terminées, exercices réussis sur exercices faits, bonus, jour du
 * dernier exercice. Pas de journal des visites ni des essais : le serveur ne garde que le fait et le
 * meilleur score de chaque exercice. Un exercice fait mais pas réussi se lit dans l'écart entre les
 * deux nombres.
 */
import { useEffect, useState } from 'react';
import { Modal } from '../Modal';
import {
  bonusCellText, bonusKey, fetchBonusUntil, fetchTrainingBonuses, saveBonusUntil,
  type SavedBonuses, type TrainingFollow,
} from '../../lib/trainingBonus';

type Assessment = { id: string; series_id: string | null; name: string };

const day = (iso: string | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
};

export function TrainingFollowDialog({ userId, assessment, students, saved, onClose }: {
  userId: string;
  assessment: Assessment;
  students: readonly { id: string; pseudo: string }[];
  /** Bonus enregistrés du carnet (points et origine). */
  saved: SavedBonuses;
  onClose: () => void;
}) {
  const [follow, setFollow] = useState<Map<string, TrainingFollow> | null>(null);
  const [until, setUntil] = useState<string>('');
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    Promise.all([fetchTrainingBonuses(assessment), fetchBonusUntil(assessment.id)]).then(
      ([f, u]) => { if (alive) { setFollow(f); setUntil(u ?? ''); } },
      () => { if (alive) setError(true); },
    );
    return () => { alive = false; };
  }, [assessment]);

  const saveUntil = async (value: string) => {
    setUntil(value);
    setStatus('saving');
    try {
      await saveBonusUntil(userId, assessment.id, value === '' ? null : value);
      setStatus('saved');
    } catch {
      setStatus('error');
    }
  };

  const rows = follow ? students.filter((s) => follow.has(s.id)) : [];
  const started = rows.filter((s) => (follow!.get(s.id)!.exercices ?? 0) > 0).length;
  const cell = { padding: '6px 10px', borderBottom: '1px solid var(--border)', fontSize: 13, fontVariantNumeric: 'tabular-nums' as const };
  const head = { ...cell, fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textAlign: 'right' as const, whiteSpace: 'nowrap' as const };

  return (
    <Modal isOpen onClose={onClose} title={`Exercices d’entraînement — ${assessment.name}`} size="2xl">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <label htmlFor="bonus-until" style={{ fontSize: 13, fontWeight: 600 }}>Le bonus se gagne jusqu’au</label>
          <input
            id="bonus-until" type="date" value={until} disabled={follow === null}
            onChange={(e) => { void saveUntil(e.target.value); }}
            style={{ padding: '6px 8px', border: '1px solid var(--border-strong)', borderRadius: 6, fontSize: 13, background: 'var(--surface)', color: 'var(--text)' }}
          />
          {until !== '' && (
            <button type="button" onClick={() => { void saveUntil(''); }} style={{ fontSize: 13, color: 'var(--indigo-ink)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}>
              Retirer la date
            </button>
          )}
          <span role="status" style={{ fontSize: 12, color: status === 'error' ? 'var(--neg)' : 'var(--text-dim)' }}>
            {status === 'saving' ? 'Enregistrement…' : status === 'saved' ? 'Enregistré.' : status === 'error' ? 'Date non enregistrée.' : ''}
          </span>
        </div>
        <p style={{ margin: 0, fontSize: 12, color: 'var(--text-dim)' }}>
          {until === ''
            ? 'Sans date limite, un élève peut encore gagner du bonus tant que son QR est valable : sa note peut changer après un conseil de classe.'
            : 'Ce jour compris. Ensuite les bonus ne bougent plus ; les exercices restent ouverts aux élèves, et tu peux toujours changer un bonus dans le carnet.'}
        </p>

        {error && <p role="alert" style={{ margin: 0, fontSize: 13, color: 'var(--neg)' }}>Impossible de lire le suivi pour le moment.</p>}
        {!error && follow === null && <p style={{ margin: 0, fontSize: 13, color: 'var(--text-dim)' }}>Chargement…</p>}
        {follow !== null && rows.length === 0 && (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-dim)' }}>Aucun élève de cette classe n’a de priorités pour cette évaluation.</p>
        )}
        {follow !== null && rows.length > 0 && (
          <>
            <p style={{ margin: 0, fontSize: 13 }}>
              {started === 0 ? 'Aucun élève n’a encore commencé.' : `${started} élève${started > 1 ? 's' : ''} sur ${rows.length} ${started > 1 ? 'ont' : 'a'} commencé.`}
            </p>
            <div style={{ maxHeight: '50vh', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ ...head, textAlign: 'left' }}>Élève</th>
                    <th style={head} title="Priorités dont tous les exercices de la page sont réussis">Priorités terminées</th>
                    <th style={head} title="Exercices réussis sur exercices faits : l’écart, ce sont les exercices essayés mais pas réussis">Réussis / faits</th>
                    <th style={head}>Bonus</th>
                    <th style={head}>Dernier exercice</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((s) => {
                    const f = follow.get(s.id)!;
                    const bonus = saved.get(bonusKey(assessment.id, s.id));
                    return (
                      <tr key={s.id}>
                        <td style={cell}>{s.pseudo}</td>
                        <td style={{ ...cell, textAlign: 'right' }}>{f.terminees.length} / {f.priorites.length}</td>
                        <td style={{ ...cell, textAlign: 'right', color: f.exercices === 0 ? 'var(--text-dim)' : undefined }}>{f.exercices === 0 ? '—' : `${f.reussis} / ${f.exercices}`}</td>
                        <td style={{ ...cell, textAlign: 'right', fontStyle: bonus?.source === 'manuel' ? 'italic' : undefined }} title={bonus?.source === 'manuel' ? 'Fixé à la main' : undefined}>
                          {bonus ? bonusCellText(bonus) : '—'}
                        </td>
                        <td style={{ ...cell, textAlign: 'right', color: 'var(--text-muted)' }}>{day(f.derniere) || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
