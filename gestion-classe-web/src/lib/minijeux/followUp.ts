/**
 * Suivi d'une classe dans « Les Quatre Fragments » : ce que l'écran en dit, calculé à partir de ce que
 * rend la base (`minijeu_suivi_classe`, migrations 117 et 118). Fonctions pures, sans écran ni réseau.
 *
 * « Su », « reconnu », « à revoir » ne se décident qu'à un endroit : la base (`_minijeu_bilan`).
 */
import { FAMILIES, VERBS, expectedForm, familyOf, isVerbForm, mistakeKind, type FamilyKey, type MistakeKind, type VerbForm } from './verbs';

export type FormState = 'su' | 'a_rafraichir' | 'reconnu' | 'a_revoir' | 'vu';

export interface FollowedStudent {
  student_id: string;
  pseudo: string;
  seances: number;
  seances_equipe: number;
  seances_periode: number;
  equipe_periode: number;
  reponses: number;
  en_equipe: number;
  rates: number;
  su: number;
  a_rafraichir: number;
  reconnu: number;
  a_revoir: number;
  ecrites: number;
  etats: Partial<Record<FormState, string[]>>;
  succes: number;
  /** Dernière connexion avec le code. */
  entree: string | null;
  /** Dernière sauvegarde reçue. */
  enregistre: string | null;
  seance: string | null;
}

export interface MissedForm {
  question: string;
  forme: string;
  essais: number;
  rates: number;
  eleves: number;
  interroges: number;
  erreurs: { donne: string; n: number }[];
}

export interface StudentMistake {
  student_id: string;
  question: string;
  forme: string;
  donne: string;
  n: number;
}

