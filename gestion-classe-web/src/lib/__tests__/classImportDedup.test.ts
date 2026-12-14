import { describe, expect, it, vi } from 'vitest';

vi.mock('../supabase', () => ({ supabase: {} }));

import { skipPseudosAlreadyInClass } from '../classImportDedup';

describe('skipPseudosAlreadyInClass', () => {
  it('écarte les élèves déjà dans la classe et garde les nouveaux', () => {
    expect(skipPseudosAlreadyInClass(['Léa MA', 'Tom DU', 'Inès RO'], ['Tom DU'])).toEqual({
      toImport: ['Léa MA', 'Inès RO'],
      alreadyThere: 1,
    });
  });

  it('compte les répétitions : deux dans la liste, un dans la classe, un seul nouveau', () => {
    expect(skipPseudosAlreadyInClass(['Léa MA', 'Léa MA'], ['Léa MA'])).toEqual({
      toImport: ['Léa MA'],
      alreadyThere: 1,
    });
  });

  it('reconnaît un élève récupéré dont le pseudo vient du téléphone (sans point, autre casse)', () => {
    expect(skipPseudosAlreadyInClass(['Léa MA.', 'Inès RO.'], ['LEA MA'])).toEqual({
      toImport: ['Inès RO.'],
      alreadyThere: 1,
    });
  });

  it('classe vide : tout est importé', () => {
    expect(skipPseudosAlreadyInClass(['Léa MA'], [])).toEqual({ toImport: ['Léa MA'], alreadyThere: 0 });
  });

  it('liste déjà entièrement présente : rien à importer', () => {
    expect(skipPseudosAlreadyInClass(['Léa MA', 'Tom DU'], ['Tom DU', 'Léa MA', 'Inès RO'])).toEqual({
      toImport: [],
      alreadyThere: 2,
    });
  });
});
