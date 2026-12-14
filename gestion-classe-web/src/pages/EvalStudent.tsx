/**
 * Page du QR code personnel de la fiche de correction : `/e#<jeton>` (PLAN_remediation_qr.md, lot 2).
 *
 * Sans compte. Le jeton est après le # : il ne part jamais dans une adresse, seulement dans le corps
 * de l'appel à la fonction serveur eval-eleve, qui vérifie les verrous de l'éval à chaque fois et
 * ne rend jamais la note (elle est sur la feuille, et derrière le code de l'élève dans /eleve).
 *
 * « Tes priorités » (trois soucis au plus) puis « Tous les exercices ». Ce que l'élève a fait est
 * gardé dans son téléphone, et chaque exercice terminé part au serveur (fait, meilleur score) pour
 * le professeur ; ce qui n'a pas pu partir repart à la visite suivante. Un exercice compte quand il
 * est réussi, en autant d'essais qu'il faut (compteur de chaque souci, bonus d'entraînement). « Ma correction » (lot 5) :
 * le cours de correction de l'éval au format téléphone, chargé quand l'élève ouvre la rubrique.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EvalExercise } from '../components/eval-eleve/EvalExercise';
import { EvalCorrectionCard } from '../components/eval-eleve/EvalCorrectionCard';
import { setSeededUrlsOnly } from '../lib/boardMedia';
import {
  EvalPageError, exerciseSucceeded, fetchEvalCorrection, fetchEvalView, isPageExercise, loadProgress, mergeServerDone, paperOnly, progressKey, recordDone, saveProgress, sections,
  sendEvalProgress, souciIntro, souciProgress, tokenFromHash, unsentItems,
  type EvalCorrection, type EvalView, type OpenView, type Progress, type PublicSouci,
} from '../lib/evalPage';
import '../styles/eval-eleve.css';

type Loaded = { kind: 'view'; view: EvalView } | { kind: 'error'; error: EvalPageError['kind'] } | { kind: 'loading' };

const STUDENT_SPACE = `${import.meta.env.BASE_URL}eleve`;

function formatDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function EvalStudent() {
  const token = useMemo(() => tokenFromHash(window.location.hash), []);
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  const [key, setKey] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress>({});
  /** Des exercices faits n'ont pas pu partir au serveur (pas de réseau) : ils repartiront. */
  const [unsent, setUnsent] = useState(false);
  /** L'envoi est possible : page ouverte, avec des exercices. */
  const canSend = useRef(false);

  // L'adresse porte le jeton : ni indexation, ni adresse transmise à un site ouvert depuis la page
  useEffect(() => {
    const metas = [['robots', 'noindex, nofollow'], ['referrer', 'no-referrer']].map(([name, content]) => {
      const meta = document.createElement('meta');
      meta.name = name;
      meta.content = content;
      document.head.appendChild(meta);
      return meta;
    });
    const before = document.title;
    document.title = 'Ma correction';
    return () => { for (const meta of metas) meta.remove(); document.title = before; };
  }, []);

  // Seules les adresses d'images fournies par le serveur servent (comme la version couleur des QR)
  useEffect(() => {
    setSeededUrlsOnly(true);
    return () => setSeededUrlsOnly(false);
  }, []);

  const loadCorrection = useCallback(() => fetchEvalCorrection(token ?? ''), [token]);

  useEffect(() => {
    // Jeton absent ou mal formé (adresse recopiée à la main) : même message qu'un lien qui ne vaut plus, sans appel
    if (!token) { setLoaded({ kind: 'view', view: { state: 'expired' } }); return; }
    let cancelled = false;
    fetchEvalView(token).then(
      (view) => { if (!cancelled) setLoaded({ kind: 'view', view }); },
      (err: unknown) => { if (!cancelled) setLoaded({ kind: 'error', error: err instanceof EvalPageError ? err.kind : 'server' }); },
    );
    void progressKey(token).then((k) => { if (!cancelled) { setKey(k); setProgress(loadProgress(k)); } });
    return () => { cancelled = true; };
  }, [token]);

  const send = useCallback((items: { id: string; score?: number }[]) => {
    if (!token || !canSend.current || items.length === 0) return;
    sendEvalProgress(token, items).then(
      (faits) => {
        // Page refermée entre-temps (lien coupé, corrections retenues) : plus rien à envoyer
        if (faits === null) canSend.current = false;
        setUnsent(false);
      },
      () => setUnsent(true),
    );
  }, [token]);

  // Page ouverte : ce que le serveur sait fait rejoint le téléphone, ce que le téléphone a de plus part
  const view = loaded.kind === 'view' ? loaded.view : null;
  useEffect(() => {
    if (!view || view.state !== 'open' || !view.remediation || !key) return;
    canSend.current = true;
    const faits = view.faits ?? [];
    const reussis = view.reussis ?? [];
    const merged = mergeServerDone(loadProgress(key), faits, reussis);
    saveProgress(key, merged);
    setProgress(merged);
    const known = new Set(view.remediation.soucis.flatMap((s) => s.exercices.map((e) => e.id)));
    send(unsentItems(merged, new Set(faits), known, new Set(reussis)));
  }, [view, key, send]);

  const markDone = useCallback((id: string, score?: number) => {
    setProgress((before) => {
      const next = recordDone(before, id, score);
      if (key) saveProgress(key, next);
      return next;
    });
    send([score === undefined ? { id } : { id, score }]);
  }, [key, send]);

  return (
    <div className="ee">
      <div className="ee__col">
        <div className="ee__brand">Gestion Classe · Ma correction</div>
        {loaded.kind === 'loading' && <p className="ee__note">Ouverture…</p>}
        {loaded.kind === 'error' && (
          <p className="ee__message" role="alert">
            <strong>{loaded.error === 'network' ? 'Pas de connexion.' : 'La page ne répond pas pour le moment.'}</strong>
            {loaded.error === 'network' ? 'Vérifie ta connexion à Internet, puis recharge la page.' : 'Réessaie dans quelques minutes.'}
          </p>
        )}
        {loaded.kind === 'view' && loaded.view.state === 'expired' && (
          <>
            <p className="ee__message" role="alert">
              <strong>Ce lien n’est plus valable.</strong>
              Passe par ton espace élève, avec ton code.
            </p>
            <a className="ee__link" href={STUDENT_SPACE}>Aller à mon espace élève</a>
          </>
        )}
        {loaded.kind === 'view' && loaded.view.state === 'pending' && (
          <p className="ee__message" role="status">
            <strong>Pas encore disponible.</strong>
            Ton professeur ouvrira cette page après la correction en classe. Reviens plus tard avec le même QR code.
          </p>
        )}
        {loaded.kind === 'view' && loaded.view.state === 'open' && (
          <OpenPage view={loaded.view} progress={progress} onDone={markDone} unsent={unsent} loadCorrection={token ? loadCorrection : undefined} />
        )}
      </div>
    </div>
  );
}

