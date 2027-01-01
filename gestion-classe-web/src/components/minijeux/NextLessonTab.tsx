import { useMemo, useState } from 'react';
import { formsToReview, neverPlayed, participation, studentsToSee, typicalMistake, type ClassFollowUp } from '../../lib/minijeux/followUp';
import { FORM_LABEL, VERBS, mistakeKind } from '../../lib/minijeux/verbs';
import { GameProjection } from './GameProjection';

/** L'écran à lire en deux minutes avant d'entrer en classe : quoi reprendre, et qui aller voir. */
export function NextLessonTab({ data, periodLabel, onWiden }: { data: ClassFollowUp; periodLabel: string; onWiden: (() => void) | null }) {
  const [projecting, setProjecting] = useState(false);
  const forms = useMemo(() => formsToReview(data), [data]);
  const typical = useMemo(() => typicalMistake(data), [data]);
  const toSee = useMemo(() => studentsToSee(data), [data]);
  const absent = useMemo(() => neverPlayed(data), [data]);
  const { played, inTeam, total } = participation(data);

  if (played === 0) {
    return (
      <div className="mj-empty">
        <p>{periodLabel}, personne n’a joué.</p>
        {onWiden && absent.length < total && <button className="btn btn--ghost" onClick={onWiden}>Voir depuis la rentrée</button>}
        {absent.length === total && <p className="mj-muted">Les élèves ouvrent le jeu, choisissent « J’ai un code » et tapent leur code à 6 chiffres.</p>}
      </div>
    );
  }

  return (
    <>
      <div className="mj-next">
        <section>
          <h2>À reprendre ensemble</h2>
          {typical && <p className="mj-lead">Le plus fréquent : {typical.label} ({typical.count} fois).</p>}
          {forms.length === 0 ? <p className="mj-muted">Aucune forme n’a été ratée par plusieurs élèves.</p> : (
            <>
              <table className="mj-forms">
                <thead><tr><th>Forme</th><th>Élèves qui l’ont ratée</th><th>Ce qu’ils répondent</th></tr></thead>
                <tbody>
                  {forms.map((f) => {
                    const [wrong] = f.erreurs.filter((e) => mistakeKind(f.question, f.forme, e.donne) !== null);
                    return (
                      <tr key={`${f.question}:${f.forme}`}>
                        <td><b>{f.expected}</b><small>{VERBS.get(f.question)?.base}, {FORM_LABEL[f.forme]}</small></td>
                        <td>
                          <span className="mj-ratio">
                            <i aria-hidden="true"><i style={{ width: `${(f.eleves / f.interroges) * 100}%` }} /></i>
                            {f.eleves} sur {f.interroges}
                          </span>
                        </td>
                        <td>{wrong && <><em>{wrong.donne}</em> {wrong.n} fois</>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="mj-actions">
                <button className="btn btn--accent" onClick={() => setProjecting(true)}>
                  {forms.length > 1 ? `Projeter ${forms.length} questions` : 'Projeter la question'}
                </button>
              </div>
            </>
          )}
        </section>

        <section>
          <h2>Élèves à voir</h2>
          {toSee.length === 0 ? <p className="mj-muted">Personne en particulier.</p> : (
            <ul className="mj-see">
              {toSee.map((s) => <li key={s.student_id}><b>{s.pseudo}</b>{s.reason}</li>)}
            </ul>
          )}
          {absent.length > 0 && (
            <div className="mj-aside">
              <h3>{absent.length === 1 ? 'N’a jamais joué' : 'N’ont jamais joué'}</h3>
              <p>{absent.length > 10 ? `${absent.length} élèves sur ${total}` : absent.map((s) => s.pseudo).join(', ')}</p>
            </div>
          )}
        </section>
      </div>
      <p className="mj-foot">{periodLabel}, {played} élève{played > 1 ? 's' : ''} sur {total} {played > 1 ? 'ont' : 'a'} joué{inTeam > 0 && `, dont ${inTeam} en équipe`}.</p>
      {projecting && <GameProjection forms={forms} onClose={() => setProjecting(false)} />}
    </>
  );
}
