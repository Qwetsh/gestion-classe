import { supabase } from './supabase';

/**
 * Niveau du compte connecté (migration 109) :
 *  - « complet » : toutes les fonctions de l'app, y compris celles qui coûtent (correction par
 *    Claude, MP4 YouTube). Ne donne accès à aucune donnée d'un autre professeur ;
 *  - « standard » : tous les autres comptes.
 *
 * La liste des comptes complets reste invisible : la base ne répond que pour le compte connecté.
 * Les fonctions serveur vérifient elles-mêmes le niveau avant d'agir ; ce qui suit ne sert qu'à
 * montrer ou cacher les boutons.
 */
export type AccountLevel = 'complet' | 'standard';

/** Toute réponse inattendue vaut « standard » : un bouton réservé reste caché. */
export function parseAccountLevel(raw: unknown): AccountLevel {
  return raw === 'complet' ? 'complet' : 'standard';
}

/** Une seule question à la base par compte et par page ouverte : le niveau ne change pas en route. */
let cached: { userId: string; level: Promise<AccountLevel> } | null = null;

export function fetchAccountLevel(userId: string): Promise<AccountLevel> {
  if (cached?.userId !== userId) {
    const level = Promise.resolve(supabase.rpc('my_account_level'))
      .then(({ data, error }) => (error ? 'standard' : parseAccountLevel(data)))
      .catch((): AccountLevel => 'standard');
    cached = { userId, level };
  }
  return cached.level;
}