export function OpenPage({ view, progress, onDone, unsent = false, loadCorrection }: {
  view: OpenView;
  progress: Progress;
  onDone: (id: string, score?: number) => void;
  /** Des exercices faits n'ont pas encore pu partir au serveur. */
  unsent?: boolean;
  /** Lecture de la correction (lot 5) ; absente, la rubrique « Ma correction » n'apparaît pas. */
  loadCorrection?: () => Promise<EvalCorrection>;
}) {
  const groups = view.remediation ? sections(view.remediation) : null;
  const date = formatDate(view.evaluation.date);
  return (
    <>
      <div>
        <h1 className="ee__hello">{view.prenom ? `Bonjour ${view.prenom}` : 'Bonjour'}</h1>
        <p className="ee__eval">{[view.evaluation.nom, date].filter(Boolean).join(' · ')}</p>
      </div>

      {view.correction && loadCorrection && <EvalCorrectionCard load={loadCorrection} />}

      {!view.remediation || !groups ? (
        <p className="ee__message">Pas d’exercices pour cette évaluation pour l’instant.</p>
      ) : (
        <>
          {view.remediation.trie && groups.priorites.length > 0 && (
            <>
              <h2 className="ee__h2">Tes priorités</h2>
              <p className="ee__note">Un exercice compte quand il est réussi. Tu peux réessayer autant de fois que tu veux.</p>
              {groups.priorites.map((s, i) => (
                <SouciCard key={s.cle} souci={s} rank={i + 1} open={i === 0} progress={progress} onDone={onDone} />
              ))}
            </>
          )}
          {groups.autres.length > 0 && (
            <>
              <h2 className="ee__h2">{view.remediation.trie ? 'Tous les exercices' : 'Les exercices'}</h2>
              {groups.autres.map((s) => <SouciCard key={s.cle} souci={s} rank={null} open={false} progress={progress} onDone={onDone} />)}
            </>
          )}
        </>
      )}

      {unsent && (
        <p className="ee__message" role="status">
          <strong>Pas de connexion.</strong>
          Tes exercices terminés n’ont pas encore été envoyés à ton professeur. Ils le seront à ta prochaine visite.
        </p>
      )}
      <a className="ee__link" href={STUDENT_SPACE}>Voir ma note et mon détail</a>
      <p className="ee__note">
        Ta note est sur ta feuille et dans ton espace élève (avec ton code).
        {view.remediation ? ' Ton professeur voit les exercices que tu termines ici, pas tes réponses.' : ''}
      </p>
    </>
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
    <details className="ee-souci" open={open}>
      <summary>
        {rank !== null && <span className="ee-souci__rank" aria-label={`Priorité ${rank}`}>{rank}</span>}
        <span className="ee-souci__head">
          <span className="ee-souci__title">{souci.titre}</span>
          <br />
          <span className="ee-souci__skill">{souci.competence}</span>
        </span>
        {count.total > 0 && (
          <span className={`ee-souci__count${count.done === count.total ? ' ee-souci__count--done' : ''}`}>{count.done}/{count.total}</span>
        )}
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
