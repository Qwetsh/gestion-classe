/**
 * La séance d'une éval, telle que l'élève la voit : sa correction, ses priorités avec un anneau
 * d'avancement chacune, ses exercices, et le bonus d'entraînement enregistré. Affichée par la page
 * du QR (`/e#<jeton>`) et par l'espace élève.
 *
 * Ce qui est fêté, c'est une priorité terminée (tous ses exercices réussis) : une feuille courte,
 * une vibration quand le téléphone le permet, et la priorité suivante. Rien d'autre à collectionner,
 * aucun classement, rien qui dépende de la note (PLAN_remediation_qr.md § 12).
 */
import { useState } from 'react';
import { Check } from 'lucide-react';
import { EvalExercise } from './EvalExercise';
import { EvalCorrectionCard } from './EvalCorrectionCard';
import type { EvalSessionState } from './useEvalSession';
import {
  BONUS_PER_PRIORITY, bonusText, exerciseSucceeded, finishedKeys, isPageExercise, paperOnly, priorityJustFinished, sections, shortDate,
  souciIntro, souciProgress,
  type BonusInfo, type EvalCorrection, type OpenView, type Progress, type PublicSouci,
} from '../../lib/evalPage';

const STUDENT_SPACE = `${import.meta.env.BASE_URL}eleve`;

function formatDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Les états d'une séance : ouverture, panne, lien qui ne vaut plus, pas encore disponible, ouverte. */
export function EvalSessionView({ session, standalone }: {
  session: EvalSessionState;
  /** Page du QR, hors de l'espace élève : elle renvoie vers lui pour la note. */
  standalone: boolean;
}) {
  const { loaded } = session;
  if (loaded.kind === 'loading') return <p className="ee__note">Ouverture…</p>;
  if (loaded.kind === 'error') {
    return (
      <p className="ee__message" role="alert">
        <strong>{loaded.error === 'network' ? 'Pas de connexion.' : 'La page ne répond pas pour le moment.'}</strong>
        {loaded.error === 'network' ? 'Vérifie ta connexion à Internet, puis recharge la page.' : 'Réessaie dans quelques minutes.'}
      </p>
    );
  }
  const view = loaded.view;
  if (view.state === 'expired') {
    return standalone ? (
      <>
        <p className="ee__message" role="alert">
          <strong>Ce lien n’est plus valable.</strong>
          Passe par ton espace élève, avec ton code.
        </p>
        <a className="ee__link" href={STUDENT_SPACE}>Aller à mon espace élève</a>
      </>
    ) : (
      <p className="ee__message" role="alert">
        <strong>Cette séance n’est plus ouverte.</strong>
        Ta note et ta correction restent dans tes évaluations.
      </p>
    );
  }
  if (view.state === 'pending') {
    return (
      <p className="ee__message" role="status">
        <strong>Pas encore disponible.</strong>
        {standalone
          ? 'Ton professeur ouvrira cette page après la correction en classe. Reviens plus tard avec le même QR code.'
          : 'Ton professeur ouvrira cette séance après la correction en classe.'}
      </p>
    );
  }
  return (
    <OpenPage
      view={view} progress={session.progress} onDone={session.markDone} unsent={session.unsent} bonus={session.bonus}
      loadCorrection={session.loadCorrection} standalone={standalone}
    />
  );
}

/** La règle, et ce que le bonus devient, en une phrase que l'élève peut croire : rien n'est promis. */
function bonusRule(bonus: BonusInfo | undefined): string {
  const rule = 'Un exercice compte quand il est réussi. Tu peux réessayer autant de fois que tu veux.';
  // Bonus fixé par le professeur, ou serveur qui n'en dit rien : la page ne parle pas de points
  if (!bonus || bonus.gagne === null) return rule;
  if (bonus.clos) return `${rule} Le bonus de ce devoir est clos${bonus.jusquau ? ` depuis le ${shortDate(bonus.jusquau)}` : ''} : tu peux continuer à t’entraîner.`;
  const until = bonus.jusquau ? `, jusqu’au ${shortDate(bonus.jusquau)} inclus` : '';
  return `${rule} Chaque priorité terminée te rapporte ${bonusText(BONUS_PER_PRIORITY).slice(1)} point de bonus sur ce devoir${until}.`;
}

interface Celebration { souci: PublicSouci; next: PublicSouci | null; all: boolean }

