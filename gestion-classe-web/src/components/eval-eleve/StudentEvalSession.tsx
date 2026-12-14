/**
 * La séance d'une éval ouverte depuis l'espace élève (onglet Notes) : la même que celle du QR de la
 * fiche de correction, en plein écran. L'élève a déjà tapé son code : il sert de clé, par le même
 * chemin serveur et derrière les mêmes verrous que le QR. Rien n'est gardé dans le téléphone.
 */
import { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft } from 'lucide-react';
import { EvalSessionView } from './EvalSession';
import { useEvalSession } from './useEvalSession';
import { setSeededUrlsOnly } from '../../lib/boardMedia';
import type { EvalAccess } from '../../lib/evalPage';
import type { StudentKey } from '../../lib/studentKey';
import '../../styles/eval-eleve.css';

export function StudentEvalSession({ studentKey, assessmentId, onClose }: {
  studentKey: StudentKey;
  assessmentId: string;
  onClose: () => void;
}) {
  const access = useMemo<EvalAccess>(() => ({ key: studentKey, assessmentId }), [studentKey, assessmentId]);
  const session = useEvalSession(access);

  // Plein écran : la page derrière ne défile pas ; seules les images fournies par le serveur servent
  useEffect(() => {
    setSeededUrlsOnly(true);
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { setSeededUrlsOnly(false); document.body.style.overflow = before; };
  }, []);

  // Posée sur la page entière : dans l'espace élève, elle passerait sous la barre de navigation
  return createPortal(
    <div className="ee ee--overlay" role="dialog" aria-modal="true" aria-label="Ma correction et mes exercices">
      <div className="ee__col">
        <button type="button" className="ee__back" onClick={onClose}>
          <ChevronLeft size={20} aria-hidden /> Mes évaluations
        </button>
        <EvalSessionView session={session} standalone={false} />
      </div>
    </div>,
    document.body,
  );
}
