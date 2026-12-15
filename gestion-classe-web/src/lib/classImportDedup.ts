import { supabase } from './supabase';

/**
 * Import d'une liste dans une classe qui a déjà des élèves (collèges partagés, lot E).
 *
 * Une classe rattachée au collège peut déjà contenir les élèves récupérés chez un collègue, ou
 * ceux d'un premier import. Importer la liste ne doit pas les recréer : un pseudo déjà présent
 * dans la classe est écarté, autant de fois qu'il y est (deux « Léa MA » dans la liste et un seul
 * dans la classe : un seul nouveau).
 *
 * Les pseudos se comparent sans majuscules, accents ni ponctuation : le site écrit « Léa MA. »,
 * le téléphone « Léa MA », et un élève récupéré chez un collègue peut venir de l'un ou l'autre.
 */

/** Clé de comparaison d'un pseudo : sans majuscules, accents ni ponctuation. */
export const pseudoKey = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Pseudos des élèves présents dans la classe (ni supprimés, ni élève témoin). */
export async function fetchClassPseudos(classId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('students')
    .select('pseudo')
    .eq('class_id', classId)
    .eq('is_deleted', false)
    .eq('is_witness', false);
  if (error) throw error;
  return (data ?? []).map((s) => s.pseudo);
}

/** Retire de `pseudos` ceux déjà dans la classe, en comptant les répétitions. */
export function skipPseudosAlreadyInClass(
  pseudos: string[],
  inClass: string[],
): { toImport: string[]; alreadyThere: number } {
  const left = new Map<string, number>();
  for (const p of inClass) left.set(pseudoKey(p), (left.get(pseudoKey(p)) ?? 0) + 1);
  const toImport: string[] = [];
  let alreadyThere = 0;
  for (const p of pseudos) {
    const n = left.get(pseudoKey(p)) ?? 0;
    if (n > 0) {
      left.set(pseudoKey(p), n - 1);
      alreadyThere++;
    } else {
      toImport.push(p);
    }
  }
  return { toImport, alreadyThere };
}
