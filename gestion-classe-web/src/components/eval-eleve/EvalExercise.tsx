/**
 * Les exercices de la page du QR (`/e#<jeton>`, lot 2) : QCM, vrai ou faux, remettre dans l'ordre,
 * comparer à un modèle. Corrigés dans le téléphone, une explication à chaque réponse, pas de note.
 * `onDone` prévient la page à chaque essai ; elle garde le fait et le meilleur score (lib/evalPage.ts).
 * Un exercice compte quand il est réussi, en autant d'essais qu'il faut : après une erreur, le QCM
 * donne l'explication sans montrer la bonne réponse, et l'élève réessaie.
 */
import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import {
  checkOrder, initialOrder, judgeAffirmation, moveItem,
  type ModeleExercise, type OrdreExercise, type PublicExercise, type QcmExercise, type VraiFauxAnswer, type VraiFauxExercise,
} from '../../lib/evalPage';

interface Props {
  exercise: PublicExercise;
  /** Exercice réussi : il compte. */
  done: boolean;
  /** Exercice déjà essayé, réussi ou non. */
  tried?: boolean;
  /** Essai terminé ; `score` de 0 à 1, absent pour un modèle. */
  onDone: (score?: number) => void;
}

export function EvalExercise({ exercise, done, tried = false, onDone }: Props) {
  /** Réussi après s'être trompé : on le dit, c'est ce qui fait progresser. */
  const [fixed, setFixed] = useState(false);
  const attempt = (score?: number) => {
    if (score === 1 && tried && !done) setFixed(true);
    onDone(score);
  };
  const consigne = typeof exercise.consigne === 'string' ? exercise.consigne : exercise.type === 'vrai_faux' ? 'Vrai ou faux ?' : '';
  return (
    <section className="ee-ex" aria-label={consigne || 'Exercice'}>
      <div className="ee-ex__top">
        <p className="ee-ex__consigne">{consigne}</p>
        {done && <span className="ee-ex__done">{exercise.type === 'modele' ? 'Fait' : 'Réussi'}</span>}
        {!done && tried && <span className="ee-ex__done ee-ex__done--retry">À réessayer</span>}
      </div>
      {exercise.type === 'qcm' && <Qcm ex={exercise as QcmExercise} onDone={attempt} />}
      {exercise.type === 'vrai_faux' && <VraiFaux ex={exercise as VraiFauxExercise} onDone={attempt} />}
      {exercise.type === 'ordre' && <Ordre ex={exercise as OrdreExercise} onDone={attempt} />}
      {exercise.type === 'modele' && <Modele ex={exercise as ModeleExercise} onDone={attempt} />}
      {fixed && <p className="ee-fixed" role="status">Tu as corrigé ton erreur.</p>}
    </section>
  );
}

function Qcm({ ex, onDone }: { ex: QcmExercise; onDone: Props['onDone'] }) {
  const [chosen, setChosen] = useState<number | null>(null);
  const answered = chosen !== null;
  const right = chosen === ex.bonne;

  const choose = (i: number) => {
    if (answered) return;
    setChosen(i);
    onDone(i === ex.bonne ? 1 : 0);
  };

  return (
    <>
      {ex.choix.map((c, i) => {
        // Après une erreur, la bonne réponse n'est pas montrée : l'élève lit l'explication et réessaie
        const cls = i !== chosen ? '' : right ? ' ee-btn--right' : ' ee-btn--wrong';
        return (
          <button key={i} type="button" className={`ee-btn${cls}`} disabled={answered} aria-pressed={chosen === i} onClick={() => choose(i)}>
            {c}
          </button>
        );
      })}
      {answered && (
        <p className={`ee-feedback ${right ? 'ee-feedback--right' : 'ee-feedback--wrong'}`} role="status">
          {right ? 'Juste.' : ex.explication ? 'Pas tout à fait. Lis l’explication, puis réessaie.' : 'Pas tout à fait. Relis ta correction, puis réessaie.'}
          {ex.explication && <span>{ex.explication}</span>}
        </p>
      )}
      {answered && !right && (
        <button type="button" className="ee-btn ee-btn--quiet" onClick={() => setChosen(null)}>Réessayer</button>
      )}
    </>
  );
}