export function OpenPage({ view, progress, onDone, unsent = false, bonus, loadCorrection, standalone = true }: {
  view: OpenView;
  progress: Progress;
  onDone: (id: string, score?: number) => void;
  /** Des exercices faits n'ont pas encore pu partir au serveur. */
  unsent?: boolean;
  /** Bonus enregistré par le serveur ; absent, la page ne parle pas de points. */
  bonus?: BonusInfo;
  /** Lecture de la correction (lot 5) ; absente, la rubrique « Ma correction » n'apparaît pas. */
  loadCorrection?: () => Promise<EvalCorrection>;
  /** Page du QR, hors de l'espace élève : elle renvoie vers lui pour la note. */
  standalone?: boolean;
}) {
  const remediation = view.remediation;
  const groups = remediation ? sections(remediation) : null;
  const date = formatDate(view.evaluation.date);
  const [celebration, setCelebration] = useState<Celebration | null>(null);
  const finished = remediation ? new Set(finishedKeys(remediation, progress)) : new Set<string>();

  const done = (id: string, score?: number) => {
    const key = remediation && groups ? priorityJustFinished(remediation, progress, id, score) : null;
    if (key && groups) {
      const souci = groups.priorites.find((s) => s.cle === key);
      const left = groups.priorites.filter((s) => s.cle !== key && !finished.has(s.cle) && souciProgress(s, progress).total > 0);
      if (souci) {
        setCelebration({ souci, next: left[0] ?? null, all: left.length === 0 });
        // Retour sous le doigt, là où le téléphone le permet (pas sur iPhone)
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate([30, 60, 30]);
      }
    }
    onDone(id, score);
  };

  const openNext = (souci: PublicSouci) => {
    setCelebration(null);
    const card = document.getElementById(`ee-souci-${souci.cle}`);
    if (card instanceof HTMLDetailsElement) {
      card.open = true;
      card.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    }
  };

  const total = groups?.priorites.length ?? 0;
  const gained = bonus && bonus.gagne !== null && bonus.gagne > 0 ? bonus.gagne : null;
  return (
    <>
      <div>
        <h1 className="ee__hello">{view.prenom ? `Bonjour ${view.prenom}` : 'Bonjour'}</h1>
        <p className="ee__eval">{[view.evaluation.nom, date].filter(Boolean).join(' · ')}</p>
      </div>

      {view.correction && loadCorrection && <EvalCorrectionCard load={loadCorrection} />}

      {!remediation || !groups ? (
        <p className="ee__message">Pas d’exercices pour cette évaluation pour l’instant.</p>
      ) : (
        <>
          {remediation.trie && total > 0 && (
            <>
              <h2 className="ee__h2">Tes priorités</h2>
              <p className="ee-sum" role="status">
                <span>{finished.size === 0 ? `${total} priorité${total > 1 ? 's' : ''} à travailler` : `${finished.size} priorité${finished.size > 1 ? 's' : ''} sur ${total} terminée${finished.size > 1 ? 's' : ''}`}</span>
                {gained !== null && <span className="ee-sum__bonus">Bonus gagné : {bonusText(gained)}</span>}
              </p>
              <p className="ee__note">{bonusRule(bonus)}</p>
              {groups.priorites.map((s, i) => (
                <SouciCard key={s.cle} souci={s} rank={i + 1} open={i === 0} progress={progress} onDone={done} />
              ))}
            </>
          )}
          {groups.autres.length > 0 && (
            <>
              <h2 className="ee__h2">{remediation.trie ? 'Tous les exercices' : 'Les exercices'}</h2>
              {groups.autres.map((s) => <SouciCard key={s.cle} souci={s} rank={null} open={false} progress={progress} onDone={done} />)}
            </>
          )}
        </>
      )}

      {unsent && (
        <p className="ee__message" role="status">
          <strong>Pas de connexion.</strong>
          Tes exercices terminés n’ont pas encore été envoyés à ton professeur. {standalone ? 'Ils le seront à ta prochaine visite.' : 'Retrouve du réseau avant de fermer cette page.'}
        </p>
      )}
      {standalone && <a className="ee__link" href={STUDENT_SPACE}>Voir ma note et mon détail</a>}
      <p className="ee__note">
        {standalone ? 'Ta note est sur ta feuille et dans ton espace élève (avec ton code).' : ''}
        {remediation ? ' Ton professeur voit les exercices que tu termines ici, pas tes réponses.' : ''}
      </p>

      {celebration && (
        <PriorityDoneSheet
          celebration={celebration} unsent={unsent}
          earns={!!bonus && bonus.gagne !== null && !bonus.clos}
          onNext={openNext} onClose={() => setCelebration(null)}
        />
      )}
    </>
  );
}

