/**
 * Ce que l'espace élève (/eleve) présente au serveur : le code à 6 chiffres de l'élève et, quand ce
 * code ouvre son espace chez plusieurs professeurs (élève partagé d'un collège), la fiche choisie.
 * Sans `studentId`, un code partagé ne mène à rien : le serveur demande de choisir.
 *
 * Chaque connexion crée sa clé une fois ; les écrans comparent les clés par identité pour ignorer
 * une réponse arrivée après un changement d'élève ou de professeur.
 */
export interface StudentKey {
  readonly code: string;
  /** Fiche de l'élève chez le professeur choisi ; absente quand le code ne mène qu'à une fiche. */
  readonly studentId?: string;
}

/** Arguments communs des fonctions élève de la base (`p_code`, et `p_student_id` s'il y en a un). */
export function studentArgs(key: StudentKey): { p_code: string; p_student_id?: string } {
  return key.studentId ? { p_code: key.code, p_student_id: key.studentId } : { p_code: key.code };
}

/** Champs communs des fonctions serveur élève (`classeur-eleve`, `tp-eleve`). */
export function studentBody(key: StudentKey): { code: string; studentId?: string } {
  return key.studentId ? { code: key.code, studentId: key.studentId } : { code: key.code };
}
