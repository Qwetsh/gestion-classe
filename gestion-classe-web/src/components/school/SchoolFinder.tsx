import { useEffect, useState } from 'react';
import { useUIFeedback } from '../../contexts/UIFeedbackContext';
import { useSettings } from '../../contexts/SettingsContext';
import {
  createSchool, joinSchool, schoolErrorMessage, searchSchools, type SchoolSearchResult,
} from '../../lib/schoolQueries';

/**
 * Sans collège : chercher le sien (nom, commune, UAI) et demander à le rejoindre, ou le créer.
 * Le nom affiché et la matière sont ce que les collègues verront (« Partagé avec : SVT »).
 * Si l'établissement des documents est vide, il prend le nom du collège choisi.
 */
export function SchoolFinder({ onDone }: { onDone: () => void }) {
  const { toast } = useUIFeedback();
  const { settings, updateSettings } = useSettings();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SchoolSearchResult[] | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [subject, setSubject] = useState('');
  const [creating, setCreating] = useState(false);
  const [newSchool, setNewSchool] = useState({ name: '', city: '', uai: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setResults(null); return; }
    let cancelled = false;
    const t = window.setTimeout(() => {
      searchSchools(q).then((r) => { if (!cancelled) setResults(r); }).catch(() => { if (!cancelled) setResults([]); });
    }, 250);
    return () => { cancelled = true; window.clearTimeout(t); };
  }, [query]);

  const profileReady = displayName.trim().length >= 2;

  const fillEstablishment = (name: string) => {
    if (settings.establishment.name.trim()) return;
    updateSettings({ establishment: { ...settings.establishment, name } });
  };

  const run = async (action: () => Promise<void>, schoolName: string, done: string) => {
    if (!profileReady) { toast('Indique d’abord le nom que verront tes collègues.', 'warning'); return; }
    setBusy(true);
    try {
      await action();
      fillEstablishment(schoolName);
      toast(done, 'success');
      onDone();
    } catch (e) {
      toast(schoolErrorMessage(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const me = { displayName: displayName.trim(), subject: subject.trim() };

  return (
    <div className="college-card">
      <h2>Ton collège</h2>
      <p className="college-muted">
        Avec tes collègues du même collège, un élève garde un seul code pour tous ses professeurs, et tu récupères
        les élèves d’une classe sans les recréer.
      </p>

      <div className="college-form">
        <label className="college-field">
          Ton nom, tel que tes collègues le verront
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Ex. : M. Martin" maxLength={80} />
        </label>
        <label className="college-field">
          Ta matière
          <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Ex. : SVT" maxLength={80} />
        </label>
      </div>

      {!creating ? (
        <>
          <label className="college-field">
            Chercher ton collège (nom, commune ou numéro UAI)
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Au moins 2 lettres" />
          </label>
          {results && results.length > 0 && (
            <ul className="college-list">
              {results.map((s) => (
                <li key={s.id} className="college-row">
                  <div className="college-row__main">
                    <span className="college-row__title">
                      {s.name}
                      {!s.verified && <span className="college-tag college-tag--wait">pas encore vérifié</span>}
                    </span>
                    <span className="college-row__sub">
                      {[s.city, s.uai, `${s.memberCount} professeur${s.memberCount > 1 ? 's' : ''}`].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                  <button className="btn btn--ghost" disabled={busy || !profileReady}
                    onClick={() => run(() => joinSchool(s.id, me), s.name, 'Demande envoyée à l’administrateur du collège.')}>
                    Demander à rejoindre
                  </button>
                </li>
              ))}
            </ul>
          )}
          {results && results.length === 0 && <p className="college-muted">Aucun collège trouvé.</p>}
          <div className="college-actions">
            <span className="college-muted">Ton collège n’est pas dans l’app ?</span>
            <button className="btn btn--ghost" onClick={() => setCreating(true)}>Le créer</button>
          </div>
        </>
      ) : (
        <>
          <div className="college-form">
            <label className="college-field">
              Nom du collège
              <input value={newSchool.name} onChange={(e) => setNewSchool({ ...newSchool, name: e.target.value })} />
            </label>
            <label className="college-field">
              Commune
              <input value={newSchool.city} onChange={(e) => setNewSchool({ ...newSchool, city: e.target.value })} />
            </label>
            <label className="college-field">
              Numéro UAI (facultatif)
              <input value={newSchool.uai} onChange={(e) => setNewSchool({ ...newSchool, uai: e.target.value })} placeholder="Ex. : 0570000A" />
            </label>
          </div>
          <p className="college-muted">
            Tu en deviens l’administrateur : tu acceptes les demandes de tes collègues. La récupération d’élèves
            s’ouvre une fois le collège vérifié.
          </p>
          <div className="college-actions">
            <button className="btn btn--primary" disabled={busy || !profileReady || newSchool.name.trim().length < 3}
              onClick={() => run(() => createSchool(newSchool, me), newSchool.name.trim(), 'Collège créé.')}>
              Créer le collège
            </button>
            <button className="btn btn--ghost" onClick={() => setCreating(false)}>Revenir à la recherche</button>
          </div>
        </>
      )}
    </div>
  );
}
