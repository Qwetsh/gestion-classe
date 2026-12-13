import { ChevronLeft, ChevronRight, Users } from 'lucide-react';
import { spaceTitle, type StudentSpace } from '../../lib/studentDashboard';

interface Props {
  spaces: StudentSpace[];
  /** Le choix est en cours de chargement : les lignes ne répondent plus. */
  busy: boolean;
  error: string | null;
  onChoose: (studentId: string) => void;
  onBack: () => void;
}

/**
 * « Avec quel professeur ? » : le code de l'élève ouvre son espace chez plusieurs professeurs du
 * même collège. Chaque espace est celui d'un professeur (ses notes, ses tampons, son classeur) ;
 * l'appareil garde le choix, et l'accueil permet d'en changer.
 */
export function StudentSpaceChooser({ spaces, busy, error, onChoose, onBack }: Props) {
  return (
    <div className="el-login">
      <div className="el-card el-login__card">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <span className="el-icon-box" style={{ width: 48, height: 48 }}><Users size={26} strokeWidth={1.8} aria-hidden /></span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <h1 className="el-h1" style={{ fontSize: 28, lineHeight: '34px' }}>Avec quel professeur ?</h1>
            <p className="el-login__text">Ton code ouvre ton espace chez plusieurs professeurs. Choisis celui que tu veux voir.</p>
          </div>
        </div>

        <div className="el-card" role="list">
          {spaces.map((s) => (
            <button key={s.student_id} type="button" role="listitem" className="el-row" disabled={busy} onClick={() => onChoose(s.student_id)}>
              <span className="el-row__body">
                <span className="el-row__title">{spaceTitle(s)}</span>
                {s.class_name && <span className="el-row__meta">{s.class_name}</span>}
              </span>
              <ChevronRight size={20} className="el-row__chev" aria-hidden />
            </button>
          ))}
        </div>
        {error && <p className="el-error" role="alert">{error}</p>}

        <button type="button" className="el-back" onClick={onBack} disabled={busy}>
          <ChevronLeft size={22} aria-hidden /> Changer de code
        </button>
      </div>
    </div>
  );
}
