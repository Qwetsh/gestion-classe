/**
 * Dans l'éditeur de cours : les autres originaux de l'activité (documents, correction, fiche…)
 * en aperçu, sans les ouvrir. Une pastille par original sur le bord droit, comme celles du
 * tableau en classe ; un toucher ouvre le panneau à côté de la feuille, en lecture seule.
 *
 * L'activité est retrouvée par lib/activitySuggest (`activitySiblings`) : même niveau, même
 * séquence, même titre au suffixe près. Sans autre original, rien ne s'affiche.
 */
import { useEffect, useMemo, useState } from 'react';
import { listBoards, type Board } from '../../lib/boardsQueries';
import { fetchCourseDoc, type CourseDoc } from '../../lib/course/courseDoc';
import { activitySiblings } from '../../lib/activitySuggest';
import { isEvaluationTitle, variantLabel, type CourseVariant } from '../../lib/courseLibrary';
import { ActivityReader } from '../classroom/ActivityReader';

interface Props {
  userId: string;
  boardId: string;
  title: string;
  level: string | null;
  chapter: string | null;
}

const noop = () => { /* lecture seule */ };

export function CourseSiblings({ userId, boardId, title, level, chapter }: Props) {
  const [boards, setBoards] = useState<Board[] | null>(null);
  const [open, setOpen] = useState<CourseVariant | null>(null);
  const [docs, setDocs] = useState<Map<string, CourseDoc | null>>(new Map());

  useEffect(() => {
    let cancelled = false;
    listBoards(userId).then((b) => { if (!cancelled) setBoards(b); }, () => { if (!cancelled) setBoards([]); });
    return () => { cancelled = true; };
  }, [userId]);

  const siblings = useMemo(
    () => (boards ? activitySiblings(boards, { id: boardId, title, level, chapter }) : []),
    [boards, boardId, title, level, chapter],
  );
  const shown = siblings.find((m) => m.variant === open)?.board ?? null;

  // Le document montré, lu à la demande puis gardé tant que l'éditeur est ouvert
  useEffect(() => {
    if (!shown || docs.has(shown.id)) return;
    let cancelled = false;
    fetchCourseDoc(shown.id).then(
      (d) => { if (!cancelled) setDocs((prev) => new Map(prev).set(shown.id, d)); },
      () => { if (!cancelled) setDocs((prev) => new Map(prev).set(shown.id, null)); },
    );
    return () => { cancelled = true; };
  }, [shown, docs]);

  if (siblings.length === 0) return null;
  const evaluation = isEvaluationTitle(title);
  const label = (v: CourseVariant) => variantLabel(v, evaluation);

  if (!shown) {
    return (
      <div className="ce-sib-tabs">
        {siblings.map((m) => (
          <button key={m.variant} type="button" className="ce-sib-tab" onClick={() => setOpen(m.variant)} title={`Voir « ${m.board.title} » sans l’ouvrir`}>
            {label(m.variant)}
          </button>
        ))}
        <style>{CSS}</style>
      </div>
    );
  }

  const doc = docs.get(shown.id);
  // Même largeur que celle du CSS (clamp), en px pour réduire la feuille
  const width = Math.max(340, Math.min(560, Math.round(window.innerWidth * 0.34)));
  return (
    <aside className="ce-sib" aria-label="Aperçu de l’activité">
      <header className="ce-sib__head">
        <nav className="ce-sib__tabs" role="tablist">
          {siblings.map((m) => (
            <button key={m.variant} type="button" role="tab" aria-selected={m.variant === open} className={m.variant === open ? 'is-on' : ''} onClick={() => setOpen(m.variant)}>
              {label(m.variant)}
            </button>
          ))}
        </nav>
        <button type="button" className="ce-sib__x" onClick={() => setOpen(null)} title="Fermer l’aperçu" aria-label="Fermer l’aperçu">✕</button>
      </header>
      <div className="ce-sib__name" title={shown.title}>{shown.title}</div>
      <div className="ce-sib__scroll">
        {doc === undefined && <p className="ce-sib__msg">Ouverture…</p>}
        {doc === null && <p className="ce-sib__msg">Ce document n’a pas de feuille à montrer (tableau blanc).</p>}
        {doc && <ActivityReader key={shown.id} doc={doc} boardId={shown.id} title={shown.title} width={width - 24} pick={null} onTouch={noop} onEditor={noop} />}
      </div>
      <style>{CSS}</style>
    </aside>
  );
}

/* Pastilles : à gauche de la barre de défilement de la feuille */
const CSS = `
.ce-sib-tabs { position: absolute; right: 16px; top: 30%; z-index: 4; display: flex; flex-direction: column; align-items: flex-end; gap: 10px; }
.ce-sib-tab { writing-mode: vertical-rl; padding: 14px 8px; border: 0; border-radius: 12px 0 0 12px; background: var(--ce-accent); color: #fff; font: 600 14px/1 Inter, system-ui, sans-serif; cursor: pointer; box-shadow: 0 4px 14px rgba(15,23,42,.18); }
.ce-sib-tab:hover { background: #4338CA; }
.ce-sib { flex: none; width: clamp(340px, 34vw, 560px); display: flex; flex-direction: column; min-height: 0; background: #fff; border-left: 1px solid var(--ce-line); box-shadow: -8px 0 24px rgba(15,23,42,.08); }
.ce-sib__head { display: flex; align-items: center; gap: 6px; padding: 8px 10px 6px; }
.ce-sib__tabs { flex: 1; display: flex; flex-wrap: wrap; gap: 6px; }
.ce-sib__tabs button { height: 34px; padding: 0 14px; border: 0; border-radius: 9px; background: var(--ce-chrome); color: var(--ce-text); font: 600 13px/1 Inter, system-ui, sans-serif; cursor: pointer; }
.ce-sib__tabs button.is-on { background: var(--ce-accent); color: #fff; }
.ce-sib__x { width: 34px; height: 34px; border: 0; border-radius: 9px; background: var(--ce-chrome); color: var(--ce-text); font-size: 15px; cursor: pointer; }
.ce-sib__x:hover, .ce-sib__tabs button:not(.is-on):hover { background: var(--ce-line); }
.ce-sib__name { padding: 0 12px 8px; font-size: 12px; color: var(--ce-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ce-sib__scroll { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 12px; background: var(--ce-desk); }
.ce-sib__msg { margin: 8px 2px; color: var(--ce-muted); font-size: 13px; }
.ce-sib .ab-reader { position: relative; margin: 0 auto; }
.ce-sib .ab-reader__sheets { position: absolute; left: 0; top: 0; transform-origin: 0 0; }
.ce-sib .ab-reader .ce-sheet { box-shadow: 0 1px 4px rgba(15,23,42,.18) !important; }
/* La barre Rechercher reste sur la feuille, à gauche du panneau */
.ce-main:has(> .ce-sib) .ce-find-bar { right: calc(clamp(340px, 34vw, 560px) + 24px); }
@media print { .ce-sib, .ce-sib-tabs { display: none !important; } }
`;
