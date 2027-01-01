/**
 * Les 176 verbes irréguliers de « Les Quatre Fragments », copiés du jeu (`src/content/verbs.json` de
 * starwars-verbes). La base ne connaît que leurs noms ; il faut leurs formes pour dire quelle
 * réponse était attendue et reconnaître une erreur typique.
 */
import raw from './irregularVerbs.json';

export type VerbForm = 'preterit' | 'participle';

export interface Verb {
  id: string;
  base: string;
  preterit: string[];
  participle: string[];
  /** Premier sens français. */
  meaning: string;
  /** ABC (go, went, gone), ABB (buy, bought, bought), AAA (cut, cut, cut), ABA, AAB. */
  family: string;
  /** 1 courant, 3 rare. */
  rarity: number;
}

type RawVerb = [string, string[], string[], string, string, number];

export const VERBS: ReadonlyMap<string, Verb> = new Map(
  Object.entries(raw as unknown as Record<string, RawVerb>).map(([id, [base, preterit, participle, meaning, family, rarity]]) =>
    [id, { id, base, preterit, participle, meaning, family, rarity }]),
);

export const FORM_LABEL: Record<VerbForm, string> = { preterit: 'prétérit', participle: 'participe passé' };

export const isVerbForm = (form: string): form is VerbForm => form === 'preterit' || form === 'participle';

/** Les trois familles que l'on apprend en classe ; ABA et AAB (5 verbes) sont avec les « trois formes différentes ». */
export const FAMILIES = [
  { key: 'ABC', label: 'go, went, gone', of: ['ABC', 'ABA', 'AAB'] },
  { key: 'ABB', label: 'buy, bought, bought', of: ['ABB'] },
  { key: 'AAA', label: 'cut, cut, cut', of: ['AAA'] },
] as const;

export type FamilyKey = (typeof FAMILIES)[number]['key'];

export const familyOf = (verb: Verb): FamilyKey => FAMILIES.find((f) => (f.of as readonly string[]).includes(verb.family))?.key ?? 'ABC';

/** La réponse attendue : « brought », ou « burnt ou burned » quand deux formes sont justes. */
export function expectedForm(question: string, form: VerbForm): string {
  return VERBS.get(question)?.[form].join(' ou ') ?? question;
}

const regularised = (base: string): string[] => {
  const last = base.slice(-1);
  return [`${base}ed`, `${base}d`, `${base}${last}ed`, ...(last === 'y' ? [`${base.slice(0, -1)}ied`] : [])];
};

export type MistakeKind = 'preterit_for_participle' | 'participle_for_preterit' | 'ed' | 'base' | 'other';

/** De quelle sorte est cette erreur ? `null` si la réponse est en fait une forme admise, ou le verbe inconnu. */
export function mistakeKind(question: string, form: string, given: string): MistakeKind | null {
  const verb = VERBS.get(question);
  if (!verb || !isVerbForm(form)) return null;
  const answer = given.trim().toLowerCase();
  if (verb[form].includes(answer)) return null;
  if (form === 'participle' && verb.preterit.includes(answer)) return 'preterit_for_participle';
  if (form === 'preterit' && verb.participle.includes(answer)) return 'participle_for_preterit';
  if (answer === verb.base) return 'base';
  // « bringed », mais aussi « boughted » : -ed collé sur n'importe quelle forme
  if (regularised(verb.base).includes(answer) || [...verb.preterit, ...verb.participle].some((f) => answer === `${f}ed`)) return 'ed';
  return 'other';
}
