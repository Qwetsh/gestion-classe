import { useMemo, useState } from 'react';
import { familyProgress, followUpCsv, liveNow, type ClassFollowUp, type FamilyProgress, type FollowedStudent } from '../../lib/minijeux/followUp';
import { FAMILIES } from '../../lib/minijeux/verbs';

type Sort = 'nom' | 'derniere' | 'su' | 'a_revoir';

const DAY = 86_400_000;
function lastTime(iso: string | null, now: Date): string {
  if (!iso) return 'jamais';
  const d = new Date(iso);
  const midnight = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((midnight(now) - midnight(d)) / DAY);
  return days <= 0 ? 'aujourd’hui' : days === 1 ? 'hier' : days < 7 ? `il y a ${days} jours` : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}

const ORDER: Record<Sort, (a: FollowedStudent, b: FollowedStudent) => number> = {
  nom: (a, b) => a.pseudo.localeCompare(b.pseudo, 'fr'),
  derniere: (a, b) => (b.enregistre ?? '').localeCompare(a.enregistre ?? ''),
  su: (a, b) => b.su + b.a_rafraichir - a.su - a.a_rafraichir || b.reconnu - a.reconnu,
  a_revoir: (a, b) => b.a_revoir - a.a_revoir,
};

/** Toute la classe : qui joue en ce moment, puis où en est chacun, par famille de verbes. */
export function ClassTab({ data, at, className, periodLabel }: { data: ClassFollowUp; at: Date; className: string; periodLabel: string }) {
  const [sort, setSort] = useState<Sort>('nom');
  const live = useMemo(() => liveNow(data, at), [data, at]);
  const rows = useMemo(() => [...data.eleves].sort(ORDER[sort]).map((s) => ({ s, families: familyProgress(s) })), [data, sort]);

  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob([followUpCsv(data)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `mini-jeu ${className} ${at.toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const head = (key: Sort, label: string) => (
    <th aria-sort={sort === key ? (key === 'nom' ? 'ascending' : 'descending') : undefined}>
      <button type="button" onClick={() => setSort(key)}>{label}</button>
    </th>
  );

  return (
    <>
      {(live.teams.length > 0 || live.silent.length > 0) && (
        <section className="mj-live" aria-label="En ce moment">
          <h2>En ce moment</h2>
          <ul>
            {live.teams.map((t) => <li key={t.key}><b>{t.names.join(' et ')}</b>{t.savedAgo < 1 ? 'enregistré à l’instant' : `enregistré il y a ${t.savedAgo} min`}</li>)}
            {live.silent.map((s) => <li key={s.student_id} className="is-silent"><b>{s.pseudo}</b>entré il y a {s.since} min, rien reçu</li>)}
          </ul>
        </section>
      )}

      <div className="mj-legend">
        <span className="is-known">Sue : écrite juste du premier coup, seul, deux jours différents</span>
        <span className="is-recognised">Reconnue</span>
        <span className="is-review">À revoir</span>
        <button className="btn btn--ghost" onClick={exportCsv}>Exporter (CSV)</button>
      </div>
      <div className="mj-scroll">
        <table className="mj-class">
          <thead>
            <tr>
              {head('nom', 'Élève')}
              {head('derniere', 'Dernière fois')}
              <th className="mj-wide">Réponses</th>
              {FAMILIES.map((f) => <th key={f.key} className="mj-wide">{f.label}</th>)}
              {head('su', 'Sues')}
              {head('a_revoir', 'À revoir')}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ s, families }) => (
              <tr key={s.student_id} className={s.seances ? '' : 'is-absent'}>
                <td><b>{s.pseudo}</b></td>
                <td>{lastTime(s.enregistre, at)}{s.seances > 0 && s.seances === s.seances_equipe && <small>toujours en équipe</small>}</td>
                <td className="mj-wide">{s.reponses > 0 ? s.reponses : '–'}{s.en_equipe > 0 && s.en_equipe < s.reponses && <small>dont {s.en_equipe} en équipe</small>}</td>
                {families.map((f) => <td key={f.key} className="mj-wide"><FamilyBar progress={f} /></td>)}
                <td>{s.seances ? s.su + s.a_rafraichir : '–'}</td>
                <td>{s.seances ? s.a_revoir : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mj-foot">{periodLabel} pour le nombre de réponses ; le reste tient compte de tout ce qui a été joué. Les réponses données en équipe ne comptent jamais comme sues.</p>
    </>
  );
}

/** Une barre par famille, à l'échelle de toutes ses formes : le blanc est ce qui n'a pas encore été vu. */
function FamilyBar({ progress: p }: { progress: FamilyProgress }) {
  if (p.seen === 0) return <span className="mj-muted">pas encore vu</span>;
  const part = (n: number) => `${(n / p.total) * 100}%`;
  const title = `${p.known} sues, ${p.recognised} reconnues, ${p.toReview} à revoir, ${p.total - p.seen} pas encore vues`;
  return (
    <span className="mj-family" role="img" aria-label={title} title={title}>
      <i className="is-known" style={{ width: part(p.known) }} />
      <i className="is-recognised" style={{ width: part(p.recognised) }} />
      <i className="is-review" style={{ width: part(p.toReview) }} />
    </span>
  );
}