/** Feuille « Priorité terminée » : ce qui vient d'être fait, ce que cela rapporte, et la suite. */
function PriorityDoneSheet({ celebration, earns, unsent, onNext, onClose }: {
  celebration: Celebration;
  /** Le bonus est ouvert et calculé d'après les exercices : cette priorité rapporte des points. */
  earns: boolean;
  unsent: boolean;
  onNext: (souci: PublicSouci) => void;
  onClose: () => void;
}) {
  const { souci, next, all } = celebration;
  return (
    <div className="ee-sheet" role="dialog" aria-modal="true" aria-labelledby="ee-sheet-title" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="ee-sheet__panel">
        <span className="ee-sheet__badge" aria-hidden><Check size={34} strokeWidth={3} /></span>
        <h2 id="ee-sheet-title" className="ee-sheet__title">{all ? 'Toutes tes priorités sont terminées !' : 'Priorité terminée !'}</h2>
        <p className="ee-sheet__what">{souci.titre}</p>
        {earns && (
          <p className="ee-sheet__bonus">
            <strong>{bonusText(BONUS_PER_PRIORITY)} de bonus sur ce devoir</strong>
            {unsent && <span>Il sera enregistré dès que tu retrouveras du réseau.</span>}
          </p>
        )}
        {next && <button type="button" className="ee-btn ee-btn--main" autoFocus onClick={() => onNext(next)}>Priorité suivante : {next.titre}</button>}
        <button type="button" className={`ee-btn ${next ? 'ee-btn--quiet' : 'ee-btn--main'}`} autoFocus={!next} onClick={onClose}>{next ? 'Plus tard' : 'Fermer'}</button>
      </div>
    </div>
  );
}

/** Anneau d'avancement d'un souci : exercices réussis sur exercices de la page. */
function Ring({ done, total }: { done: number; total: number }) {
  const radius = 15;
  const length = 2 * Math.PI * radius;
  const full = done === total;
  return (
    <span className={`ee-ring${full ? ' ee-ring--done' : ''}`} role="img" aria-label={`${done} exercice${done > 1 ? 's' : ''} réussi${done > 1 ? 's' : ''} sur ${total}`}>
      <svg viewBox="0 0 36 36" aria-hidden>
        <circle className="ee-ring__track" cx="18" cy="18" r={radius} />
        <circle className="ee-ring__bar" cx="18" cy="18" r={radius} strokeDasharray={length} strokeDashoffset={length * (1 - done / total)} />
      </svg>
      <span className="ee-ring__text" aria-hidden>{full ? <Check size={16} strokeWidth={3} /> : `${done}/${total}`}</span>
    </span>
  );
}

function SouciCard({ souci, rank, open, progress, onDone }: {
  souci: PublicSouci;
  rank: number | null;
  open: boolean;
  progress: Progress;
  onDone: (id: string, score?: number) => void;
}) {
  const count = souciProgress(souci, progress);
  const paper = paperOnly(souci);
  const doc = souci.document as { titre?: string; entetes?: string[]; lignes?: string[][]; note?: string } | undefined;
  return (
    <details id={`ee-souci-${souci.cle}`} className="ee-souci" open={open}>
      <summary>
        {rank !== null && <span className="ee-souci__rank" aria-label={`Priorité ${rank}`}>{rank}</span>}
        <span className="ee-souci__head">
          <span className="ee-souci__title">{souci.titre}</span>
          <br />
          <span className="ee-souci__skill">{souci.competence}</span>
        </span>
        {count.total > 0 && <Ring done={count.done} total={count.total} />}
      </summary>
      <div className="ee-souci__body">
        <p className="ee-souci__intro">{souciIntro(souci)}</p>
        {souci.rappel && <p className="ee-souci__rappel">{souci.rappel}</p>}
        {doc && (doc.lignes?.length ?? 0) > 0 && (
          <div>
            <table className="ee-doc">
              {doc.titre && <caption>{doc.titre}</caption>}
              {doc.entetes && <thead><tr>{doc.entetes.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>}
              <tbody>{doc.lignes!.map((l, i) => <tr key={i}>{l.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
            </table>
            {doc.note && <p className="ee-doc__note">{doc.note}</p>}
          </div>
        )}
        {souci.exercices.filter(isPageExercise).map((e) => (
          <EvalExercise key={e.id} exercise={e} done={exerciseSucceeded(e, progress)} tried={!!progress[e.id]?.done} onDone={(score) => onDone(e.id, score)} />
        ))}
        {paper > 0 && (
          <p className="ee-paper">
            {paper === 1 ? 'Un exercice de ce souci se fait pour l’instant sur le livret papier.' : `${paper} exercices de ce souci se font pour l’instant sur le livret papier.`}
          </p>
        )}
      </div>
    </details>
  );
}
