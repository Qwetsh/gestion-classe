import { describe, expect, it } from 'vitest';
import jsQR from 'jsqr';
import {
  appreciation,
  buildCorrectionsPdf,
  correctionsPageCount,
  prioritiesText,
  qrRuns,
  correctionsPdfName,
  evaluationTitle,
  fmt,
  pdfText,
  questionSuccess,
  sheetsPerPage,
  type CorrectionSheet,
} from '../correctionsPdf';
import type { GradeDetails } from '../gradeDetails';

const details = (points: number[], n = points.length): GradeDetails => ({
  version: null,
  baremeTotal: n,
  noteBrute: points.reduce((a, b) => a + b, 0),
  noteForcee: false,
  questions: Array.from({ length: n }, (_, i) => ({
    label: `Q${i + 1}`,
    bareme: 1,
    points: points[i] ?? 0,
    commentaire: `Commentaire ${i + 1} : c’est l’œuvre — « bien ».`,
    competences: ['Restituer'],
  })),
  competences: [
    { nom: 'Restituer mes connaissances', niveau: 'Satisfaisante' },
    { nom: 'Raisonner sur un phénomène', niveau: 'Fragile' },
    { nom: 'Exploiter des documents', niveau: 'Très bonne maîtrise' },
  ],
  forces: 'Vocabulaire précis.',
  faiblesses: 'Explications courtes.',
  commentaire: 'Bon travail, continue.',
});

const sheet = (pseudo: string, grade: number, d: GradeDetails, validated = true): CorrectionSheet => ({ pseudo, grade, validated, details: d });

describe('pdfText', () => {
  it('garde accents et typographie française', () => {
    expect(pdfText('é è à ç — ’ œ … « »')).toBe('é è à ç — ’ œ … « »');
  });
  it('remplace ce que les polices standard ne savent pas écrire', () => {
    expect(pdfText('x ≥ 2 → y !')).toBe('x >= 2 -> y !');
    // ř n'existe pas en WinAnsi : sans son accent ; á y existe : gardé ; l'emoji disparaît.
    expect(pdfText('Dvořák 🌋')).toBe('Dvorák ');
  });
});

describe('petits calculs', () => {
  it('appréciation comme le Correcteur', () => {
    expect([16, 14, 12, 10, 7, 6.5].map(appreciation)).toEqual(['Très bien', 'Bien', 'Assez bien', 'Satisfaisant', 'Fragile', 'Insuffisant']);
  });
  it('nombres à la française', () => {
    expect(fmt(15.5)).toBe('15,5');
    expect(fmt(0.25)).toBe('0,25');
    expect(fmt(null)).toBe('—');
  });
  it('2 fiches par page jusqu’à 12 lignes de barème', () => {
    expect(sheetsPerPage(12)).toBe(2);
    expect(sheetsPerPage(13)).toBe(1);
  });
  it('réussite moyenne par question, sur le même barème seulement', () => {
    const other = { ...details([1]), questions: [{ label: 'Autre', bareme: 1, points: 1, commentaire: '', competences: [] }] };
    const rows = questionSuccess([sheet('A', 10, details([1, 0.5])), sheet('B', 5, details([0, 0.5])), sheet('C', 1, other)]);
    expect(rows.map((r) => [r.label, r.rate])).toEqual([['Q1', 0.5], ['Q2', 0.5]]);
  });
  it('nom de fichier et titre de l’éval', () => {
    expect(correctionsPdfName('4D', 'Séquence 1 : volcans')).toBe('Correction_4D_Sequence_1_volcans.pdf');
    expect(correctionsPdfName('4D', 'Séquence 1', 'Nathan HE.')).toBe('Correction_4D_Sequence_1_Nathan_HE.pdf');
    expect(evaluationTitle([null, { v: 1 }, { evaluation: ' Volcans ' }])).toBe('Volcans');
    expect(evaluationTitle([{}])).toBeNull();
  });
});

