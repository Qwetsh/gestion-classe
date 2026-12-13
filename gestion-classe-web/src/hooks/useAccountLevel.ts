import { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { fetchAccountLevel, type AccountLevel } from '../lib/accountLevel';

/**
 * Niveau du compte connecté, « standard » tant que la réponse n'est pas arrivée : un bouton
 * réservé aux comptes complets n'apparaît jamais par erreur, même un instant.
 */
export function useAccountLevel(): AccountLevel {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [answer, setAnswer] = useState<{ userId: string; level: AccountLevel } | null>(null);
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    void fetchAccountLevel(userId).then((level) => { if (alive) setAnswer({ userId, level }); });
    return () => { alive = false; };
  }, [userId]);
  return answer && answer.userId === userId ? answer.level : 'standard';
}
