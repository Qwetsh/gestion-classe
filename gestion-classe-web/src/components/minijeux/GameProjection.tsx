import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FORM_LABEL, VERBS, mistakeKind } from '../../lib/minijeux/verbs';
import type { FormToReview } from '../../lib/minijeux/followUp';

/**
 * Les formes à reprendre, projetées une par une : la question, puis la réponse et l'erreur la plus
 * fréquente. Aucun nom, aucun nombre d'élèves : la classe ne doit pas chercher de qui l'on parle.
 */
export function GameProjection({ forms, onClose }: { forms: FormToReview[]; onClose: () => void }) {
  /** Deux temps par question : pair, la question ; impair, la réponse. */
  const [step, setStep] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const last = forms.length * 2 - 1;
  const form = forms[Math.floor(step / 2)];
  const answered = step % 2 === 1;
  const verb = VERBS.get(form.question)!;
  const wrong = form.erreurs.find((e) => mistakeKind(form.question, form.forme, e.donne) !== null)?.donne;

  const next = useCallback(() => { if (step < last) setStep(step + 1); else onClose(); }, [step, last, onClose]);
  const back = useCallback(() => setStep((s) => Math.max(0, s - 1)), []);

  useEffect(() => {
    const el = root.current;
    el?.focus();
    // plein écran refusé (tablette, réglage) : la fenêtre entière suffit
    el?.requestFullscreen?.().catch(() => {});
    return () => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ([' ', 'Enter', 'ArrowRight', 'PageDown'].includes(e.key)) { e.preventDefault(); next(); }
      else if (['ArrowLeft', 'PageUp'].includes(e.key)) { e.preventDefault(); back(); }
      else if (e.key === 'Escape') onClose();
    };
    // Échap quitte d'abord le plein écran du navigateur, sans prévenir la page
    let wasFull = false;
    const onFull = () => { if (document.fullscreenElement) wasFull = true; else if (wasFull) onClose(); };
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFull);
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('fullscreenchange', onFull); };
  }, [next, back, onClose]);

  return createPortal(
    <div ref={root} className="mj-show" role="dialog" aria-modal="true" aria-label="Questions projetées" tabIndex={-1} onClick={next}>
      <div className="mj-show__count">{Math.floor(step / 2) + 1} / {forms.length}</div>
      <div className="mj-show__body">
        <p className="mj-show__verb">{verb.base}</p>
        <p className="mj-show__meaning">{verb.meaning}</p>
        <p className="mj-show__ask">{FORM_LABEL[form.forme]}</p>
        <p className={`mj-show__answer ${answered ? 'is-shown' : ''}`}>{answered ? form.expected : '?'}</p>
        <p className="mj-show__wrong">{answered && wrong && <>et non <s>{wrong}</s></>}</p>
      </div>
      <div className="mj-show__bar" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={back} disabled={step === 0}>Précédent</button>
        <button type="button" onClick={next}>{!answered ? 'Montrer la réponse' : step < last ? 'Question suivante' : 'Terminer'}</button>
        <button type="button" onClick={onClose}>Fermer</button>
      </div>
    </div>,
    document.body,
  );
}
