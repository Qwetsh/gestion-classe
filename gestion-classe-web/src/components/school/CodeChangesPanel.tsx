import type { CodeChange } from '../../lib/schoolQueries';

/**
 * Nouveaux codes de mes élèves après un départ du collège (le mien ou celui que l'administrateur
 * a décidé). L'ancien code n'ouvre plus rien : la liste se donne aux élèves concernés.
 */
export function CodeChangesPanel({ changes }: { changes: CodeChange[] }) {
  if (changes.length === 0) return null;
  return (
    <div className="college-card college-print">
      <div className="college-card__head">
        <h2>Nouveaux codes de tes élèves</h2>
        <button className="btn btn--ghost no-print" onClick={() => window.print()}>Imprimer</button>
      </div>
      <p className="college-muted">
        En quittant le collège, ces élèves ont reçu un nouveau code, chez toi seulement : leur ancien code ouvre
        désormais leur espace chez tes anciens collègues, pas chez toi. Donne-leur le nouveau.
      </p>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
        <thead>
          <tr style={{ textAlign: 'left', color: 'var(--text-muted)', fontSize: 12 }}>
            <th style={{ padding: '6px 4px' }}>Classe</th>
            <th style={{ padding: '6px 4px' }}>Élève</th>
            <th style={{ padding: '6px 4px' }}>Nouveau code</th>
          </tr>
        </thead>
        <tbody>
          {changes.map((c) => (
            <tr key={c.studentId} style={{ borderTop: '1px solid var(--border)' }}>
              <td style={{ padding: '6px 4px' }}>{c.className}</td>
              <td style={{ padding: '6px 4px' }}>{c.pseudo}</td>
              <td style={{ padding: '6px 4px', fontFamily: 'monospace', fontSize: 16, letterSpacing: 2 }}>{c.newCode}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
