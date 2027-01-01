import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { ClassTab } from '../components/minijeux/ClassTab';
import { NextLessonTab } from '../components/minijeux/NextLessonTab';
import { useAuth } from '../hooks/useAuth';
import { fetchClassFollowUp, fetchGames, fetchLessonsAround, type Game, type LessonsAround } from '../lib/minijeux/minijeuxQueries';
import type { ClassFollowUp } from '../lib/minijeux/followUp';
import '../styles/mini-jeux.css';

const DAY = 86_400_000;
type Period = 'cours' | 'mois' | 'annee';

const longDate = (d: Date) => d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const hour = (d: Date) => (d.getMinutes() ? `${d.getHours()} h ${String(d.getMinutes()).padStart(2, '0')}` : `${d.getHours()} h`);

/** Suivi d'un mini-jeu pour une classe : « Au prochain cours » et « La classe ». */
export function MiniGameFollowUp() {
  const { gameId = '' } = useParams();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [game, setGame] = useState<Game | null | undefined | 'error'>(undefined);
  const [lessons, setLessons] = useState<{ classId: string; around: LessonsAround } | null>(null);
  const [period, setPeriod] = useState<Period>('cours');
  const [loaded, setLoaded] = useState<{ key: string; data: ClassFollowUp; at: Date } | null>(null);
  const [failed, setFailed] = useState(false);
  const [today] = useState(() => Math.floor(Date.now() / DAY) * DAY);

  const tab = params.get('vue') === 'classe' ? 'classe' : 'cours';
  const classes = useMemo(() => (game && game !== 'error' ? game.classes.filter((c) => c.deja_ouvert) : []), [game]);
  // sans choix dans l'adresse : la classe qui a le plus joué cette semaine
  const current = classes.find((c) => c.class_id === params.get('classe'))
    ?? [...classes].sort((a, b) => Number(b.ouvert) - Number(a.ouvert) || b.cette_semaine - a.cette_semaine)[0];
  const classId = current?.class_id ?? null;
  const around = lessons && lessons.classId === classId ? lessons.around : null;

  const go = (changes: Record<string, string>) => setParams((p) => {
    const next = new URLSearchParams(p);
    for (const [k, v] of Object.entries(changes)) next.set(k, v);
    return next;
  }, { replace: true });

  const loadGame = useCallback(() => {
    fetchGames().then((games) => setGame(games.find((g) => g.id === gameId) ?? null)).catch((e) => { console.error(e); setGame('error'); });
  }, [gameId]);
  useEffect(loadGame, [loadGame]);

  const userId = user?.id;
  useEffect(() => {
    if (!userId || !classId) return;
    let live = true;
    // L'emploi du temps n'est pas indispensable : sans lui, on compte sur deux semaines.
    fetchLessonsAround(userId, classId, new Date())
      .catch((e) => { console.error(e); return { previous: null, next: null }; })
      .then((a) => { if (live) setLessons({ classId, around: a }); });
    return () => { live = false; };
  }, [userId, classId]);

  const since = useMemo(() => {
    if (period === 'annee') return null;
    if (period === 'cours' && around?.previous) return around.previous;
    return new Date(today - (period === 'mois' ? 30 : 14) * DAY);
  }, [period, around, today]);
  const key = `${classId}|${since?.toISOString() ?? ''}`;
  const ready = classId !== null && around !== null;

  // Changer vite de classe : la réponse de la précédente, arrivée en retard, est ignorée.
  const wanted = useRef('');
  const load = useCallback(() => {
    if (!ready || !classId) return;
    wanted.current = key;
    fetchClassFollowUp(gameId, classId, since)
      .then((data) => { if (wanted.current === key) { setLoaded({ key, data, at: new Date() }); setFailed(false); } })
      .catch((e) => { console.error(e); if (wanted.current === key) setFailed(true); });
  }, [ready, classId, gameId, since, key]);
  useEffect(load, [load]);

  // Pendant la séance, « La classe » montre qui joue : relire de temps en temps, si l'onglet est regardé.
  useEffect(() => {
    if (tab !== 'classe') return;
    const timer = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 30_000);
    return () => clearInterval(timer);
  }, [tab, load]);

  const shown = loaded?.key === key ? loaded : null;
  const periodLabel = period === 'annee' ? 'Depuis la rentrée' : period === 'mois' ? 'Depuis 30 jours'
    : around?.previous ? `Depuis le cours du ${around.previous.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}` : 'Depuis deux semaines';

  return (
    <Layout fluid>
      <div className="mj-page">
        <header className="mj-head">
          <div>
            <div className="breadcrumb">
              <Link to="/mini-jeux">Mini-jeux</Link>
              <span style={{ margin: '0 6px', color: 'var(--text-dim)' }}>›</span>
              <span className="current">{game && game !== 'error' ? game.nom : 'Suivi'}</span>
            </div>
            <h1 className="page-title">{game && game !== 'error' ? game.nom : 'Suivi'}</h1>
            {around?.next && <p className="mj-lead">Prochain cours avec la {current?.nom} : {longDate(around.next)}, {hour(around.next)}</p>}
            {current && !current.ouvert && <p className="mj-lead">Le jeu est fermé pour la {current.nom}. Son suivi reste lisible.</p>}
          </div>
          {current && (
            <div className="mj-head__choices">
              <select className="mj-select" aria-label="Classe" value={current.class_id} onChange={(e) => go({ classe: e.target.value })}>
                {classes.map((c) => <option key={c.class_id} value={c.class_id}>{c.nom}</option>)}
              </select>
              <select className="mj-select" aria-label="Période" value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
                <option value="cours">{around?.previous ? 'Depuis le dernier cours' : 'Depuis deux semaines'}</option>
                <option value="mois">Depuis 30 jours</option>
                <option value="annee">Depuis la rentrée</option>
              </select>
            </div>
          )}
        </header>

        {game === undefined ? <p className="mj-muted">Chargement…</p>
          : game === 'error' ? (
            <div className="mj-error">
              <p>Impossible de lire ce suivi pour l’instant.</p>
              <button className="btn btn--ghost" onClick={() => { setGame(undefined); loadGame(); }}>Réessayer</button>
            </div>
          ) : game === null ? <p className="mj-muted">Ce jeu n’existe pas ou n’est plus proposé. <Link to="/mini-jeux">Voir les mini-jeux</Link></p>
            : !current ? <p className="mj-muted">Ce jeu n’est encore ouvert à aucune de tes classes. <Link to="/mini-jeux">Ouvrir le jeu à une classe</Link></p>
              : (
                <>
                  <div className="mj-tabs" role="tablist" aria-label="Suivi">
                    <button type="button" role="tab" aria-selected={tab === 'cours'} onClick={() => go({ vue: 'cours' })}>Au prochain cours</button>
                    <button type="button" role="tab" aria-selected={tab === 'classe'} onClick={() => go({ vue: 'classe' })}>La classe</button>
                  </div>
                  {failed && (
                    <div className="mj-error">
                      <p>{shown ? `La lecture a échoué. Voici ce qui était enregistré à ${shown.at.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}.` : 'Impossible de lire le suivi pour l’instant.'}</p>
                      <button className="btn btn--ghost" onClick={() => load()}>Réessayer</button>
                    </div>
                  )}
                  {!shown ? !failed && <p className="mj-muted">Chargement…</p>
                    : tab === 'cours' ? <NextLessonTab data={shown.data} periodLabel={periodLabel} onWiden={period === 'annee' ? null : () => setPeriod('annee')} />
                      : <ClassTab data={shown.data} at={shown.at} className={current.nom} periodLabel={periodLabel} />}
                </>
              )}
      </div>
    </Layout>
  );
}
