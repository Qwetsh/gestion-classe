import { describe, expect, it } from 'vitest';
import { DEFAULT_PRINT_OPTIONS, DYS_IMAGE_ZOOM, TWO_UP_SCALE, dysZoom, printClasses } from '../coursePrint';
import { summarizeIssues } from '../courseAdaptedCheck';

describe('options d’impression', () => {
  it('version normale en couleur : aucune classe (impression comme avant)', () => {
    expect(printClasses(DEFAULT_PRINT_OPTIONS)).toEqual([]);
  });
  it('toutes les options', () => {
    expect(printClasses({ version: 'adapted', twoUp: true, color: 'bw' })).toEqual(['ce-print-adapted', 'ce-print-bw', 'ce-print-twoup']);
    expect(printClasses({ version: 'normal', twoUp: false, color: 'eco' })).toEqual(['ce-print-eco']);
  });
  it('A4 réduit en A5 : 210 mm de large deviennent 148,5 mm', () => {
    expect(210 * TWO_UP_SCALE).toBeCloseTo(148.5, 1);
  });
});

describe('version adaptée : images agrandies sans dépasser', () => {
  it('une image étroite grandit comme le texte', () => {
    expect(dysZoom(300, 680)).toBe(DYS_IMAGE_ZOOM);
  });
  it('une image presque pleine largeur grandit jusqu’au bord, pas au-delà', () => {
    expect(dysZoom(600, 680)).toBeCloseTo(680 / 600, 3);
    expect(600 * dysZoom(600, 680)).toBeLessThanOrEqual(680.5);
  });
  it('une image pleine largeur (ou dans une case étroite) ne change pas', () => {
    expect(dysZoom(680, 680)).toBe(1);
    expect(dysZoom(200, 150)).toBe(1);
  });
  it('largeurs inconnues : rien ne change', () => {
    expect(dysZoom(0, 680)).toBe(1);
    expect(dysZoom(Number.NaN, 680)).toBe(1);
  });
});

describe('résumé du contrôle de la version adaptée', () => {
  it('une ligne par sorte de défaut, avec les pages', () => {
    expect(summarizeIssues([
      { kind: 'mot-coupe', page: 1, text: 'intégration' },
      { kind: 'mot-coupe', page: 3, text: 'documents' },
      { kind: 'document-separe', page: 2, text: 'Document 2' },
    ])).toEqual([
      'Mot coupé au milieu : 2, pages 1, 3',
      'Document séparé de son image : 1, page 2',
    ]);
  });
});
