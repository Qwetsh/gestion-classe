/**
 * Page du QR code personnel de la fiche de correction : `/e#<jeton>` (PLAN_remediation_qr.md, lot 2).
 *
 * Sans compte. Le jeton est après le # : il ne part jamais dans une adresse, seulement dans le corps
 * de l'appel à la fonction serveur eval-eleve, qui vérifie les verrous de l'éval à chaque fois et
 * ne rend jamais la note (elle est sur la feuille, et derrière le code de l'élève dans /eleve).
 *
 * L'écran lui-même (priorités, anneaux, exercices, correction, bonus) est la séance d'éval
 * (components/eval-eleve/EvalSession.tsx), que l'espace élève affiche aussi.
 */
import { useEffect, useMemo } from 'react';
import { EvalSessionView } from '../components/eval-eleve/EvalSession';
import { useEvalSession } from '../components/eval-eleve/useEvalSession';
import { setSeededUrlsOnly } from '../lib/boardMedia';
import { tokenFromHash, type EvalAccess } from '../lib/evalPage';
import '../styles/eval-eleve.css';

export { OpenPage } from '../components/eval-eleve/EvalSession';

export function EvalStudent() {
  const access = useMemo<EvalAccess | null>(() => {
    const token = tokenFromHash(window.location.hash);
    return token ? { token } : null;
  }, []);
  const session = useEvalSession(access);

  // L'adresse porte le jeton : ni indexation, ni adresse transmise à un site ouvert depuis la page
  useEffect(() => {
    const metas = [['robots', 'noindex, nofollow'], ['referrer', 'no-referrer']].map(([name, content]) => {
      const meta = document.createElement('meta');
      meta.name = name;
      meta.content = content;
      document.head.appendChild(meta);
      return meta;
    });
    const before = document.title;
    document.title = 'Ma correction';
    return () => { for (const meta of metas) meta.remove(); document.title = before; };
  }, []);

  // Seules les adresses d'images fournies par le serveur servent (comme la version couleur des QR)
  useEffect(() => {
    setSeededUrlsOnly(true);
    return () => setSeededUrlsOnly(false);
  }, []);

  return (
    <div className="ee">
      <div className="ee__col">
        <div className="ee__brand">Gestion Classe · Ma correction</div>
        <EvalSessionView session={session} standalone />
      </div>
    </div>
  );
}
