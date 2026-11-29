import type { ReactNode } from 'react';

export type RowId = 'note' | 'board' | 'journal' | 'alerts';

/** Ton du résumé d'une ligne : à faire (orange), fait (vert), barré (vu), discret (rien encore). */
export type RowTone = 'todo' | 'ok' | 'done' | 'muted';

/**
 * Une ligne de la fiche d'un cours : une étiquette, l'état en quelques mots, et un contenu qui se
 * déplie sur place au clic (une seule ligne dépliée à la fois, tenue par la fiche).
 */
export function LessonRow({
  label, summary, tone, open, live, onToggle, children,
}: {
  label: string;
  summary: ReactNode;
  tone?: RowTone;
  open: boolean;
  /** Note à voir pendant le cours : fond orangé. */
  live?: boolean;
  onToggle: () => void;
  children?: ReactNode;
}) {
  return (
    <div className={['lp-row', open && 'lp-row--open', live && 'lp-row--live'].filter(Boolean).join(' ')}>
      <button type="button" className="lp-row__btn" onClick={onToggle} aria-expanded={open}>
        <span className="lp-row__label">{label}</span>
        <span className={`lp-row__summary ${tone ? `lp-row__summary--${tone}` : ''}`}>{summary}</span>
        <svg className="lp-row__chev" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 3l5 5-5 5" />
        </svg>
      </button>
      {open && <div className="lp-row__body">{children}</div>}
    </div>
  );
}