export interface ClassFollowUp {
  eleves: FollowedStudent[];
  formes: MissedForm[];
  erreurs: StudentMistake[];
}

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n > 1 ? many : one}`;

// ---- Au prochain cours ----------------------------------------------------------------------

export interface FormToReview extends MissedForm {
  forme: VerbForm;
  expected: string;
}

/** Une forme ratée par un seul élève se règle avec lui, pas devant la classe. */
const MIN_STUDENTS = 2;

/** Les formes à reprendre ensemble : celles que le plus d'élèves ont ratées, à égalité la plus forte proportion. */
export function formsToReview(data: ClassFollowUp, max = 5): FormToReview[] {
  return data.formes
    .filter((f): f is MissedForm & { forme: VerbForm } => isVerbForm(f.forme) && VERBS.has(f.question) && f.eleves >= MIN_STUDENTS)
    .sort((a, b) => b.eleves - a.eleves || b.eleves / b.interroges - a.eleves / a.interroges || b.rates - a.rates || a.question.localeCompare(b.question))
    .slice(0, max)
    .map((f) => ({ ...f, expected: expectedForm(f.question, f.forme) }));
}

const MISTAKE_LABEL: Record<Exclude<MistakeKind, 'other'>, string> = {
  preterit_for_participle: 'le prétérit mis à la place du participe passé',
  participle_for_preterit: 'le participe passé mis à la place du prétérit',
  ed: 'un -ed ajouté, comme pour un verbe régulier',
  base: 'la base verbale laissée telle quelle',
};

/** L'erreur la plus fréquente de la classe, ou `null` si rien ne se détache (moins de 3 fois). */
export function typicalMistake(data: ClassFollowUp): { label: string; count: number } | null {
  const counts = new Map<Exclude<MistakeKind, 'other'>, number>();
  for (const m of data.erreurs) {
    const kind = mistakeKind(m.question, m.forme, m.donne);
    if (kind && kind !== 'other') counts.set(kind, (counts.get(kind) ?? 0) + m.n);
  }
  const [best] = [...counts].sort((a, b) => b[1] - a[1]);
  return best && best[1] >= 3 ? { label: MISTAKE_LABEL[best[0]], count: best[1] } : null;
}

export interface StudentToSee {
  student_id: string;
  pseudo: string;
  reason: string;
}

/** Verbes dont les deux formes sont sues. */
export function knownVerbs(student: FollowedStudent): number {
  const known = new Set([...(student.etats.su ?? []), ...(student.etats.a_rafraichir ?? [])]);
  return [...known].filter((k) => k.endsWith(':preterit') && known.has(k.replace(':preterit', ':participle'))).length;
}

/**
 * Quelques élèves à voir, et pourquoi. Une raison par élève, la première qui convient ; deux élèves
 * au plus par raison, pour que la liste reste variée et courte. Ceux qui n'ont pas joué sont à part.
 */
export function studentsToSee(data: ClassFollowUp, max = 5): StudentToSee[] {
  const ed = new Map<string, { ed: number; all: number }>();
  for (const m of data.erreurs) {
    const kind = mistakeKind(m.question, m.forme, m.donne);
    if (!kind) continue;
    const e = ed.get(m.student_id) ?? { ed: 0, all: 0 };
    e.all += m.n;
    if (kind === 'ed') e.ed += m.n;
    ed.set(m.student_id, e);
  }
  const recognised = (s: FollowedStudent) => s.reconnu + s.su + s.a_rafraichir;
  const rules: { test: (s: FollowedStudent) => boolean; reason: (s: FollowedStudent) => string; rank: (s: FollowedStudent) => number }[] = [
    {
      test: (s) => s.seances >= 2 && s.seances_equipe === s.seances && s.ecrites < 10,
      reason: (s) => `Ne joue qu’en équipe, et ${s.ecrites === 0 ? 'n’a encore écrit aucune forme' : `n’a écrit que ${plural(s.ecrites, 'forme')}`}.`,
      rank: (s) => -s.ecrites,
    },
    {
      test: (s) => { const e = ed.get(s.student_id); return !!e && e.ed >= 5 && e.ed / e.all >= 0.6; },
      reason: () => 'Ajoute -ed à presque tous les verbes.',
      rank: (s) => ed.get(s.student_id)?.ed ?? 0,
    },
    {
      test: (s) => s.reponses >= 20 && s.rates / s.reponses > 0.5,
      reason: (s) => `Se trompe plus d’une fois sur deux (${s.rates} sur ${s.reponses}).`,
      rank: (s) => s.rates / s.reponses,
    },
    {
      test: (s) => recognised(s) >= 15 && s.ecrites <= recognised(s) / 4,
      reason: (s) => `Reconnaît ${recognised(s)} formes, ${s.ecrites === 0 ? 'n’en écrit aucune' : `n’en écrit que ${s.ecrites}`}.`,
      rank: recognised,
    },
    {
      test: (s) => knownVerbs(s) >= 20,
      reason: (s) => `${knownVerbs(s)} verbes sus, peut passer aux verbes rares.`,
      rank: knownVerbs,
    },
  ];
  const taken = new Set<string>();
  const out: StudentToSee[] = [];
  for (const rule of rules) {
    const found = data.eleves.filter((s) => !taken.has(s.student_id) && rule.test(s)).sort((a, b) => rule.rank(b) - rule.rank(a));
    for (const s of found.slice(0, 2)) {
      taken.add(s.student_id);
      out.push({ student_id: s.student_id, pseudo: s.pseudo, reason: rule.reason(s) });
    }
    // les suivants de la même règle ne réapparaissent pas plus bas sous une raison moins importante
    for (const s of found.slice(2)) taken.add(s.student_id);
  }
  return out.slice(0, max);
}

/** Élèves qui n'ont jamais joué. */
export const neverPlayed = (data: ClassFollowUp): FollowedStudent[] => data.eleves.filter((s) => s.seances === 0);

export function participation(data: ClassFollowUp): { played: number; inTeam: number; total: number } {
  return {
    played: data.eleves.filter((s) => s.seances_periode > 0).length,
    inTeam: data.eleves.filter((s) => s.equipe_periode > 0).length,
    total: data.eleves.length,
  };
}

// ---- La classe ------------------------------------------------------------------------------

export interface FamilyProgress {
  key: FamilyKey;
  /** Formes de cette famille que le jeu peut demander. */
  total: number;
  known: number;
  recognised: number;
  toReview: number;
  /** Formes sur lesquelles l'élève a répondu. 0 : aucune donnée, à ne pas montrer comme un zéro. */
  seen: number;
}

const FAMILY_TOTAL: Record<FamilyKey, number> = Object.fromEntries(
  FAMILIES.map((f) => [f.key, [...VERBS.values()].filter((v) => familyOf(v) === f.key).length * 2]),
) as Record<FamilyKey, number>;

export function familyProgress(student: FollowedStudent): FamilyProgress[] {
  const rows = new Map(FAMILIES.map((f) => [f.key as FamilyKey, { key: f.key as FamilyKey, total: FAMILY_TOTAL[f.key], known: 0, recognised: 0, toReview: 0, seen: 0 }]));
  for (const [state, forms] of Object.entries(student.etats) as [FormState, string[]][]) {
    for (const id of forms) {
      const verb = VERBS.get(id.split(':')[0]);
      if (!verb) continue;
      const row = rows.get(familyOf(verb))!;
      row.seen += 1;
      if (state === 'su' || state === 'a_rafraichir') row.known += 1;
      else if (state === 'reconnu') row.recognised += 1;
      else if (state === 'a_revoir') row.toReview += 1;
    }
  }
  return [...rows.values()];
}

// ---- En ce moment ---------------------------------------------------------------------------

const MINUTE = 60_000;
/** Le jeu envoie ce qui est joué au fil de l'eau ; au-delà, on ne dit plus « en ce moment ». */
const ACTIVE_MS = 10 * MINUTE;
/** Entré depuis ce temps sans rien enregistrer : quelque chose bloque (ou l'élève lit l'histoire). */
const SILENT_MS = 3 * MINUTE;
const ENTERED_MS = 60 * MINUTE;

export interface LiveTeam {
  key: string;
  names: string[];
  /** Minutes depuis la dernière sauvegarde reçue. */
  savedAgo: number;
}

export interface LiveNow {
  teams: LiveTeam[];
  /** Entrés avec leur code depuis peu, sans sauvegarde reçue depuis. */
  silent: { student_id: string; pseudo: string; since: number }[];
}

export function liveNow(data: ClassFollowUp, now: Date): LiveNow {
  const age = (iso: string | null) => (iso ? now.getTime() - new Date(iso).getTime() : Infinity);
  const teams = new Map<string, LiveTeam>();
  const silent: LiveNow['silent'] = [];
  for (const s of data.eleves) {
    const saved = age(s.enregistre);
    const entered = age(s.entree);
    if (saved < ACTIVE_MS && s.seance) {
      const ago = Math.floor(Math.max(0, saved) / MINUTE);
      const team = teams.get(s.seance) ?? { key: s.seance, names: [], savedAgo: ago };
      team.names.push(s.pseudo);
      team.savedAgo = Math.min(team.savedAgo, ago);
      teams.set(s.seance, team);
    } else if (entered < ENTERED_MS && entered > SILENT_MS && entered < saved) {
      silent.push({ student_id: s.student_id, pseudo: s.pseudo, since: Math.floor(entered / MINUTE) });
    }
  }
  return { teams: [...teams.values()], silent };
}

// ---- Export ---------------------------------------------------------------------------------

const csvCell = (value: string | number): string => {
  const text = String(value);
  // un nom qui commence par =, +, - ou @ serait pris pour une formule par un tableur
  const safe = typeof value === 'string' && /^[=+\-@\t]/.test(text) ? `'${text}` : text;
  return /[";\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** Tableau de la classe pour un tableur français (point-virgule, accents). */
export function followUpCsv(data: ClassFollowUp): string {
  const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('fr-FR') : '');
  const head = ['Élève', 'Dernière fois', 'Séances', 'dont en équipe', 'Réponses', 'dont en équipe', 'Ratées', 'Formes sues', 'À rafraîchir', 'Reconnues', 'À revoir', 'Formes écrites juste', 'Succès'];
  const rows = data.eleves.map((s) => [s.pseudo, day(s.enregistre), s.seances, s.seances_equipe, s.reponses, s.en_equipe, s.rates, s.su, s.a_rafraichir, s.reconnu, s.a_revoir, s.ecrites, s.succes]);
  return `\uFEFF${[head, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n')}\r\n`;
}
