import { useEffect, useMemo, useState } from 'react';
import { Modal } from './Modal';
import { parseGradeDetails } from '../lib/gradeDetails';
import {
  buildCorrectionsPdf,
  correctionsPageCount,
  correctionsPdfName,
  evaluationTitle,
  type CorrectionSheet,
} from '../lib/correctionsPdf';
import {
  DEFAULT_DAYS,
  LINK_DAYS,
  evalUrl,
  fetchEvalLinksStatus,
  fetchPrintedPriorities,
  prepareQr,
  qrNotice,
  revokeEvalLinks,
} from '../lib/correctionQr';
import type { AssessmentRow } from '../lib/evaluationQueries';
import { correctionsDocxBlob } from '../lib/correctionsDocx';
import { buildCopiesMarkdown, studentLabels } from '../lib/copiesMarkdown';
import { downloadText } from '../lib/productionsExport';

export interface ExportableRow {
  student: { id: string; pseudo: string };
  grade: {
    grade: number | null;
    is_validated: boolean;
    details?: unknown;
    grade_raw?: number | null;
    status?: string | null;
  } | null;
  /** Transcription de la copie (migration 056), pour l'export Markdown. */
  transcript?: unknown;
}

type ExportFormat = 'pdf' | 'word' | 'md';

const FORMATS: [ExportFormat, string, string][] = [
  ['pdf', 'PDF à imprimer', 'Récapitulatif et une fiche par élève, comme le Word du Correcteur.'],
  ['word', 'Word modifiable', 'Le même contenu en .docx, pour retoucher un commentaire avant d’imprimer.'],
  ['md', 'Markdown pour Claude', 'Sans aucun nom : « Élève 01, 02… ». Pour un bilan de classe ou des remédiations.'],
];