function VraiFaux({ ex, onDone }: { ex: VraiFauxExercise; onDone: Props['onDone'] }) {
  const blank = (): VraiFauxAnswer[] => ex.affirmations.map(() => ({ vrai: null, correction: null }));
  const [answers, setAnswers] = useState<VraiFauxAnswer[]>(blank);
  const verdicts = ex.affirmations.map((a, i) => judgeAffirmation(a, answers[i]));
  const finished = verdicts.every((v) => v !== 'unanswered' && v !== 'pending');

  const answer = (i: number, change: Partial<VraiFauxAnswer>) => {
    const next = answers.map((a, j) => (j === i ? { ...a, ...change } : a));
    setAnswers(next);
    const after = ex.affirmations.map((a, j) => judgeAffirmation(a, next[j]));
    if (after.every((v) => v !== 'unanswered' && v !== 'pending')) {
      onDone(after.filter((v) => v === 'right').length / after.length);
    }
  };

  return (
    <>
      {ex.affirmations.map((a, i) => {
        const v = verdicts[i];
        const given = answers[i];
        const goodCorrection = a.corrections && a.bonne !== undefined ? a.corrections[a.bonne] : undefined;
        return (
          <div key={i} className="ee-aff">
            <p className="ee-aff__text">{a.texte}</p>
            <div className="ee-row">
              {[true, false].map((value) => {
                const cls = given.vrai === null ? '' : value === a.vrai ? ' ee-btn--right' : given.vrai === value ? ' ee-btn--wrong' : '';
                return (
                  <button key={String(value)} type="button" className={`ee-btn${cls}`} disabled={given.vrai !== null} aria-pressed={given.vrai === value} onClick={() => answer(i, { vrai: value })}>
                    {value ? 'Vrai' : 'Faux'}
                  </button>
                );
              })}
            </div>
            {(v === 'pending' || (given.correction !== null && a.corrections)) && (
              <>
                <p className="ee-aff__ask">Quelle correction est juste ?</p>
                {a.corrections!.map((c, k) => {
                  const cls = given.correction === null ? '' : k === a.bonne ? ' ee-btn--right' : given.correction === k ? ' ee-btn--wrong' : '';
                  return (
                    <button key={k} type="button" className={`ee-btn${cls}`} disabled={given.correction !== null} onClick={() => answer(i, { correction: k })}>
                      {c}
                    </button>
                  );
                })}
              </>
            )}
            {v === 'right' && <p className="ee-feedback ee-feedback--right" role="status">Juste.{a.explication && <span>{a.explication}</span>}</p>}
            {v === 'trap' && (
              <p className="ee-feedback ee-feedback--wrong" role="status">
                Ce n’est pas faux, mais cela ne suffit pas : il faut dire ce qui est juste.
                {goodCorrection && <span>{goodCorrection}</span>}
              </p>
            )}
            {v === 'wrong' && (
              <p className="ee-feedback ee-feedback--wrong" role="status">
                {given.vrai !== a.vrai ? `Non : cette affirmation est ${a.vrai ? 'vraie' : 'fausse'}.` : 'Pas cette correction.'}
                {!a.vrai && goodCorrection && <span>{goodCorrection}</span>}
                {a.explication && <span>{a.explication}</span>}
              </p>
            )}
          </div>
        );
      })}
      {finished && ex.explication && <p className="ee-feedback ee-feedback--info">{ex.explication}</p>}
      {finished && verdicts.some((v) => v !== 'right') && (
        <button type="button" className="ee-btn ee-btn--quiet" onClick={() => setAnswers(blank())}>Recommencer</button>
      )}
    </>
  );
}

