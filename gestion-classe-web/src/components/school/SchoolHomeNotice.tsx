import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Modal } from '../Modal';
import { SchoolFinder } from './SchoolFinder';
import { useAuth } from '../../hooks/useAuth';
import { fetchPreference, savePreference } from '../../lib/userPreferences';
import {
  countMyClasses, fetchMySchool, pendingRequests, sanitizeSchoolPrompt, SCHOOL_PROMPT_PREFERENCE,
  shouldAskSchool, snoozeSchoolPrompt, type MySchool, type SchoolPromptState,
} from '../../lib/schoolQueries';
import '../../styles/college.css';

type Notice =
  | { kind: 'none' }
  | { kind: 'ask'; firstTime: boolean }
  | { kind: 'requests'; count: number }
  | { kind: 'promoted'; school: MySchool };

/**
 * En haut de l'accueil, une seule chose à la fois :
 * - administrateur : demandes en attente (pastille) ou « tu es devenu administrateur » ;
 * - sans collège : « Dans quel collège enseignes-tu ? ». Un compte sans classe (nouveau) le voit
 *   en fenêtre, les autres en bandeau. « Plus tard » = 30 jours, « Je travaille seul » = toujours.
 * Comptes anonymes exclus.
 */
export function SchoolHomeNotice() {
  const { user } = useAuth();
  const [notice, setNotice] = useState<Notice>({ kind: 'none' });

  const load = useCallback(async () => {
    if (!user || user.is_anonymous) return;
    try {
      const school = await fetchMySchool();
      if (school) {
        const pending = pendingRequests(school);
        if (pending.length > 0) setNotice({ kind: 'requests', count: pending.length });
        else if (school.promotedAt && school.myStatus === 'active') setNotice({ kind: 'promoted', school });
        else setNotice({ kind: 'none' });
        return;
      }
      const state = sanitizeSchoolPrompt(await fetchPreference<unknown>(user.id, SCHOOL_PROMPT_PREFERENCE));
      if (!shouldAskSchool(state, false)) { setNotice({ kind: 'none' }); return; }
      setNotice({ kind: 'ask', firstTime: (await countMyClasses(user.id)) === 0 });
    } catch {
      // Rien d'essentiel : l'accueil reste sans bandeau.
      setNotice({ kind: 'none' });
    }
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  const answer = (state: SchoolPromptState) => {
    if (user) void savePreference(user.id, SCHOOL_PROMPT_PREFERENCE, state);
    setNotice({ kind: 'none' });
  };
  const later = () => answer(snoozeSchoolPrompt());
  const solo = () => answer({ solo: true });

  if (notice.kind === 'requests') {
    return (
      <div className="college-banner">
        <span className="college-banner__text">
          {notice.count} collègue{notice.count > 1 ? 's demandent' : ' demande'} à rejoindre ton collège.
        </span>
        <Link className="btn btn--ghost" to="/college">Voir les demandes</Link>
      </div>
    );
  }

  if (notice.kind === 'promoted') {
    return (
      <div className="college-banner">
        <span className="college-banner__text">
          Tu es maintenant administrateur du collège {notice.school.name} : l’ancien administrateur est parti.
        </span>
        <Link className="btn btn--ghost" to="/college">Mon collège</Link>
      </div>
    );
  }

  if (notice.kind !== 'ask') return null;

  const buttons = (
    <div className="college-actions">
      <button className="btn btn--ghost" onClick={later}>Plus tard</button>
      <button className="btn btn--ghost" onClick={solo}>Je travaille seul</button>
    </div>
  );

  if (notice.firstTime) {
    return (
      <Modal isOpen onClose={later} title="Dans quel collège enseignes-tu ?" size="xl" footer={buttons}>
        <SchoolFinder onDone={() => setNotice({ kind: 'none' })} />
      </Modal>
    );
  }

  return (
    <div className="college-banner">
      <span className="college-banner__text">
        Dans quel collège enseignes-tu ? Avec tes collègues, un élève garde un seul code pour tous ses professeurs.
      </span>
      <div className="college-actions">
        <Link className="btn btn--primary" to="/college">Répondre</Link>
        {buttons}
      </div>
    </div>
  );
}
