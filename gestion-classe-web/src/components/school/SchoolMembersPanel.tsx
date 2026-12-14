import { useState } from 'react';
import { useUIFeedback } from '../../contexts/UIFeedbackContext';
import {
  approveSchoolMember, removeSchoolMember, schoolErrorCode, schoolErrorMessage, type MySchool, type SchoolMember,
} from '../../lib/schoolQueries';

interface Props {
  school: MySchool;
  onChanged: () => void;
  /** Après mon départ : nombre de mes élèves qui ont reçu un nouveau code. */
  onLeft: (recoded: number) => void;
}

/**
 * Collègues du collège ; pour l'administrateur, demandes en attente et retrait d'un membre.
 * « Quitter le collège » : mes élèves partagés reçoivent un nouveau code, chez moi seulement.
 */
export function SchoolMembersPanel({ school, onChanged, onLeft }: Props) {
  const { toast, confirm } = useUIFeedback();
  const [busy, setBusy] = useState<string | null>(null);
  const isAdmin = school.myRole === 'admin';
  const active = school.members.filter((m) => m.status === 'active');
  const pending = school.members.filter((m) => m.status === 'pending');

  const guard = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    try { await action(); } catch (e) { toast(schoolErrorMessage(e), 'error'); } finally { setBusy(null); }
  };

  const approve = (m: SchoolMember) => guard(m.userId, async () => {
    await approveSchoolMember(m.userId);
    toast(`${m.displayName} a rejoint le collège.`, 'success');
    onChanged();
  });

  const refuse = (m: SchoolMember) => guard(m.userId, async () => {
    if (!await confirm({ title: 'Refuser la demande', message: `Refuser la demande de ${m.displayName} ?`, confirmLabel: 'Refuser', variant: 'danger' })) return;
    await removeSchoolMember(m.userId);
    onChanged();
  });

  const removeMember = (m: SchoolMember) => guard(m.userId, async () => {
    if (!await confirm({
      title: 'Retirer du collège',
      message: `Retirer ${m.displayName} du collège ?`,
      details: 'Ses élèves partagés recevront un nouveau code, de son côté seulement. Les tiens ne changent pas.',
      confirmLabel: 'Retirer', variant: 'danger',
    })) return;
    await removeSchoolMember(m.userId);
    onChanged();
  });

  const leave = () => guard('me', async () => {
    const alone = active.length === 1;
    if (!await confirm({
      title: 'Quitter le collège',
      message: alone ? 'Tu es le dernier professeur : le collège sera supprimé.' : 'Quitter le collège ?',
      details: 'Tes élèves partagés avec des collègues recevront un nouveau code, chez toi seulement. La liste des nouveaux codes te sera proposée à imprimer. Tes classes et tes élèves restent chez toi.',
      confirmLabel: 'Quitter', variant: 'danger',
    })) return;
    let result;
    try {
      result = await removeSchoolMember(null);
    } catch (e) {
      if (schoolErrorCode(e) !== 'pending_requests') throw e;
      if (!await confirm({
        title: 'Demandes en attente',
        message: 'Des collègues attendent ton accord pour rejoindre ce collège. En partant, le collège disparaît et leurs demandes avec.',
        confirmLabel: 'Quitter quand même', variant: 'danger',
      })) return;
      result = await removeSchoolMember(null, true);
    }
    onLeft(result.recoded);
  });

  return (
    <>
      {isAdmin && pending.length > 0 && (
        <div className="college-card">
          <h2>Demandes en attente</h2>
          <ul className="college-list">
            {pending.map((m) => (
              <li key={m.userId} className="college-row">
                <div className="college-row__main">
                  <span className="college-row__title">{m.displayName}</span>
                  {m.subject && <span className="college-row__sub">{m.subject}</span>}
                </div>
                <div className="college-actions">
                  <button className="btn btn--primary" disabled={busy !== null} onClick={() => approve(m)}>Accepter</button>
                  <button className="btn btn--ghost" disabled={busy !== null} onClick={() => refuse(m)}>Refuser</button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="college-card">
        <div className="college-card__head">
          <h2>Collègues</h2>
          <button className="btn btn--danger" disabled={busy !== null} onClick={leave}>Quitter le collège</button>
        </div>
        <ul className="college-list">
          {active.map((m) => (
            <li key={m.userId} className="college-row">
              <div className="college-row__main">
                <span className="college-row__title">
                  {m.displayName}{m.isMe && ' (toi)'}
                  {m.role === 'admin' && <span className="college-tag">administrateur</span>}
                </span>
                {m.subject && <span className="college-row__sub">{m.subject}</span>}
              </div>
              {isAdmin && !m.isMe && (
                <button className="btn btn--ghost" disabled={busy !== null} onClick={() => removeMember(m)}>Retirer</button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
