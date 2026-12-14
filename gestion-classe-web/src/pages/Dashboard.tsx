import { useEffect, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { Layout } from '../components/Layout';
import { LiveSessionLauncher } from '../components/live-session/LiveSessionLauncher';
import { GroupSessionLauncher } from '../components/live-session/GroupSessionLauncher';
import { BoardWorkspace } from '../components/classroom/BoardWorkspace';
import { draftTab } from '../lib/boardTabs';
import { OpenPreparedBoard } from '../components/course/OpenPreparedBoard';
import { HomeDataProvider, useHomeData } from '../components/home/HomeDataContext';
import { HomeGrid } from '../components/home/HomeGrid';
import { HomeEditBar } from '../components/home/HomeEditBar';
import { HOME_MODULE_IDS } from '../components/home/homeModules';
import { initHomeLayout, setEditing, useHomeLayoutStore } from '../components/home/homeLayoutStore';
import { formatDayFr, formatTime, isSameDay } from '../components/home/homeHelpers';
import { SchoolHomeNotice } from '../components/school/SchoolHomeNotice';
import '../styles/refonte-accueil.css';

/**
 * Page d'accueil : en-tête + grille de modules personnalisable.
 * Les données vivent dans HomeDataProvider, le contenu dans components/home/modules,
 * la disposition dans homeLayoutStore (cf. PLAN_accueil_modulaire.md).
 */
export function Dashboard() {
  const { user } = useAuth();
  /** Ardoise libre, ou tableau préparé (cours rédigé ou tableau blanc, choisi à l'ouverture). */
  const [boardOpen, setBoardOpen] = useState<'draft' | { id: string; title: string; present?: boolean; inClass?: boolean } | null>(null);
  const [boardVersion, setBoardVersion] = useState(0);

  // Chargement de la disposition enregistrée
  useEffect(() => {
    if (user) void initHomeLayout(user.id, HOME_MODULE_IDS);
  }, [user]);

  // Quitter la page met fin à l'édition
  useEffect(() => () => setEditing(false), []);

  return (
    <Layout fluid>
      <HomeDataProvider boardVersion={boardVersion} onOpenBoard={(board) => setBoardOpen(board ?? 'draft')}>
        <HomeContent />
      </HomeDataProvider>
      {boardOpen === 'draft' && (
        <BoardWorkspace initial={draftTab()} userId={user?.id ?? ''} chrome="ribbon" onClose={() => { setBoardOpen(null); setBoardVersion(v => v + 1); }} />
      )}
      {boardOpen && boardOpen !== 'draft' && (
        <OpenPreparedBoard key={`${boardOpen.id}:${boardOpen.present ? 'p' : 'e'}`} board={boardOpen} present={boardOpen.present} inClass={boardOpen.inClass} userId={user?.id ?? ''} onClose={() => { setBoardOpen(null); setBoardVersion(v => v + 1); }} />
      )}
    </Layout>
  );
}

function HomeContent() {
  const { isLoading, now, tomorrow, pronoteConnected, nextLesson, tomorrowLessons } = useHomeData();
  const { layout, editing } = useHomeLayoutStore();

  if (isLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: 256 }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 32, height: 32, border: '3px solid var(--indigo)', borderTopColor: 'transparent', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }} />
          <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>Chargement...</span>
        </div>
      </div>
    );
  }

  return (
    // Direction C : la date EST le titre de la page (plus de « Accueil » répété sous la date) ;
    // la phrase « prochaine séance » suit en texte secondaire sur la même ligne.
    <div className={`dash rf-accueil ${editing ? 'dash--editing' : ''}`}>
      <div className="dash__head">
        <h1 className="dash__title">{formatDayFr(now)}</h1>
        {pronoteConnected && nextLesson && !editing && (
          <p className="dash__subtitle">
            {isSameDay(nextLesson.startDate, tomorrow) ? 'Demain' : 'Prochaine séance'},{' '}
            {tomorrowLessons.length > 0 ? (
              <>{tomorrowLessons.length} séances. Commence par <strong>{nextLesson.groupNames[0] || nextLesson.classNames[0] || nextLesson.subject || 'Cours'}</strong>, {formatTime(nextLesson.startDate)}.</>
            ) : (
              <>commence par <strong>{nextLesson.groupNames[0] || nextLesson.classNames[0] || nextLesson.subject || 'Cours'}</strong>, {formatTime(nextLesson.startDate)}.</>
            )}
          </p>
        )}
      </div>

      {!editing && <SchoolHomeNotice />}

      {editing && <HomeEditBar layout={layout} />}

      {!editing && (
        // Les lanceurs ne s'affichent que sur téléphone (garde isMobile dans chaque composant)
        <div className="rf-launchers">
          <LiveSessionLauncher />
          <GroupSessionLauncher />
        </div>
      )}

      <HomeGrid layout={layout} editing={editing} />
    </div>
  );
}
