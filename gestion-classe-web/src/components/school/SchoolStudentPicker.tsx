import { useEffect, useState } from 'react';
import { Modal } from '../Modal';
import { useUIFeedback } from '../../contexts/UIFeedbackContext';
import {
  importSchoolStudents, listSchoolClassStudents, schoolErrorMessage, type MyClass, type SchoolClass,
  type SchoolClassStudent,
} from '../../lib/schoolQueries';
import { fetchClassPseudos, pseudoKey } from '../../lib/classImportDedup';

interface Props {
  schoolClass: SchoolClass;
  /** Mes classes rattachées à cette classe du collège (souvent une seule). */
  targets: MyClass[];
  onClose: () => void;
  onImported: () => void;
}

/**
 * « Récupérer les élèves » : liste cochable, rien de coché par défaut (demi-groupes, options),
 * sauf « Tout cocher » explicite. Les élèves récupérés gardent leur code ; leurs aménagements
 * sont recopiés sans être affichés ici, puis chacun gère les siens.
 */
export function SchoolStudentPicker({ schoolClass, targets, onClose, onImported }: Props) {
  const { toast } = useUIFeedback();
  const [students, setStudents] = useState<SchoolClassStudent[] | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState(targets[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  /** Pseudos déjà dans ma classe : un élève importé autrefois par liste n'a pas le même code. */
  const [inClass, setInClass] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!target) return;
    let cancelled = false;
    fetchClassPseudos(target)
      .then((p) => { if (!cancelled) setInClass(new Set(p.map(pseudoKey))); })
      .catch(() => { if (!cancelled) setInClass(new Set()); });
    return () => { cancelled = true; };
  }, [target]);

  useEffect(() => {
    let cancelled = false;
    listSchoolClassStudents(schoolClass.id)
      .then((s) => { if (!cancelled) setStudents(s); })
      .catch((e) => { if (!cancelled) { toast(schoolErrorMessage(e), 'error'); setStudents([]); } });
    return () => { cancelled = true; };
  }, [schoolClass.id, toast]);

  const available = (students ?? []).filter((s) => !s.alreadyMine);
  /** Déjà chez moi (les miens, ou récupérés avant) : comptés, pas listés, pour ne pas les confondre. */
  const mine = (students ?? []).length - available.length;
  const lookalike = (s: SchoolClassStudent) => inClass.has(pseudoKey(s.pseudo));
  const safe = available.filter((s) => !lookalike(s));
  const lookalikes = available.length - safe.length;
  const allChecked = safe.length > 0 && safe.every((s) => checked.has(s.identityId));

  const toggle = (id: string) => setChecked((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const submit = async () => {
    setBusy(true);
    try {
      const r = await importSchoolStudents(target, [...checked]);
      toast(`${r.imported} élève${r.imported > 1 ? 's' : ''} récupéré${r.imported > 1 ? 's' : ''}${r.skipped > 0 ? ` (${r.skipped} déjà chez toi ou plus disponibles)` : ''}.`, 'success');
      onImported();
    } catch (e) {
      toast(schoolErrorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`Récupérer les élèves de la ${schoolClass.name}`}
      size="lg"
      footer={(
        <div className="college-actions" style={{ justifyContent: 'flex-end' }}>
          <button className="btn btn--ghost" onClick={onClose}>Annuler</button>
          <button className="btn btn--primary" disabled={busy || checked.size === 0 || !target} onClick={submit}>
            Récupérer {checked.size > 0 ? `(${checked.size})` : ''}
          </button>
        </div>
      )}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <p className="college-muted">
          Coche les élèves que tu as vraiment (une demi-classe ou une option n’a pas toute la classe). Ils gardent
          leur code élève : un seul code pour tous leurs professeurs.
        </p>
        {targets.length > 1 && (
          <label className="college-field">
            Dans ma classe
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              {targets.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        )}
        {students === null ? (
          <p className="college-muted">Chargement…</p>
        ) : available.length === 0 ? (
          <p className="college-muted">
            {students.length === 0
              ? 'Aucun élève chez tes collègues pour cette classe.'
              : 'Tous les élèves de cette classe sont déjà chez toi.'}
          </p>
        ) : (
          <>
            {lookalikes > 0 && (
              <p className="college-warn">
                {lookalikes} élève{lookalikes > 1 ? 's ont' : ' a'} le même pseudo qu’un élève déjà dans ta classe. C’est sans doute le même enfant,
                créé chez toi avec un autre code : ne le coche pas, il serait en double. « Tout cocher » le laisse de côté ;
                le rapprochement des doublons existants se fera à part.
              </p>
            )}
            <div className="college-actions">
              <button className="btn btn--ghost" onClick={() => setChecked(allChecked ? new Set() : new Set(safe.map((s) => s.identityId)))}>
                {allChecked ? 'Tout décocher' : 'Tout cocher'}
              </button>
              <span className="college-muted">
                {checked.size} sur {available.length}{mine > 0 ? ` · ${mine} déjà chez toi` : ''}
              </span>
            </div>
            <div className="college-picker">
              {available.map((s) => (
                <label key={s.identityId}>
                  <input type="checkbox" checked={checked.has(s.identityId)} onChange={() => toggle(s.identityId)} />
                  {s.pseudo}
                  {lookalike(s) && <span className="college-tag college-tag--wait">même pseudo dans ta classe</span>}
                </label>
              ))}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
