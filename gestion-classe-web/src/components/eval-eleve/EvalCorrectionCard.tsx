/**
 * « Ma correction » sur la page du QR (`/e#<jeton>`, lot 5) : le cours de correction de l'éval, au
 * format téléphone, chargé seulement quand l'élève ouvre la rubrique (le document est long et la
 * page doit s'ouvrir vite). Même rendu que la version couleur des QR (`CoursePhoneDoc`).
 */
import { useState } from 'react';
import { CoursePhoneDoc } from '../course/CoursePhoneDoc';
import { EvalPageError, type EvalCorrection } from '../../lib/evalPage';

type State =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; error: EvalPageError['kind'] }
  | { kind: 'done'; result: EvalCorrection };

export function EvalCorrectionCard({ load }: { load: () => Promise<EvalCorrection> }) {
  const [state, setState] = useState<State>({ kind: 'idle' });

  const open = () => {
    if (state.kind === 'loading' || (state.kind === 'done' && state.result.state === 'open' && state.result.correction)) return;
    setState({ kind: 'loading' });
    load().then(
      (result) => setState({ kind: 'done', result }),
      (err: unknown) => setState({ kind: 'error', error: err instanceof EvalPageError ? err.kind : 'server' }),
    );
  };

  const result = state.kind === 'done' ? state.result : null;
  const correction = result?.state === 'open' ? result.correction : null;

  return (
    <details className="ee-souci ee-corr" onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) open(); }}>
      <summary>
        <span className="ee-souci__head">
          <span className="ee-souci__title">Ma correction</span>
          <br />
          <span className="ee-souci__skill">La correction du devoir, à relire avec ta copie</span>
        </span>
      </summary>
      <div className="ee-corr__body">
        {state.kind === 'loading' && <p className="ee__note">Ouverture de la correction…</p>}
        {state.kind === 'error' && (
          <p className="ee__message" role="alert">
            <strong>{state.error === 'network' ? 'Pas de connexion.' : 'La correction ne répond pas pour le moment.'}</strong>
            Referme puis rouvre cette rubrique pour réessayer.
          </p>
        )}
        {result && result.state === 'pending' && (
          <p className="ee__message" role="status"><strong>Pas encore disponible.</strong>Reviens plus tard avec le même QR code.</p>
        )}
        {result && result.state === 'expired' && (
          <p className="ee__message" role="alert"><strong>Ce lien n’est plus valable.</strong>Passe par ton espace élève, avec ton code.</p>
        )}
        {result && result.state === 'open' && !correction && (
          <p className="ee__message">La correction n’est pas encore en ligne.</p>
        )}
        {correction && <CoursePhoneDoc doc={correction.doc} title={correction.title} />}
      </div>
    </details>
  );
}
