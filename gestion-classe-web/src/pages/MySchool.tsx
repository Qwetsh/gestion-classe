import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { SchoolFinder } from '../components/school/SchoolFinder';
import { SchoolMembersPanel } from '../components/school/SchoolMembersPanel';
import { SchoolClassesPanel } from '../components/school/SchoolClassesPanel';
import { CodeChangesPanel } from '../components/school/CodeChangesPanel';
import { useAuth } from '../hooks/useAuth';
import { useUIFeedback } from '../contexts/UIFeedbackContext';
import {
  dismissSchoolPromotion, fetchCodeChanges, fetchMySchool, removeSchoolMember, schoolErrorMessage,
  type CodeChange, type MySchool as MySchoolData,
} from '../lib/schoolQueries';
import '../styles/college.css';

/**
 * Page « Mon collège » (collèges partagés, lot F de PLAN_college_partage.md), menu Classes.
 * Quatre états : sans collège (chercher ou créer), demande en attente, membre, administrateur.
 */
export function MySchool() {
  const { user } = useAuth();
  const { toast, confirm } = useUIFeedback();
  /** undefined : chargement ; 'error' : lecture impossible (ne pas proposer d'en chercher un). */
  const [school, setSchool] = useState<MySchoolData | null | undefined | 'error'>(undefined);
  const [changes, setChanges] = useState<CodeChange[]>([]);

  const load = useCallback(async () => {
    try {
      const [s, c] = await Promise.all([fetchMySchool(), fetchCodeChanges()]);
      setSchool(s);
      setChanges(c);
    } catch (e) {
      console.error(e);
      setSchool('error');
    }
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  const withdraw = async () => {
    if (!await confirm({ title: 'Retirer ma demande', message: 'Retirer ta demande pour rejoindre ce collège ?', confirmLabel: 'Retirer' })) return;
    try { await removeSchoolMember(null); await load(); } catch (e) { toast(schoolErrorMessage(e), 'error'); }
  };

  const dismissPromotion = async () => {
    try { await dismissSchoolPromotion(); await load(); } catch (e) { toast(schoolErrorMessage(e), 'error'); }
  };

  const onLeft = (recoded: number) => {
    toast(recoded > 0
      ? `Tu as quitté le collège. ${recoded} élève${recoded > 1 ? 's ont' : ' a'} un nouveau code : la liste est ci-dessous.`
      : 'Tu as quitté le collège.', 'success');
    void load();
  };

  return (
    <Layout fluid>
      <div className="college-page">
        <div>
          <div className="breadcrumb">
            <Link to="/classes" style={{ color: 'var(--text-muted)', fontSize: 12 }}>Classes</Link>
            <span style={{ margin: '0 6px', color: 'var(--text-dim)' }}>›</span>
            <span style={{ color: 'var(--text)', fontSize: 12, fontWeight: 500 }}>Mon collège</span>
          </div>
          <h1 className="page-title">{school && school !== 'error' ? school.name : 'Mon collège'}</h1>
          {school && school !== 'error' && (
            <p className="college-page__lead">
              {[school.city, school.uai].filter(Boolean).join(' · ')}
              {school.myStatus === 'active' && !school.verified && ' · pas encore vérifié'}
            </p>
          )}
        </div>

        <CodeChangesPanel changes={changes} />

        {school === undefined ? (
          <p className="college-muted">Chargement…</p>
        ) : school === 'error' ? (
          <div className="college-card">
            <p className="college-warn">Impossible de lire ton collège pour l’instant (réseau ?).</p>
            <div className="college-actions">
              <button className="btn btn--ghost" onClick={() => { setSchool(undefined); void load(); }}>Réessayer</button>
            </div>
          </div>
        ) : school === null ? (
          <SchoolFinder onDone={() => void load()} />
        ) : school.myStatus === 'pending' ? (
          <div className="college-card">
            <h2>Demande envoyée</h2>
            <p className="college-muted">L’administrateur de ce collège doit accepter ta demande. Les classes te seront proposées ensuite.</p>
            <div className="college-actions">
              <button className="btn btn--ghost" onClick={withdraw}>Retirer ma demande</button>
            </div>
          </div>
        ) : (
          <>
            {school.promotedAt && (
              <div className="college-banner">
                <span className="college-banner__text">
                  L’administrateur est parti : tu es maintenant administrateur du collège. Tu acceptes les demandes de tes collègues.
                </span>
                <button className="btn btn--ghost" onClick={dismissPromotion}>Compris</button>
              </div>
            )}
            <SchoolMembersPanel school={school} onChanged={() => void load()} onLeft={onLeft} />
            {user && <SchoolClassesPanel school={school} userId={user.id} />}
          </>
        )}
      </div>
    </Layout>
  );
}
