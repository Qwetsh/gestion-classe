/**
 * Impression d'un cours depuis l'éditeur (sorti de `CourseEditor.tsx`) :
 * - feuilles collées et pages recalculées le temps de l'impression (`beforeprint` / `afterprint`) ;
 * - impression avec options (lot T13 : version adaptée, deux par feuille, couleurs) ;
 * - aperçu de la version adaptée (dys) à l'écran, avec le contrôle de sa mise en page.
 */
import { useEffect, useState, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import type { Editor } from '@tiptap/react';
import { relayoutNow } from './coursePagination';
import { buildTwoUp, printClasses, type PrintOptions } from './coursePrint';
import { checkAdaptedLayout, type AdaptedReport } from './courseAdaptedCheck';
import { SHEET_GAP } from '../../lib/course/coursePage';

export interface PrintPreview { options: PrintOptions; pdf: boolean }

interface Args {
  editorRef: RefObject<Editor | null>;
  deskRef: RefObject<HTMLDivElement | null>;
  sheetsRef: RefObject<HTMLDivElement | null>;
  setGap: (gap: number) => void;
  /** Crée le lien de la version téléphone avant la première impression (QR code). */
  withMobileLink: () => Promise<void>;
}

export function useCoursePrint({ editorRef, deskRef, sheetsRef, setGap, withMobileLink }: Args) {
  const [printDialog, setPrintDialog] = useState<'print' | 'pdf' | null>(null);
  const [preview, setPreview] = useState<PrintPreview | null>(null);
  const [report, setReport] = useState<AdaptedReport | null>(null);

  // Feuilles collées (pas d'espace entre elles), zoom ignoré
  useEffect(() => {
    const before = () => {
      const ed = editorRef.current;
      flushSync(() => setGap(0));
      if (ed) flushSync(() => relayoutNow(ed, 0));
    };
    const after = () => {
      const ed = editorRef.current;
      setGap(SHEET_GAP);
      if (ed) relayoutNow(ed, SHEET_GAP);
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, [editorRef, setGap]);

  /**
   * Aperçu de la version adaptée : le cours s'affiche comme il s'imprimera (mêmes classes de
   * <body>, pages recalculées), puis le contrôle relève les défauts qui restent.
   */
  useEffect(() => {
    if (!preview) return;
    const classes = printClasses({ ...preview.options, twoUp: false });
    document.body.classList.add(...classes);
    const ed = editorRef.current;
    if (ed) relayoutNow(ed);
    let inner = 0;
    // Images agrandies et pages recalculées : le contrôle passe une fois la mise en page posée
    const outer = window.setTimeout(() => {
      const e = editorRef.current;
      if (e) relayoutNow(e);
      inner = window.setTimeout(() => { if (sheetsRef.current) setReport(checkAdaptedLayout(sheetsRef.current)); }, 150);
    }, 500);
    return () => {
      window.clearTimeout(outer);
      window.clearTimeout(inner);
      document.body.classList.remove(...classes);
      if (ed) relayoutNow(ed);
      setReport(null);
    };
  }, [preview, editorRef, sheetsRef]);

  /**
   * Classes posées sur <body> (la version adaptée change la mise en page : la pagination de
   * `beforeprint` la mesure), copie « deux par feuille » faite après ce recalcul, tout est retiré
   * après l'impression.
   */
  const printNow = (o: PrintOptions) => {
    const classes = printClasses(o);
    if (classes.length === 0) { window.print(); return; }
    document.body.classList.add(...classes);
    let undoTwoUp: (() => void) | null = null;
    const before = () => {
      const root = deskRef.current?.closest('.ce-root') as HTMLElement | null;
      const sheets = sheetsRef.current;
      if (o.twoUp && root && sheets) undoTwoUp = buildTwoUp(root, sheets, sheets.querySelectorAll('.ce-sheet').length);
    };
    const after = () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      undoTwoUp?.();
      document.body.classList.remove(...classes);
      const ed = editorRef.current;
      if (ed) relayoutNow(ed, SHEET_GAP);
    };
    // Enregistrés après ceux de la pagination : ils voient la mise en page recalculée
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    window.print();
  };

  /** Impression avec options ; le lien de la version téléphone est créé avant, s'il manque. */
  const printWith = (o: PrintOptions) => {
    flushSync(() => setPrintDialog(null));
    void withMobileLink().then(() => printNow(o));
  };

  const openPreview = (options: PrintOptions) => {
    const pdf = printDialog === 'pdf';
    setPrintDialog(null);
    setPreview({ options, pdf });
  };

  const printFromPreview = () => {
    if (!preview) return;
    const o = preview.options;
    flushSync(() => setPreview(null));
    printWith(o);
  };

  /** Images « page entière » du cours (documents importés), imprimées sans adaptation. */
  const countPageImages = (): number => {
    let n = 0;
    editorRef.current?.state.doc.descendants((node) => { if (node.type.name === 'image' && node.attrs.page) n++; });
    return n;
  };

  return {
    printDialog, setPrintDialog, printWith, countPageImages,
    preview, report, openPreview, closePreview: () => setPreview(null), printFromPreview,
  };
}