const placesText = (right: number, total: number): string =>
  right === 0 ? 'Aucun élément à la bonne place.' : `${right} élément${right > 1 ? 's' : ''} sur ${total} à la bonne place.`;

function Ordre({ ex, onDone }: { ex: OrdreExercise; onDone: Props['onDone'] }) {
  const [order, setOrder] = useState<number[]>(() => initialOrder(ex));
  const [checked, setChecked] = useState<boolean[] | null>(null);
  const [solution, setSolution] = useState(false);
  const allRight = checked?.every(Boolean) ?? false;

  const verify = () => {
    const result = checkOrder(order);
    setChecked(result);
    onDone(result.filter(Boolean).length / result.length);
  };

  return (
    <>
      <ol className="ee-order">
        {order.map((item, place) => (
          <li key={item} className={checked ? (checked[place] ? 'is-right' : 'is-wrong') : ''}>
            <span className="ee-order__text">{ex.elements[item]}</span>
            <button type="button" className="ee-order__move" aria-label="Monter" disabled={place === 0 || checked !== null} onClick={() => setOrder(moveItem(order, place, -1))}>
              <ChevronUp size={20} aria-hidden />
            </button>
            <button type="button" className="ee-order__move" aria-label="Descendre" disabled={place === order.length - 1 || checked !== null} onClick={() => setOrder(moveItem(order, place, 1))}>
              <ChevronDown size={20} aria-hidden />
            </button>
          </li>
        ))}
      </ol>
      {!checked && <button type="button" className="ee-btn ee-btn--main" onClick={verify}>Vérifier</button>}
      {checked && (
        <p className={`ee-feedback ${allRight ? 'ee-feedback--right' : 'ee-feedback--wrong'}`} role="status">
          {allRight ? 'C’est le bon ordre.' : placesText(checked.filter(Boolean).length, checked.length)}
          {allRight && ex.explication && <span>{ex.explication}</span>}
        </p>
      )}
      {checked && !allRight && (
        <div className="ee-row">
          <button type="button" className="ee-btn ee-btn--quiet" onClick={() => setChecked(null)}>Réessayer</button>
          <button type="button" className="ee-btn ee-btn--quiet" onClick={() => setSolution(true)}>Voir la solution</button>
        </div>
      )}
      {solution && (
        <div className="ee-feedback ee-feedback--info">
          <ol className="ee-solution">{ex.elements.map((e, i) => <li key={i}>{e}</li>)}</ol>
          {ex.explication && <span>{ex.explication}</span>}
        </div>
      )}
    </>
  );
}

function Modele({ ex, onDone }: { ex: ModeleExercise; onDone: Props['onDone'] }) {
  const [shown, setShown] = useState(false);
  const [ticks, setTicks] = useState<boolean[]>(() => ex.points.map(() => false));
  const [compared, setCompared] = useState(false);

  if (!shown) {
    return (
      <>
        <p className="ee-paper">Écris ta réponse sur ton cahier, puis compare-la au modèle.</p>
        <button type="button" className="ee-btn ee-btn--main" onClick={() => setShown(true)}>J’ai écrit ma réponse</button>
      </>
    );
  }
  return (
    <>
      <blockquote className="ee-model">{ex.modele}</blockquote>
      <p className="ee-aff__ask">Vérifie ta réponse :</p>
      {ex.points.map((p, i) => (
        <label key={i} className="ee-check">
          <input type="checkbox" checked={ticks[i]} onChange={(e) => setTicks(ticks.map((t, j) => (j === i ? e.target.checked : t)))} />
          <span>{p}</span>
        </label>
      ))}
      {!compared ? (
        <button type="button" className="ee-btn ee-btn--main" onClick={() => { setCompared(true); onDone(); }}>J’ai comparé ma réponse</button>
      ) : (
        <p className="ee-feedback ee-feedback--info" role="status">
          {ticks.every(Boolean) ? 'Ta réponse contient tout.' : 'Complète ta réponse sur ton cahier avec ce qui manque.'}
        </p>
      )}
    </>
  );
}