describe('buildCorrectionsPdf', () => {
  const input = (sheets: CorrectionSheet[], summary = false) => ({ assessmentName: 'Sequence 1', className: '4D', sheets, summary });

  it('met 2 fiches courtes par page, et une par page pour un long barème', () => {
    const short = [1, 2, 3, 4].map((i) => sheet(`Élève ${i}`, 12, details([1, 0, 1])));
    expect(buildCorrectionsPdf(input(short)).getNumberOfPages()).toBe(2);
    const long = [1, 2, 3].map((i) => sheet(`Élève ${i}`, 12, details(Array(19).fill(0.5))));
    expect(buildCorrectionsPdf(input(long)).getNumberOfPages()).toBe(3);
  });

  it('ajoute le récapitulatif en tête', () => {
    const one = [sheet('Léa', 14, details(Array(19).fill(1)))];
    expect(buildCorrectionsPdf(input(one, true)).getNumberOfPages()).toBe(2);
  });

  it('produit une page même sans fiche', () => {
    expect(buildCorrectionsPdf(input([])).getNumberOfPages()).toBe(1);
  });
});

describe('QR code personnel (lot 3)', () => {
  const URL = 'https://qwetsh.github.io/gestion-classe/e#Ab-dEfGhIj_lMnOpQrSt';
  const input = (sheets: CorrectionSheet[]) => ({ assessmentName: 'Devoir commun', className: '3A', sheets, summary: false });
  const withQr = (s: CorrectionSheet, priorites: string[] | null = ['Lire des anticorps', 'Les ganglions']): CorrectionSheet => ({ ...s, qrUrl: URL, priorites });

  it('le QR tracé se relit et rend l’adresse exacte (version 4 au plus)', () => {
    const { size, version, runs } = qrRuns(URL);
    expect(version).toBeLessThanOrEqual(4);
    // Image du QR telle que tracée dans le PDF : 4 px par module, marge blanche de 4 modules
    const px = 4;
    const side = (size + 8) * px;
    const img = new Uint8ClampedArray(side * side * 4).fill(255);
    for (const [r, c, len] of runs) {
      for (let y = (r + 4) * px; y < (r + 5) * px; y++) {
        for (let x = (c + 4) * px; x < (c + 4 + len) * px; x++) {
          const i = (y * side + x) * 4;
          img[i] = img[i + 1] = img[i + 2] = 0;
        }
      }
    }
    expect(jsQR(img, side, side)?.data).toBe(URL);
  });

  it('écrit les priorités numérotées, ou le titre seul', () => {
    expect(prioritiesText(['Un', 'Deux', 'Trois'])).toBe('1. Un ; 2. Deux ; 3. Trois');
    expect(prioritiesText(['Pour aller plus loin'])).toBe('Pour aller plus loin');
  });

  it('dessine le QR et la ligne « Tes priorités » sur la fiche, pas la note sur le QR', () => {
    const pdf = buildCorrectionsPdf(input([withQr(sheet('Léa', 14, details([1, 0, 1])))])).output();
    expect(pdf).toContain('Tes priorit');
    expect(pdf).toContain('1. Lire des anticorps ; 2. Les ganglions');
    expect(pdf).toContain('Ta correction');
    // Sans adresse : ni QR ni légende
    const plain = buildCorrectionsPdf(input([sheet('Léa', 14, details([1, 0, 1]))])).output();
    expect(plain).not.toContain('Ta correction');
    expect(plain).not.toContain('Tes priorit');
  });

  it('garde deux fiches courtes par page avec le QR', () => {
    const short = [1, 2, 3, 4].map((i) => withQr(sheet(`Élève ${i}`, 12, details([1, 0, 1]))));
    expect(correctionsPageCount(input(short))).toBe(2);
  });

  it('garde une fiche par page pour un long barème, avec le QR comme sans', () => {
    const long = [1, 2, 3].map((i) => sheet(`Élève ${i}`, 12, details(Array(19).fill(0.5))));
    expect(correctionsPageCount(input(long.map((s) => withQr(s))))).toBe(3);
  });

  it('peut faire passer de deux fiches à une par page : le nombre de pages le montre', () => {
    // On allonge les commentaires jusqu’à la limite : deux fiches tiennent sans QR, plus avec
    let found = false;
    for (const n of [6, 8]) {
      for (let words = 0; words <= 40 && !found; words += 4) {
        const d = details(Array(n).fill(0.5));
        d.questions.forEach((q) => { q.commentaire = 'mot '.repeat(words); });
        const pair = [sheet('A', 10, d), sheet('B', 10, d)];
        const without = correctionsPageCount(input(pair));
        const withIt = correctionsPageCount(input(pair.map((s) => withQr(s))));
        expect(withIt).toBeGreaterThanOrEqual(without);
        if (without === 1 && withIt === 2) found = true;
      }
    }
    expect(found).toBe(true);
  });
});
