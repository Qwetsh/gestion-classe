import { useCallback, useEffect, useState } from 'react';
import { useUIFeedback } from '../../contexts/UIFeedbackContext';
import {
  createClassForSchoolClass, fetchMyClasses, linkClassToSchoolClass, listSchoolClasses, schoolErrorMessage,
  unlinkClass, type MyClass, type MySchool, type SchoolClass,
} from '../../lib/schoolQueries';
import { SchoolStudentPicker } from './SchoolStudentPicker';

/**
 * Classes du collège pour une année : nom, nombre d'élèves, professeurs.
 * « J'ai cette classe » rattache une de mes classes (ou en crée une) ; « Récupérer les élèves »
 * ouvre la liste cochable. « Ajouter au collège » déclare une de mes classes qui n'y est pas.
 */
export function SchoolClassesPanel({ school, userId }: { school: MySchool; userId: string }) {
  const { toast, confirm } = useUIFeedback();
  const [year, setYear] = useState(school.schoolYear);
  const [schoolClasses, setSchoolClasses] = useState<SchoolClass[] | null>(null);
  const [myClasses, setMyClasses] = useState<MyClass[]>([]);
  const [choosing, setChoosing] = useState<string | null>(null);
  const [choice, setChoice] = useState('');
  const [picking, setPicking] = useState<{ schoolClass: SchoolClass; targets: MyClass[] } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [sc, mine] = await Promise.all([listSchoolClasses(year), fetchMyClasses(userId)]);
      setSchoolClasses(sc);
      setMyClasses(mine);
    } catch (e) {
      toast(schoolErrorMessage(e), 'error');
      setSchoolClasses([]);
    }
  }, [year, userId, toast]);

  useEffect(() => { void load(); }, [load]);

  const guard = async (action: () => Promise<void>) => {
    setBusy(true);
    try { await action(); await load(); } catch (e) { toast(schoolErrorMessage(e), 'error'); } finally { setBusy(false); }
  };

  const linkedTo = (sc: SchoolClass) => myClasses.filter((c) => c.schoolClassId === sc.id);
  const unlinked = myClasses.filter((c) => !c.schoolClassId);

  const confirmChoice = (sc: SchoolClass) => guard(async () => {
    if (choice === '__new') await createClassForSchoolClass(userId, sc.name, sc.id);
    else if (choice) await linkClassToSchoolClass(choice, { schoolClassId: sc.id });
    else return;
    setChoosing(null);
    setChoice('');
    toast(`Ta classe est rattachée à la ${sc.name} du collège.`, 'success');
  });

  const detach = (c: MyClass, sc: SchoolClass) => guard(async () => {
    if (!await confirm({
      title: 'Détacher la classe',
      message: `Ta classe ${c.name} ne sera plus rattachée à la ${sc.name} du collège.`,
      details: 'Ses élèves restent chez toi, avec leur code.',
      confirmLabel: 'Détacher',
    })) return;
    await unlinkClass(c.id);
  });

  return (
    <div className="college-card">
      <div className="college-card__head">
        <h2>Classes du collège</h2>
        {school.schoolYears.length > 1 && (
          <div className="segbtn" title="De juillet à septembre, deux années sont proposées">
            {school.schoolYears.map((y) => (
              <button key={y} className={`segbtn__b ${y === year ? 'is-on' : ''}`} onClick={() => setYear(y)}>{y}</button>
            ))}
          </div>
        )}
      </div>
      {school.schoolYears.length > 1 && (
        <p className="college-note">Nous sommes entre deux années scolaires : choisis l’année des classes que tu rattaches.</p>
      )}
      {!school.verified && (
        <p className="college-note">
          Ce collège n’est pas encore vérifié. Tu peux déjà rattacher tes classes ; la récupération d’élèves s’ouvrira après la vérification.
        </p>
      )}

      {schoolClasses === null ? (
        <p className="college-muted">Chargement…</p>
      ) : schoolClasses.length === 0 ? (
        <p className="college-muted">Aucune classe du collège pour {year}. Ajoute les tiennes ci-dessous.</p>
      ) : (
        <ul className="college-list">
          {schoolClasses.map((sc) => {
            const mine = linkedTo(sc);
            return (
              <li key={sc.id} className="college-row" style={{ flexWrap: 'wrap' }}>
                <div className="college-row__main">
                  <span className="college-row__title">
                    {sc.name}
                    {mine.length > 0 && <span className="college-tag">ma classe{mine.length > 1 ? 's' : ''} : {mine.map((c) => c.name).join(', ')}</span>}
                  </span>
                  <span className="college-row__sub">
                    {sc.studentCount} élève{sc.studentCount > 1 ? 's' : ''}
                    {sc.teachers.length > 0 && ` · ${sc.teachers.join(', ')}`}
                  </span>
                </div>
                <div className="college-actions">
                  {mine.length > 0 ? (
                    <>
                      <button className="btn btn--ghost" disabled={busy || !school.verified}
                        onClick={() => setPicking({ schoolClass: sc, targets: mine })}>
                        Récupérer les élèves
                      </button>
                      {mine.map((c) => (
                        <button key={c.id} className="btn btn--ghost" disabled={busy} onClick={() => detach(c, sc)}>
                          Détacher {mine.length > 1 ? c.name : ''}
                        </button>
                      ))}
                    </>
                  ) : choosing === sc.id ? (
                    <>
                      <select value={choice} onChange={(e) => setChoice(e.target.value)}
                        style={{ font: 'inherit', fontSize: 14, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--border-strong)' }}>
                        <option value="">Choisir…</option>
                        {unlinked.map((c) => <option key={c.id} value={c.id}>Ma classe {c.name}</option>)}
                        <option value="__new">Créer une classe « {sc.name} »</option>
                      </select>
                      <button className="btn btn--primary" disabled={busy || !choice} onClick={() => confirmChoice(sc)}>Rattacher</button>
                      <button className="btn btn--ghost" onClick={() => { setChoosing(null); setChoice(''); }}>Annuler</button>
                    </>
                  ) : (
                    <button className="btn btn--ghost" disabled={busy} onClick={() => { setChoosing(sc.id); setChoice(''); }}>
                      J’ai cette classe
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {unlinked.length > 0 && (
        <>
          <h2 style={{ marginTop: 8 }}>Mes classes pas encore au collège</h2>
          <p className="college-muted">
            Ajoute une classe pour que tes collègues qui l’ont aussi puissent récupérer ses élèves, avec les mêmes codes.
          </p>
          <ul className="college-list">
            {unlinked.map((c) => (
              <li key={c.id} className="college-row">
                <span className="college-row__title">{c.name}</span>
                <button className="btn btn--ghost" disabled={busy}
                  onClick={() => guard(async () => {
                    await linkClassToSchoolClass(c.id, { newName: c.name, schoolYear: year });
                    toast(`${c.name} ajoutée au collège.`, 'success');
                  })}>
                  Ajouter au collège
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      {picking && (
        <SchoolStudentPicker
          schoolClass={picking.schoolClass}
          targets={picking.targets}
          onClose={() => setPicking(null)}
          onImported={() => { setPicking(null); void load(); }}
        />
      )}
    </div>
  );
}
