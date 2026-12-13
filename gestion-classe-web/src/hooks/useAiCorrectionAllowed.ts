import { useAccountLevel } from './useAccountLevel';

/**
 * « Corriger avec Claude » n'est proposé qu'aux comptes complets (correction payée par la clé
 * du propriétaire de l'application). Caché tant que la réponse n'est pas arrivée. La fonction
 * serveur corriger-copie refuse d'elle-même tout autre compte.
 */
export function useAiCorrectionAllowed(): boolean {
  return useAccountLevel() === 'complet';
}
