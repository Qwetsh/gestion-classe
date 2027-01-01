import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Layout } from '../components/Layout';
import { gameImage } from '../components/minijeux/gameImages';
import { useUIFeedback } from '../contexts/UIFeedbackContext';
import { fetchGames, setGameOpen, type Game, type GameClass } from '../lib/minijeux/minijeuxQueries';
import '../styles/mini-jeux.css';

/** Onglet « Mini-jeux » : les jeux que les élèves ouvrent avec leur code, et les classes où ils sont ouverts. */
export function MiniGames() {
  const { toast, confirm } = useUIFeedback();
  const [games, setGames] = useState<Game[] | null | 'error'>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setGames(await fetchGames());
    } catch (e) {
      console.error(e);
      setGames((prev) => (Array.isArray(prev) ? prev : 'error'));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const toggle = async (game: Game, c: GameClass) => {
    const open = !c.ouvert;
    // La première ouverture commence à enregistrer des réponses d'élèves : le dire avant.
    if (open && !c.deja_ouvert && !await confirm({
      title: `Ouvrir ${game.nom} à la ${c.nom}`,
      message: 'Les élèves entreront avec leur code à 6 chiffres. Leurs réponses, leurs parties et leurs succès seront enregistrés. Tes collègues qui ont les mêmes élèves, et qui ouvrent aussi le jeu, verront le même suivi.',
      confirmLabel: 'Ouvrir',
      variant: 'neutral',
    })) return;
    setBusy(c.class_id);
    try {
      await setGameOpen(game.id, c.class_id, open);
      toast(open ? `${game.nom} est ouvert à la ${c.nom}.` : `${game.nom} est fermé pour la ${c.nom}. Son suivi reste lisible.`, 'success');
      await load();
    } catch (e) {
      console.error(e);
      toast('Le changement n’a pas été enregistré. Réessaie dans un instant.', 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Layout fluid>
      <div className="mj-page">
        <header className="mj-head">
          <div>
            <h1 className="page-title">Mini-jeux</h1>
            <p className="mj-lead">Les jeux que tes élèves ouvrent avec leur code.</p>
          </div>
        </header>

        {games === null ? <p className="mj-muted">Chargement…</p>
          : games === 'error' ? (
            <div className="mj-error">
              <p>Impossible de lire les mini-jeux pour l’instant.</p>
              <button className="btn btn--ghost" onClick={() => { setGames(null); void load(); }}>Réessayer</button>
            </div>
          ) : games.map((game) => <GameRow key={game.id} game={game} busy={busy} onToggle={toggle} />)}
      </div>
    </Layout>
  );
}

function GameRow({ game, busy, onToggle }: { game: Game; busy: string | null; onToggle: (game: Game, c: GameClass) => void }) {
  const image = gameImage(game);
  const followed = game.classes.some((c) => c.deja_ouvert);
  return (
    <section className="mj-game" aria-label={game.nom}>
      {image && <img className="mj-game__image" src={image} alt="" />}
      <div className="mj-game__body">
        <h2>{game.nom}</h2>
        {game.description && <p className="mj-lead">{game.description}</p>}
        {game.classes.length === 0 ? <p className="mj-muted">Crée d’abord une classe pour lui ouvrir ce jeu.</p> : (
          <table className="mj-classes">
            <thead><tr><th>Classe</th><th>A joué cette semaine</th><th>Ouvert</th></tr></thead>
            <tbody>
              {game.classes.map((c) => (
                <tr key={c.class_id}>
                  <td>{c.deja_ouvert ? <Link to={`/mini-jeux/${game.id}?classe=${c.class_id}`}>{c.nom}</Link> : c.nom}</td>
                  <td className={c.deja_ouvert ? '' : 'mj-muted'}>
                    {!c.deja_ouvert ? 'pas encore ouvert' : c.cette_semaine === 0 ? 'personne' : `${c.cette_semaine} élève${c.cette_semaine > 1 ? 's' : ''} sur ${c.eleves}`}
                  </td>
                  <td>
                    <button
                      type="button" role="switch" aria-checked={c.ouvert} aria-label={`Ouvrir ${game.nom} à la ${c.nom}`}
                      className="mj-switch" disabled={busy !== null} onClick={() => onToggle(game, c)}
                    ><span /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="mj-actions">
          {followed && <Link className="btn btn--accent" to={`/mini-jeux/${game.id}`}>Voir le suivi</Link>}
          <a className="btn btn--ghost" href={game.url} target="_blank" rel="noreferrer">Essayer le jeu</a>
        </div>
      </div>
    </section>
  );
}
