/**
 * Contrôle de la version adaptée (dys) d'un cours, sur la mise en page affichée : ce qui casse
 * encore une fois le texte agrandi et les pages recalculées. Sert à l'aperçu de la fenêtre
 * d'impression (le professeur voit les défauts avant d'imprimer) et à la vérification de tous les
 * cours d'un compte (lancée à la main dans le navigateur).
 *
 * Ce qui est cherché :
 * - un mot coupé au milieu d'une ligne à l'autre (case de tableau trop étroite) ;
 * - un tableau ou une image plus large que la colonne ;
 * - un document (encadré) séparé de l'image qui le suit, une consigne séparée de son tableau ;
 * - les pages importées en image (documents Word, PDF), qui s'impriment sans adaptation.
 */

export type AdaptedIssueKind = 'mot-coupe' | 'debordement' | 'document-separe' | 'consigne-separee' | 'page-image';

export interface AdaptedIssue {
  kind: AdaptedIssueKind;
  /** Page (à partir de 1) où se voit le défaut. */
  page: number;
  /** Extrait du texte concerné. */
  text: string;
}

export interface AdaptedReport {
  pages: number;
  issues: AdaptedIssue[];
}

/** Libellés pour le professeur. */
export const ISSUE_LABEL: Record<AdaptedIssueKind, string> = {
  'mot-coupe': 'mot coupé au milieu',
  debordement: 'tableau ou image qui dépasse de la page',
  'document-separe': 'document séparé de son image',
  'consigne-separee': 'consigne séparée de son tableau',
  'page-image': 'page importée en image, imprimée sans adaptation',
};

const clip = (s: string, n = 60) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** Bloc suivant dans le flux, intercalaires de pagination sautés. */
function nextBlock(el: Element): Element | null {
  let n = el.nextElementSibling;
  while (n && n.classList.contains('ce-spacer')) n = n.nextElementSibling;
  return n;
}

export function checkAdaptedLayout(sheets: HTMLElement): AdaptedReport {
  const doc = sheets.querySelector<HTMLElement>('.ce-doc');
  const sheetRects = Array.from(sheets.querySelectorAll('.ce-sheet')).map((s) => s.getBoundingClientRect());
  const pageOf = (y: number) => {
    const i = sheetRects.findIndex((r) => y >= r.top - 1 && y < r.bottom);
    return i < 0 ? sheetRects.length : i + 1;
  };
  const issues: AdaptedIssue[] = [];
  if (!doc) return { pages: sheetRects.length, issues };

  // 1) Mots coupés : un mot dont les lettres sont sur deux lignes, sans trait d'union pour l'annoncer
  const walker = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    // Intercalaires et copies d'en-tête de la pagination (le cours lu seul est tout entier non modifiable)
    const fixed = n.parentElement?.closest('[contenteditable="false"], .ce-spacer');
    if (fixed && fixed !== doc && doc.contains(fixed)) continue;
    const text = n.textContent ?? '';
    for (const m of text.matchAll(/[\p{L}\p{N}’']{3,}/gu)) {
      range.setStart(n, m.index);
      range.setEnd(n, m.index + m[0].length);
      const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0);
      if (rects.length < 2) continue;
      const lineH = rects[0].height || 10;
      if (rects.some((r) => r.top - rects[0].top > lineH * 0.5)) {
        issues.push({ kind: 'mot-coupe', page: pageOf(rects[0].top), text: m[0] });
      }
    }
  }

  // 2) Débordements : tableau ou image plus large que la colonne
  const colRight = doc.getBoundingClientRect().right;
  doc.querySelectorAll<HTMLElement>('.tableWrapper, .ce-img:not(.ce-img--page) .ce-img__fig').forEach((el) => {
    const wide = el.classList.contains('tableWrapper') ? el.scrollWidth > el.clientWidth + 2 : el.getBoundingClientRect().right > colRight + 2;
    if (wide) issues.push({ kind: 'debordement', page: pageOf(el.getBoundingClientRect().top), text: clip(el.innerText || 'image') });
  });

  // 3) Ce qui se lit ensemble, sur deux pages
  Array.from(doc.children).forEach((el) => {
    const next = nextBlock(el);
    if (!next) return;
    const isImage = next.classList.contains('ce-img') && !next.classList.contains('ce-img--page');
    const isCallout = el.classList.contains('ce-callout');
    const isQuestion = el.tagName === 'P' && (el.textContent ?? '').trim().length > 0 && (next.classList.contains('tableWrapper') || isImage);
    if (!(isCallout && isImage) && !isQuestion) return;
    const a = pageOf(el.getBoundingClientRect().bottom - 2);
    const b = pageOf(next.getBoundingClientRect().top + 2);
    if (a !== b) issues.push({ kind: isCallout ? 'document-separe' : 'consigne-separee', page: a, text: clip(el.textContent ?? '') });
  });

  // 4) Pages importées en image
  doc.querySelectorAll<HTMLElement>('.ce-img--page').forEach((el) => {
    issues.push({ kind: 'page-image', page: pageOf(el.getBoundingClientRect().top + 2), text: 'page importée' });
  });

  return { pages: sheetRects.length, issues };
}

/** Résumé en une ligne par sorte de défaut (« Mot coupé au milieu : 2, page 1 »). */
export function summarizeIssues(issues: AdaptedIssue[]): string[] {
  const by = new Map<AdaptedIssueKind, AdaptedIssue[]>();
  for (const i of issues) by.set(i.kind, [...(by.get(i.kind) ?? []), i]);
  return Array.from(by, ([kind, list]) => {
    const pages = Array.from(new Set(list.map((i) => i.page))).sort((x, y) => x - y);
    const label = ISSUE_LABEL[kind];
    return `${label[0].toUpperCase()}${label.slice(1)} : ${list.length}, page${pages.length > 1 ? 's' : ''} ${pages.join(', ')}`;
  });
}