function downloadBlob(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Fiches exportables (élèves avec un détail de correction), dans l'ordre de la liste. */
export function exportableSheets(rows: ExportableRow[]): (CorrectionSheet & { studentId: string; raw: unknown })[] {
  return rows.flatMap((r) => {
    const details = parseGradeDetails(r.grade?.details);
    if (!r.grade || !details) return [];
    return [{
      studentId: r.student.id,
      pseudo: r.student.pseudo,
      grade: r.grade.grade,
      validated: r.grade.is_validated,
      details,
      raw: r.grade.details,
    }];
  });
}

/**
 * QR code personnel sur les fiches : `true` (case cochée), `false`, ou `'auto'` pour la
 * réimpression d'un seul élève (QR seulement si l'éval a déjà des liens valables : la même fiche
 * ressort avec le même QR).
 */
export interface PdfQrOptions { qr: boolean | 'auto'; days?: number }

/**
 * Télécharge le PDF des fiches choisies. Avec le QR, les jetons sont demandés au serveur ; s'il ne
 * répond pas, le PDF sort quand même, sans QR, et le message rendu le dit (null si tout va bien).
 */
export async function downloadCorrectionsPdf(
  assessment: AssessmentRow,
  sheets: (CorrectionSheet & { studentId?: string; raw: unknown })[],
  summary: boolean,
  single?: string,
  opts: PdfQrOptions = { qr: false },
): Promise<string | null> {
  const className = assessment.classes?.name ?? '';
  let printed: (CorrectionSheet & { raw: unknown })[] = sheets;
  let notice: string | null = null;
  let wanted = opts.qr === true;
  if (opts.qr === 'auto') {
    try {
      wanted = (await fetchEvalLinksStatus(assessment.id)).count > 0;
    } catch {
      notice = qrNotice(sheets.length, sheets.length, true);
    }
  }
  if (wanted) {
    const ids = sheets.map((s) => s.studentId).filter((id): id is string => !!id);
    const qr = await prepareQr(assessment, ids, opts.days ?? DEFAULT_DAYS);
    printed = sheets.map((s) => (s.studentId
      ? { ...s, qrUrl: qr.urls.get(s.studentId) ?? null, priorites: qr.priorites.get(s.studentId) ?? null }
      : s));
    notice = qrNotice(qr.missing, sheets.length, false);
  }
  const doc = buildCorrectionsPdf({
    assessmentName: assessment.name,
    evaluationTitle: evaluationTitle(sheets.map((s) => s.raw)),
    className,
    sheets: printed,
    summary,
  });
  doc.save(correctionsPdfName(className, assessment.name, single));
  return notice;
}

const QR_PREF = 'gc-export-corrections-qr';
const readQrPref = (): boolean => {
  try { return localStorage.getItem(QR_PREF) === '1'; } catch { return false; }
};
const writeQrPref = (on: boolean): void => {
  try { localStorage.setItem(QR_PREF, on ? '1' : '0'); } catch { /* navigation privée */ }
};

const dateFr = (iso: string): string => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

/**
 * « Exporter les corrections » : fiches de la classe à imprimer (même fiche que le Word du
 * Correcteur). Par défaut les notes validées seulement ; les brouillons se cochent un à un.
 */
export function ExportCorrectionsDialog({
  assessment,
  rows,
  onClose,
}: {
  assessment: AssessmentRow;
  rows: ExportableRow[];
  onClose: () => void;
}) {
  const sheets = useMemo(() => exportableSheets(rows), [rows]);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(sheets.filter((s) => s.validated).map((s) => s.studentId)));
  const [summary, setSummary] = useState(true);
  const [format, setFormat] = useState<ExportFormat>('pdf');
  const [withTranscripts, setWithTranscripts] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState(readQrPref);
  const [days, setDays] = useState<number>(DEFAULT_DAYS);
  const [linkStatus, setLinkStatus] = useState<{ count: number; until: string | null } | 'error' | null>(null);
  const [priorites, setPriorites] = useState<Map<string, string[]>>(new Map());
  const [pages, setPages] = useState<{ without: number; with: number } | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const labels = useMemo(() => studentLabels(rows.map((r) => r.student)), [rows]);
  const hasTranscripts = rows.some((r) => !!r.transcript);
  const chosen = sheets.filter((s) => picked.has(s.studentId));
  const draftsLeftOut = sheets.filter((s) => !s.validated && !picked.has(s.studentId)).length;
  const qrOn = format === 'pdf' && qr;

  // Liens déjà créés pour cette éval, et priorités des élèves (pour la ligne et le nombre de pages)
  useEffect(() => {
    if (!qrOn) return;
    let live = true;
    fetchEvalLinksStatus(assessment.id)
      .then((st) => { if (live) setLinkStatus(st); })
      .catch(() => { if (live) setLinkStatus('error'); });
    fetchPrintedPriorities(assessment, sheets.map((s) => s.studentId))
      .then((p) => { if (live) setPriorites(p); })
      .catch(() => { /* sans priorités : la fiche sort sans la ligne */ });
    return () => { live = false; };
  }, [qrOn, assessment, sheets]);

  // Nombre de pages sans et avec le QR : le QR peut faire passer de deux fiches à une par page
  useEffect(() => {
    if (!qrOn || chosen.length === 0) { setPages(null); return; }
    setPages(null);
    const timer = setTimeout(() => {
      const base = { assessmentName: assessment.name, evaluationTitle: evaluationTitle(chosen.map((s) => s.raw)), className: assessment.classes?.name ?? '', summary };
      const placeholder = evalUrl('A'.repeat(20));
      setPages({
        without: correctionsPageCount({ ...base, sheets: chosen }),
        with: correctionsPageCount({ ...base, sheets: chosen.map((s) => ({ ...s, qrUrl: placeholder, priorites: priorites.get(s.studentId) ?? null })) }),
      });
    }, 150);
    return () => clearTimeout(timer);
    // `chosen` change d'identité à chaque rendu : on suit ce qui le fait vraiment changer
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qrOn, picked, sheets, summary, priorites, assessment]);

  const revoke = async () => {
    setRevoking(true);
    setError(null);
    try {
      await revokeEvalLinks(assessment.id);
      setLinkStatus({ count: 0, until: null });
      setNotice('Liens coupés : les QR déjà imprimés pour cette éval ne mènent plus à rien. Un nouvel export en crée de nouveaux.');
    } catch {
      setError('Les liens n’ont pas pu être coupés (pas de connexion ?). Réessaie.');
    } finally {
      setRevoking(false);
      setConfirmRevoke(false);
    }
  };

  const exportNow = async () => {
    const className = assessment.classes?.name ?? '';
    setBusy(true);
    setError(null);
    try {
      if (format === 'pdf') {
        const msg = await downloadCorrectionsPdf(assessment, chosen, summary, undefined, { qr: qrOn, days });
        // Fiches sorties sans QR : la fenêtre reste ouverte pour le dire
        if (msg) {
          setNotice(msg);
          return;
        }
      } else if (format === 'word') {
        const blob = await correctionsDocxBlob({
          assessmentName: assessment.name,
          evaluationTitle: evaluationTitle(chosen.map((s) => s.raw)),
          className,
          sheets: chosen,
          summary,
        });
        downloadBlob(correctionsPdfName(className, assessment.name).replace(/\.pdf$/, '.docx'), blob);
      } else {
        const { markdown } = buildCopiesMarkdown({
          assessmentName: assessment.name,
          className,
          bareme: Number(assessment.bareme_total ?? 20),
          roster: rows.map((r) => r.student),
          grades: Object.fromEntries(rows.filter((r) => r.grade).map((r) => [r.student.id, {
            grade: r.grade!.grade,
            grade_raw: r.grade!.grade_raw ?? null,
            status: r.grade!.status ?? 'noted',
            is_validated: r.grade!.is_validated,
            details: r.grade!.details,
          }])),
          transcripts: Object.fromEntries(rows.map((r) => [r.student.id, r.transcript])),
          only: new Set(chosen.map((s) => s.studentId)),
          withTranscripts: withTranscripts && hasTranscripts,
        });
        downloadText(correctionsPdfName(className, assessment.name).replace(/\.pdf$/, '_anonyme.md'), markdown);
      }
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export impossible');
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <Modal isOpen onClose={onClose} title={`Exporter les corrections · ${assessment.classes?.name ?? ''}`} size="lg">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="radiogroup" aria-label="Format">
          {FORMATS.map(([id, label]) => (
            <button
              key={id}
              role="radio"
              aria-checked={format === id}
              onClick={() => setFormat(id)}
              style={{ ...btn, ...(format === id ? { background: 'var(--indigo)', color: '#fff', border: '1px solid var(--indigo)' } : {}) }}
            >
              {label}
            </button>
          ))}
        </div>
        <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>
          {FORMATS.find(([id]) => id === format)![2]}
          {format !== 'md' && ' Ni la transcription ni les points à arbitrer.'}
          {format === 'word' && ' Pas de QR code personnel : il n’existe que sur le PDF.'}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={() => setPicked(new Set(sheets.map((s) => s.studentId)))} style={btn}>Tout cocher</button>
          <button onClick={() => setPicked(new Set(sheets.filter((s) => s.validated).map((s) => s.studentId)))} style={btn}>Validées seulement</button>
          <button onClick={() => setPicked(new Set())} style={btn}>Rien</button>
        </div>
        <div style={{ maxHeight: 300, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
          {sheets.length === 0 && <div style={{ padding: 10, color: 'var(--text-dim)' }}>Aucune correction détaillée pour cette classe.</div>}
          {sheets.map((s) => (
            <label key={s.studentId} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 10px', borderBottom: '1px solid var(--border)', cursor: 'pointer' }}>
              <input type="checkbox" checked={picked.has(s.studentId)} onChange={() => toggle(s.studentId)} />
              <span style={{ flex: 1, fontWeight: 600 }}>{s.pseudo}</span>
              <span style={{ color: s.validated ? 'var(--pos)' : 'var(--warn)', fontWeight: 700, fontSize: 12 }}>
                {s.grade ?? '—'}/20{s.validated ? '' : ' · brouillon'}
              </span>
            </label>
          ))}
        </div>
        {draftsLeftOut > 0 && (
          <div style={{ fontSize: 12, color: 'var(--warn)' }}>
            {draftsLeftOut} brouillon{draftsLeftOut > 1 ? 's' : ''} non validé{draftsLeftOut > 1 ? 's' : ''} hors de l’export : coche-les pour les inclure.
          </div>
        )}
        {format !== 'md' && (
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
            <input type="checkbox" checked={summary} onChange={(e) => setSummary(e.target.checked)} />
            Récapitulatif de la classe en première page (notes et réussite par question)
          </label>
        )}
        {format === 'pdf' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
              <input type="checkbox" checked={qr} onChange={(e) => { setQr(e.target.checked); writeQrPref(e.target.checked); setNotice(null); }} />
              QR code personnel sur chaque fiche
            </label>
            {qrOn && (
              <div style={{ marginLeft: 22, display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: 'var(--text-muted)' }}>
                <div>
                  En le scannant, l’élève retrouve sa correction et ses exercices, sans sa note. Tant que l’éval n’est pas
                  publiée ou que les corrections sont retenues, la page dit « pas encore disponible ».
                </div>
                <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  Valable
                  <select value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ fontSize: 12, fontFamily: 'inherit' }}>
                    {LINK_DAYS.map((d) => <option key={d} value={d}>{d} jours</option>)}
                  </select>
                  (une réimpression redonne le même QR)
                </label>
                {pages === null && chosen.length > 0 && <div>Calcul du nombre de pages…</div>}
                {pages !== null && pages.with > pages.without && (
                  <div style={{ color: 'var(--warn)', fontWeight: 600 }}>
                    Avec le QR, le PDF fera {pages.with} pages au lieu de {pages.without} : certaines fiches ne tiennent plus à deux par page.
                  </div>
                )}
                {pages !== null && pages.with <= pages.without && <div>{pages.with} page{pages.with > 1 ? 's' : ''}, comme sans le QR.</div>}
                {linkStatus === 'error' && <div style={{ color: 'var(--warn)' }}>Liens existants non vérifiés (pas de connexion ?).</div>}
                {linkStatus !== null && linkStatus !== 'error' && linkStatus.count > 0 && (
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span>
                      {linkStatus.count} lien{linkStatus.count > 1 ? 's' : ''} déjà actif{linkStatus.count > 1 ? 's' : ''} pour cette éval
                      {linkStatus.until ? `, jusqu’au ${dateFr(linkStatus.until)} au plus tard` : ''}.
                    </span>
                    {!confirmRevoke ? (
                      <button onClick={() => setConfirmRevoke(true)} style={{ ...btn, fontSize: 12, padding: '3px 9px' }}>Couper les liens</button>
                    ) : (
                      <span style={{ display: 'flex', gap: 6, alignItems: 'center', color: 'var(--neg)' }}>
                        Les QR déjà imprimés ne mèneront plus à rien.
                        <button onClick={() => { void revoke(); }} disabled={revoking} style={{ ...btn, fontSize: 12, padding: '3px 9px', background: 'var(--neg)', color: '#fff', borderColor: 'var(--neg)' }}>
                          {revoking ? 'Coupure…' : 'Couper'}
                        </button>
                        <button onClick={() => setConfirmRevoke(false)} style={{ ...btn, fontSize: 12, padding: '3px 9px' }}>Annuler</button>
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        {format === 'md' && (
          <>
            {hasTranscripts && (
              <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 }}>
                <input type="checkbox" checked={withTranscripts} onChange={(e) => setWithTranscripts(e.target.checked)} />
                Inclure la transcription des copies
              </label>
            )}
            <details style={{ fontSize: 13 }}>
              <summary style={{ cursor: 'pointer', color: 'var(--text-muted)' }}>Correspondance des numéros (reste dans l’app)</summary>
              <div style={{ columns: 2, marginTop: 6, color: 'var(--text-muted)' }}>
                {rows.map((r) => <div key={r.student.id}><strong>{labels.get(r.student.id)}</strong> · {r.student.pseudo}</div>)}
              </div>
            </details>
            <div style={{ fontSize: 12, color: 'var(--warn)' }}>
              Prénoms et pseudos sont remplacés partout. Relis quand même le fichier avant de le coller : un nom écrit autrement sur une copie peut rester.
            </div>
          </>
        )}
        {notice && <div style={{ fontSize: 13, color: 'var(--warn)' }}>{notice}</div>}
        {error && <div style={{ fontSize: 13, color: 'var(--neg)' }}>{error}</div>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button onClick={onClose} style={btn}>Annuler</button>
          <button
            onClick={() => { void exportNow(); }}
            disabled={chosen.length === 0 || busy}
            style={{ ...btn, background: 'var(--indigo)', color: '#fff', borderColor: 'var(--indigo)', opacity: chosen.length === 0 || busy ? 0.55 : 1 }}
          >
            {busy ? 'Préparation…' : `Télécharger ${format === 'pdf' ? 'le PDF' : format === 'word' ? 'le Word' : 'le Markdown'} (${chosen.length} élève${chosen.length > 1 ? 's' : ''})`}
          </button>
        </div>
      </div>
    </Modal>
  );
}

const btn: React.CSSProperties = {
  padding: '5px 11px', borderRadius: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer',
  border: '1px solid var(--border)', background: 'var(--surface-3)', color: 'var(--text)', fontFamily: 'inherit',
};
