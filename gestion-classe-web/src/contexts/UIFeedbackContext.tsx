import { createContext, useContext, useState, useCallback, useRef } from 'react';
import type { ReactNode } from 'react';

/* ------------------------------------------------------------------ */
/*  TOAST                                                             */
/* ------------------------------------------------------------------ */
type ToastType = 'success' | 'error' | 'warning' | 'info';

interface Toast {
  id: number;
  message: string;
  type: ToastType;
}

const TOAST_ICONS: Record<ToastType, string> = {
  success: '\u2713',
  error: '\u2717',
  warning: '\u26A0',
  info: '\u2139',
};

const TOAST_COLORS: Record<ToastType, { bg: string; text: string; border: string }> = {
  success: { bg: 'var(--pos-soft)', text: 'var(--pos)', border: 'var(--pos)' },
  error: { bg: 'var(--neg-soft)', text: 'var(--neg)', border: 'var(--neg)' },
  warning: { bg: 'rgba(255,152,0,0.12)', text: 'var(--warn)', border: 'var(--warn)' },
  info: { bg: 'var(--indigo-soft)', text: 'var(--indigo)', border: 'var(--indigo)' },
};

/* ------------------------------------------------------------------ */
/*  CONFIRM DIALOG                                                    */
/* ------------------------------------------------------------------ */
interface ConfirmOptions {
  title: string;
  message: string;
  details?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** `neutral` : rien à perdre (ouvrir, activer) ; ni corbeille ni rouge. */
  variant?: 'danger' | 'warning' | 'neutral';
}

interface ConfirmState extends ConfirmOptions {
  resolve: (value: boolean) => void;
}

/* ------------------------------------------------------------------ */
/*  CONTEXT                                                           */
/* ------------------------------------------------------------------ */
interface UIFeedbackContextValue {
  toast: (message: string, type?: ToastType) => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const UIFeedbackContext = createContext<UIFeedbackContextValue | null>(null);

export function useUIFeedback() {
  const ctx = useContext(UIFeedbackContext);
  if (!ctx) throw new Error('useUIFeedback must be used within UIFeedbackProvider');
  return ctx;
}

/* ------------------------------------------------------------------ */
/*  PROVIDER                                                          */
/* ------------------------------------------------------------------ */
let toastId = 0;

export function UIFeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const confirmResolveRef = useRef<((v: boolean) => void) | null>(null);

  const toast = useCallback((message: string, type: ToastType = 'error') => {
    const id = ++toastId;
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 4000);
  }, []);

  const confirm = useCallback((options: ConfirmOptions): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      confirmResolveRef.current = resolve;
      setConfirmState({ ...options, resolve });
    });
  }, []);

  const handleConfirmResult = useCallback((result: boolean) => {
    confirmResolveRef.current?.(result);
    confirmResolveRef.current = null;
    setConfirmState(null);
  }, []);

  return (
    <UIFeedbackContext.Provider value={{ toast, confirm }}>
      {children}

      {/* ---- Toast stack ---- */}
      {toasts.length > 0 && (
        <div
          className="fixed top-4 right-4 flex flex-col gap-2"
          style={{ zIndex: 9999 }}
        >
          {toasts.map((t) => {
            const colors = TOAST_COLORS[t.type];
            return (
              <div
                key={t.id}
                className="flex items-center gap-3 px-4 py-3 min-w-[280px] max-w-[420px] border-l-4 animate-[slideIn_0.25s_ease-out]"
                style={{
                  background: colors.bg,
                  borderLeftColor: colors.border,
                  borderRadius: 'var(--radius)',
                  boxShadow: 'var(--shadow-2)',
                  backdropFilter: 'blur(8px)',
                }}
                role="alert"
              >
                <span
                  className="text-lg font-bold shrink-0 w-6 h-6 flex items-center justify-center rounded-full"
                  style={{ color: colors.text }}
                >
                  {TOAST_ICONS[t.type]}
                </span>
                <span className="text-sm font-medium flex-1" style={{ color: colors.text }}>
                  {t.message}
                </span>
                <button
                  onClick={() => setToasts(prev => prev.filter(x => x.id !== t.id))}
                  className="shrink-0 opacity-60 hover:opacity-100 transition-opacity"
                  style={{ color: colors.text }}
                  aria-label="Fermer"
                >
                  ✕
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* ---- Confirm dialog ---- */}
      {confirmState && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center p-4"
          style={{ zIndex: 9998 }}
          onClick={() => handleConfirmResult(false)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="bg-[var(--surface)] w-full max-w-md overflow-hidden"
            style={{ borderRadius: 'var(--radius)', boxShadow: 'var(--shadow-2)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-6 text-center">
              {confirmState.variant !== 'neutral' && <div
                className="w-14 h-14 mx-auto mb-4 flex items-center justify-center"
                style={{
                  background: confirmState.variant === 'warning'
                    ? 'rgba(255,152,0,0.12)'
                    : 'var(--neg-soft)',
                  borderRadius: 'var(--radius-full)',
                }}
              >
                <span className="text-2xl">
                  {confirmState.variant === 'warning' ? '\u26A0\uFE0F' : '\uD83D\uDDD1\uFE0F'}
                </span>
              </div>}
              <h3 className="text-lg font-semibold text-[var(--text)]">
                {confirmState.title}
              </h3>
              <p className="text-[var(--text-muted)] mt-2 text-sm whitespace-pre-line">
                {confirmState.message}
              </p>
              {confirmState.details && (
                <p
                  className="text-xs text-[var(--text-dim)] mt-3 p-3 bg-[var(--surface-3)] text-left"
                  style={{ borderRadius: 'var(--radius)' }}
                >
                  {confirmState.details}
                </p>
              )}
            </div>

            <div className="px-6 pb-6 flex gap-3">
              <button
                onClick={() => handleConfirmResult(false)}
                className="flex-1 px-4 py-2.5 border border-[var(--border)] text-[var(--text)] hover:bg-[var(--surface-2)] transition-colors font-medium"
                style={{ borderRadius: 'var(--radius)' }}
              >
                {confirmState.cancelLabel || 'Annuler'}
              </button>
              <button
                onClick={() => handleConfirmResult(true)}
                className="flex-1 px-4 py-2.5 text-white hover:opacity-90 transition-all font-medium"
                style={{
                  background: confirmState.variant === 'warning'
                    ? 'linear-gradient(135deg, #FF9800 0%, #F57C00 100%)'
                    : confirmState.variant === 'neutral' ? 'var(--accent-strong)' : 'var(--gradient-error)',
                  borderRadius: 'var(--radius)',
                }}
                autoFocus
              >
                {confirmState.confirmLabel || 'Confirmer'}
              </button>
            </div>
          </div>
        </div>
      )}
    </UIFeedbackContext.Provider>
  );
}
