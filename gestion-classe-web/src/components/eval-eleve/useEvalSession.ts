/**
 * La séance d'une éval pour un élève (correction, priorités, exercices) : ce qui se charge, ce qu'il
 * a fait, ce qui part au serveur. Sert à la page du QR (`/e#<jeton>`) et à l'espace élève (code déjà
 * tapé), qui passent par la même fonction serveur et les mêmes verrous.
 *
 * Avec le jeton du QR, ce que l'élève a fait est aussi gardé dans son téléphone (ce qui n'a pas pu
 * partir repart à la visite suivante). Depuis l'espace élève, rien n'est gardé dans le téléphone :
 * la clé de rangement devrait être dérivée du code, qui ne doit jamais rester sur l'appareil ; le
 * serveur fait foi.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  EvalPageError, fetchEvalCorrection, fetchEvalView, loadProgress, mergeServerDone, progressKey, recordDone, saveProgress,
  sendEvalProgress, unsentItems,
  type BonusInfo, type EvalAccess, type EvalCorrection, type EvalView, type Progress,
} from '../../lib/evalPage';

export type Loaded = { kind: 'view'; view: EvalView } | { kind: 'error'; error: EvalPageError['kind'] } | { kind: 'loading' };

export interface EvalSessionState {
  loaded: Loaded;
  progress: Progress;
  /** Bonus enregistré par le serveur (absent tant qu'il ne l'a pas dit). */
  bonus: BonusInfo | undefined;
  /** Des exercices faits n'ont pas pu partir au serveur (pas de réseau). */
  unsent: boolean;
  markDone: (id: string, score?: number) => void;
  loadCorrection: () => Promise<EvalCorrection>;
}

/** `access` doit garder la même identité d'un rendu à l'autre (useMemo) ; null : rien à ouvrir. */
export function useEvalSession(access: EvalAccess | null): EvalSessionState {
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  /** Rangement dans le téléphone : undefined, pas encore prêt ; null, rien n'est gardé. */
  const [key, setKey] = useState<string | null | undefined>(undefined);
  const [progress, setProgress] = useState<Progress>({});
  const [bonus, setBonus] = useState<BonusInfo | undefined>(undefined);
  const [unsent, setUnsent] = useState(false);
  /** L'envoi est possible : séance ouverte, avec des exercices. */
  const canSend = useRef(false);

  useEffect(() => {
    // Rien à ouvrir (adresse recopiée à la main) : même message qu'un lien qui ne vaut plus, sans appel
    if (!access) { setLoaded({ kind: 'view', view: { state: 'expired' } }); return; }
    let cancelled = false;
    fetchEvalView(access).then(
      (view) => { if (!cancelled) setLoaded({ kind: 'view', view }); },
      (err: unknown) => { if (!cancelled) setLoaded({ kind: 'error', error: err instanceof EvalPageError ? err.kind : 'server' }); },
    );
    if ('token' in access) void progressKey(access.token).then((k) => { if (!cancelled) { setKey(k); setProgress(loadProgress(k)); } });
    else setKey(null);
    return () => { cancelled = true; };
  }, [access]);

  const send = useCallback((items: { id: string; score?: number }[]) => {
    if (!access || !canSend.current || items.length === 0) return;
    sendEvalProgress(access, items).then(
      (server) => {
        // Séance refermée entre-temps (lien coupé, corrections retenues) : plus rien à envoyer
        if (server === null) canSend.current = false;
        else if (server.bonus) setBonus(server.bonus);
        setUnsent(false);
      },
      () => setUnsent(true),
    );
  }, [access]);

  // Séance ouverte : ce que le serveur sait rejoint le téléphone, ce que le téléphone a de plus part
  const view = loaded.kind === 'view' ? loaded.view : null;
  useEffect(() => {
    if (!view || view.state !== 'open' || !view.remediation || key === undefined) return;
    canSend.current = true;
    const faits = view.faits ?? [];
    const reussis = view.reussis ?? [];
    const merged = mergeServerDone(key ? loadProgress(key) : {}, faits, reussis);
    if (key) saveProgress(key, merged);
    setProgress(merged);
    setBonus(view.bonus);
    const known = new Set(view.remediation.soucis.flatMap((s) => s.exercices.map((e) => e.id)));
    send(unsentItems(merged, new Set(faits), known, new Set(reussis)));
  }, [view, key, send]);

  const markDone = useCallback((id: string, score?: number) => {
    setProgress((before) => {
      const next = recordDone(before, id, score);
      if (key) saveProgress(key, next);
      return next;
    });
    send([score === undefined ? { id } : { id, score }]);
  }, [key, send]);

  const loadCorrection = useCallback(
    () => (access ? fetchEvalCorrection(access) : Promise.resolve<EvalCorrection>({ state: 'expired' })),
    [access],
  );

  return { loaded, progress, bonus, unsent, markDone, loadCorrection };
}
