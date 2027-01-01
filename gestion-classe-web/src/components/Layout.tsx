import { useState, useRef, useEffect } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useSettings } from '../contexts/SettingsContext';
import SettingsModal from './SettingsModal';
import { FeedbackDialog } from './FeedbackDialog';
import { AnnouncementBanner } from './AnnouncementBanner';
import { HeldWorksAlert } from './productions/HeldWorksAlert';
import { supabase } from '../lib/supabase';
import { GlobalSearch } from './GlobalSearch';
import type { SettingsSectionKey } from '../lib/settingsSections';
import { MORE_GROUP_ID, activeGroup, isPageActive, singlePageLabel, visibleGroups, type NavGroup } from '../lib/appNav';
import { LogOut, Info, AlertTriangle, CheckCircle2, Bug, Lightbulb, MessageSquare } from 'lucide-react';

const DEV_EMAIL = 'tomicharles@gmail.com';

interface LayoutProps {
  children: ReactNode;
  /** Set true for pages that handle their own max-width (e.g. Classes with sidebar) */
  fluid?: boolean;
  /** Set true for full-bleed pages with no max-width and no padding (e.g. Academy) */
  fullBleed?: boolean;
}

/* ---- SVG icon component (from design handoff) ---- */
function NavIcon({ name, size = 15 }: { name: string; size?: number }) {
  const common = {
    width: size, height: size, viewBox: '0 0 24 24',
    fill: 'none', stroke: 'currentColor', strokeWidth: 1.6,
    strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const,
  };
  switch (name) {
    case 'home': return <svg {...common}><path d="M3 11l9-8 9 8v10a1 1 0 01-1 1h-5v-7h-6v7H4a1 1 0 01-1-1V11z"/></svg>;
    case 'courses': return <svg {...common}><rect x="7" y="3" width="13" height="16" rx="2"/><path d="M4 7v12a2 2 0 002 2h10M11 8h5M11 12h5"/></svg>;
    case 'classes': return <svg {...common}><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 4v16"/></svg>;
    case 'students': return <svg {...common}><circle cx="9" cy="8" r="3.5"/><path d="M2 21c.5-3.5 3.5-6 7-6s6.5 2.5 7 6"/><circle cx="17" cy="7" r="2.5"/><path d="M15 15c3-.5 6 1.5 7 5"/></svg>;
    case 'sessions': return <svg {...common}><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>;
    case 'journal': return <svg {...common}><path d="M6 3h12a1 1 0 011 1v16a1 1 0 01-1 1H6a2 2 0 01-2-2V5a2 2 0 012-2z"/><path d="M8 3v18M11 8h5M11 12h5"/></svg>;
    case 'game': return <svg {...common}><path d="M7.5 7h9a5 5 0 015 5.2l-.3 3.1a2.6 2.6 0 01-4.7 1.3L15 14.5H9l-1.5 2.1a2.6 2.6 0 01-4.7-1.3l-.3-3.1A5 5 0 017.5 7z"/><path d="M8 9.5v3M6.5 11h3M15.5 11h.01M17.5 12.5h.01"/></svg>;
    case 'direct': return <svg {...common}><circle cx="12" cy="12" r="2"/><path d="M8.5 8.5a5 5 0 000 7M15.5 8.5a5 5 0 010 7M5.6 5.6a9 9 0 000 12.8M18.4 5.6a9 9 0 010 12.8"/></svg>;
    case 'analytics': return <svg {...common}><path d="M4 19V9M10 19V5M16 19v-6M22 19H2"/></svg>;
    case 'star': return <svg {...common}><path d="M12 3.5l2.6 5.3 5.9.85-4.25 4.15 1 5.85L12 16.9l-5.25 2.75 1-5.85L3.5 9.65l5.9-.85L12 3.5z"/></svg>;
    case 'group': return <svg {...common}><circle cx="8" cy="9" r="2.8"/><circle cx="16.5" cy="9" r="2.3"/><path d="M3 19c.4-3 2.6-5 5-5s4.6 2 5 5M14.5 16c.6-1.3 1.9-2 3-2 1.8 0 3.2 1.4 3.5 3"/></svg>;
    case 'evaluations': return <svg {...common}><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8.5 12l2.2 2.2 4.5-4.5"/></svg>;
    case 'productions': return <svg {...common}><path d="M5 4h9l5 5v11a1 1 0 01-1 1H5a1 1 0 01-1-1V5a1 1 0 011-1z"/><path d="M14 4v5h5M8 13h8M8 17h5"/></svg>;
    case 'school': return <svg {...common}><path d="M3 21h18M5 21V10l7-5 7 5v11"/><path d="M10 21v-5h4v5M9 11h.01M15 11h.01"/></svg>;
    case 'academy': return <svg {...common}><path d="M4 21V9l4-2.5V4l4 2 4-2v2.5L20 9v12"/><path d="M4 21h16M10 21v-5h4v5"/></svg>;
    case 'flask': return <svg {...common}><path d="M9.5 3v6L4.8 17.4A2 2 0 006.55 20.5h10.9a2 2 0 001.75-3.1L14.5 9V3"/><path d="M8.5 3h7M7.2 14.5h9.6"/></svg>;
    case 'book': return <svg {...common}><path d="M4 4.5A1.5 1.5 0 015.5 3H19v16H5.5A1.5 1.5 0 004 20.5V4.5z"/><path d="M4 17.5h15"/></svg>;
    case 'cloud': return <svg {...common}><path d="M7 18h10.5a3.5 3.5 0 000-7 5 5 0 00-9.7-1.3A3.85 3.85 0 007 18z"/></svg>;
    case 'wrench': return <svg {...common}><path d="M15.5 3.5a5 5 0 00-6.1 6.4l-6 6a2 2 0 102.8 2.8l6-6a5 5 0 006.4-6.1l-3 3-2.8-.3-.3-2.8 3-3z"/></svg>;
    case 'phone': return <svg {...common}><rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M10.5 18.5h3"/></svg>;
    case 'link': return <svg {...common}><path d="M10 13.5a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1.4 1.4"/><path d="M14 10.5a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1.4-1.4"/></svg>;
    case 'dev': return <svg {...common}><path d="M8.5 16.5L4 12l4.5-4.5M15.5 7.5L20 12l-4.5 4.5M13.5 4.5l-3 15"/></svg>;
    case 'bell': return <svg {...common}><path d="M6 8a6 6 0 0112 0v5l2 3H4l2-3V8z"/><path d="M10 20a2 2 0 004 0"/></svg>;
    case 'settings': return <svg {...common}><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z"/></svg>;
    case 'plus': return <svg {...common}><path d="M12 5v14M5 12h14"/></svg>;
    case 'info': return <svg {...common}><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>;
    case 'message': return <svg {...common}><path d="M4 5.5A1.5 1.5 0 015.5 4h13A1.5 1.5 0 0120 5.5v9a1.5 1.5 0 01-1.5 1.5H9l-5 4V5.5z"/></svg>;
    case 'search': return <svg {...common}><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>;
    case 'more': return <svg {...common}><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>;
    case 'chevron': return <svg {...common}><path d="M9 6l6 6-6 6"/></svg>;
    default: return null;
  }
}

/* ---- Notifications (données partagées entre sidebar et topbar) ---- */

interface NotifData {
  announcements: { id: string; message: string; type: string; created_at: string }[];
  feedbacks: { id: string; user_email: string; type: string; message: string; created_at: string }[];
  isDev: boolean;
  lastRead: string;
  unreadCount: number;
  markRead: () => void;
}

function useNotifications(userId: string | undefined, email: string | undefined): NotifData {
  const [announcements, setAnnouncements] = useState<NotifData['announcements']>([]);
  const [feedbacks, setFeedbacks] = useState<NotifData['feedbacks']>([]);
  const [lastRead, setLastRead] = useState<string>(() => localStorage.getItem('gc_notifications_last_read') || '');
  const isDev = email === DEV_EMAIL;

  useEffect(() => {
    if (!userId) return;

    supabase
      .from('announcements')
      .select('id, message, type, created_at')
      .eq('active', true)
      .order('created_at', { ascending: false })
      .limit(20)
      .then(({ data }) => { if (data) setAnnouncements(data); });

    if (email === DEV_EMAIL) {
      supabase
        .from('feedbacks')
        .select('id, user_email, type, message, created_at')
        .eq('archived', false)
        .order('created_at', { ascending: false })
        .limit(20)
        .then(({ data }) => { if (data) setFeedbacks(data); });
    }
  }, [userId, email]);

  const allNotifs = [
    ...announcements.map(a => a.created_at),
    ...(isDev ? feedbacks.map(f => f.created_at) : []),
  ];
  const unreadCount = lastRead ? allNotifs.filter(d => d > lastRead).length : allNotifs.length;

  const markRead = () => {
    const now = new Date().toISOString();
    setLastRead(now);
    localStorage.setItem('gc_notifications_last_read', now);
  };

  return { announcements, feedbacks, isDev, lastRead, unreadCount, markRead };
}

/* ---- Panneau de notifications (contenu du dropdown) ---- */

function NotifPanel({ data, placement }: { data: NotifData; placement: 'up' | 'down' }) {
  const { announcements, feedbacks, isDev, lastRead, unreadCount } = data;
  return (
    <div style={{
      position: 'absolute',
      ...(placement === 'up' ? { bottom: '100%', left: 0, marginBottom: 8 } : { top: '100%', right: 0, marginTop: 8 }),
      width: 340, maxHeight: 480, overflowY: 'auto',
      background: 'var(--surface)',
      border: '1px solid var(--border)', borderRadius: 10,
      padding: 0, boxShadow: 'var(--shadow-2)', zIndex: 90,
    }}>
      <div style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}>Notifications</span>
        {unreadCount > 0 && (
          <span style={{ fontSize: 11, color: 'var(--text-dim)' }}>{unreadCount} nouvelle{unreadCount > 1 ? 's' : ''}</span>
        )}
      </div>

      {announcements.length === 0 && feedbacks.length === 0 ? (
        <div style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--text-dim)', fontSize: 13 }}>
          Aucune notification
        </div>
      ) : (
        <div>
          {announcements.length > 0 && (
            <>
              <div style={{ padding: '8px 16px', fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--text-dim)' }}>
                Annonces
              </div>
              {announcements.map(a => {
                const isNew = !lastRead || a.created_at > lastRead;
                return (
                  <div
                    key={a.id}
                    style={{
                      padding: '10px 16px',
                      borderBottom: '1px solid var(--border)',
                      background: isNew ? 'var(--indigo-soft)' : 'transparent',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                      <span style={{ display: 'inline-flex', marginTop: 1, color: a.type === 'warning' ? 'var(--warn)' : a.type === 'success' ? 'var(--pos)' : 'var(--indigo-ink)' }}>
                        {a.type === 'info' ? <Info size={16} strokeWidth={1.75} /> : a.type === 'warning' ? <AlertTriangle size={16} strokeWidth={1.75} /> : <CheckCircle2 size={16} strokeWidth={1.75} />}
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13, color: 'var(--text)', lineHeight: 1.4 }}>{a.message}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 4 }}>
                          {new Date(a.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </div>
                      {isNew && (
                        <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--indigo)', flexShrink: 0, marginTop: 5 }} />
                      )}
                    </div>
                  </div>
                );
              })}
            </>
          )}

          {isDev && feedbacks.length > 0 && (
            <>
              <div style={{ padding: '8px 16px', fontSize: 11, fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: 'var(--text-dim)', borderTop: announcements.length > 0 ? '2px solid var(--border)' : 'none' }}>
                Retours utilisateurs
              </div>
              {feedbacks.map(f => {
                const isNew = !lastRead || f.created_at > lastRead;
                const typeIcon = f.type === 'bug' ? <Bug size={16} strokeWidth={1.75} /> : f.type === 'suggestion' ? <Lightbulb size={16} strokeWidth={1.75} /> : <MessageSquare size={16} strokeWidth={1.75} />;
                return (
                  <div
                    key={f.id}
                    style={{
                      padding: '10px 16px',
                      borderBottom: '1px solid var(--border)',
                      background: isNew ? 'var(--indigo-soft)' : 'transparent',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                      <span style={{ display: 'inline-flex', marginTop: 1, color: 'var(--text-muted)' }}>{typeIcon}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 2 }}>{f.user_email}</div>
                        <div style={{ fontSize: 13, color: 'var(--text)', lineHeight: 1.4, overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' } as any}>{f.message}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 4 }}>
                          {new Date(f.created_at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </div>
                      {isNew && (
                        <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--indigo)', flexShrink: 0, marginTop: 5 }} />
                      )}
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/* ---- Rangée de comptes : notifications, réglages, avatar ---- */

function AccountRow({
  notifs,
  email,
  onSignOut,
  onOpenSettings,
  onOpenFeedback,
  placement,
}: {
  notifs: NotifData;
  email: string | undefined;
  onSignOut: () => void;
  onOpenSettings: () => void;
  onOpenFeedback: () => void;
  placement: 'up' | 'down';
}) {
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(event.target as Node)) setIsNotifOpen(false);
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) setIsUserMenuOpen(false);
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleOpenNotif = () => {
    setIsNotifOpen(!isNotifOpen);
    if (!isNotifOpen) notifs.markRead();
  };

  const iconBtn: React.CSSProperties = {
    width: 32, height: 32, display: 'grid', placeItems: 'center',
    borderRadius: 8, color: 'var(--text-muted)', border: 'none', background: 'none',
    cursor: 'pointer', position: 'relative',
  };

  return (
    <div className="gc-account" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <div style={{ position: 'relative' }} ref={notifRef}>
        <button onClick={handleOpenNotif} style={iconBtn} title="Notifications">
          <NavIcon name="bell" size={16} />
          {notifs.unreadCount > 0 && (
            <span style={{
              position: 'absolute', top: 2, right: 2,
              width: 16, height: 16, borderRadius: '50%',
              background: 'var(--neg)', color: '#fff',
              fontSize: 11, fontWeight: 700,
              display: 'grid', placeItems: 'center', lineHeight: 1,
            }}>
              {notifs.unreadCount > 9 ? '9+' : notifs.unreadCount}
            </span>
          )}
        </button>
        {isNotifOpen && <NotifPanel data={notifs} placement={placement} />}
      </div>

      <button onClick={onOpenSettings} style={{ ...iconBtn, position: 'static' }} title="Réglages">
        <NavIcon name="settings" size={16} />
      </button>

      <div style={{ position: 'relative' }} ref={userMenuRef}>
        <button
          onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
          style={{
            width: 30, height: 30, borderRadius: '50%',
            background: 'var(--indigo-ink)',
            color: '#fff', display: 'grid', placeItems: 'center',
            fontWeight: 600, fontSize: 13, border: 'none', cursor: 'pointer',
          }}
          title={email}
        >
          {email?.charAt(0).toUpperCase()}
        </button>
        {isUserMenuOpen && (
          <div style={{
            position: 'absolute',
            ...(placement === 'up' ? { bottom: '100%', left: 0, marginBottom: 8 } : { top: '100%', right: 0, marginTop: 8 }),
            width: 240, background: 'var(--surface)',
            border: '1px solid var(--border)', borderRadius: 10,
            padding: 4, boxShadow: 'var(--shadow-2)', zIndex: 90,
          }}>
            <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)' }}>
              <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text)' }}>Connecté en tant que</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{email}</div>
            </div>
            <button className="menu-item" onClick={() => { setIsUserMenuOpen(false); onOpenFeedback(); }}>
              <NavIcon name="message" size={14} /> Envoyer un retour
            </button>
            <button className="menu-item menu-item--danger" onClick={() => { setIsUserMenuOpen(false); onSignOut(); }}>
              <LogOut size={16} strokeWidth={1.75} /> Déconnexion
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---- Barre latérale réduite aux icônes (« rail ») ---- */

type RailPref = 'auto' | 'on' | 'off';
const RAIL_KEY = 'gc-sidebar-rail';
/** En « auto », la barre se réduit aux icônes sous cette largeur (petits écrans d'ordinateur). */
const RAIL_AUTO_QUERY = '(max-width: 1439px)';

function useSidebarRail(): [boolean, () => void] {
  const [pref, setPref] = useState<RailPref>(() => {
    try { const v = localStorage.getItem(RAIL_KEY); return v === 'on' || v === 'off' ? v : 'auto'; } catch { return 'auto'; }
  });
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia(RAIL_AUTO_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(RAIL_AUTO_QUERY);
    const onChange = () => setNarrow(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  const rail = pref === 'on' || (pref === 'auto' && narrow);
  const toggle = () => {
    // Le choix explicite prime ensuite sur la largeur d'écran
    const next: RailPref = rail ? 'off' : 'on';
    setPref(next);
    try { localStorage.setItem(RAIL_KEY, next); } catch { /* stockage indisponible */ }
  };
  return [rail, toggle];
}

/* ---- Marque (logo + année scolaire) ---- */

function Brand({ trimestre, year }: { trimestre: number | string; year: string }) {
  return (
    <Link to="/" style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none' }}>
      <svg width="32" height="32" viewBox="0 0 32 32" style={{ flexShrink: 0 }}>
        <rect x="0" y="0" width="32" height="32" rx="9" fill="var(--indigo-ink)" />
        <text x="16" y="21" textAnchor="middle" fontFamily="var(--font-display)" fontSize="13" fontWeight="700" fill="#fff">GC</text>
      </svg>
      {/* Pas de ligne trimestre · année : l'année ne change pas en cours de route, le trimestre est dans Réglages */}
      <div className="gc-brand__text" style={{ display: 'flex', alignItems: 'center', lineHeight: 1.15, minWidth: 0 }} title={`T${trimestre} · ${year}`}>
        <span style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: 15.5, letterSpacing: '-0.01em', color: 'var(--text)' }}>
          Gestion Classe
        </span>
      </div>
    </Link>
  );
}

export function Layout({ children, fluid, fullBleed }: LayoutProps) {
  const { user, signOut } = useAuth();
  const { settings, isTabVisible } = useSettings();
  const location = useLocation();
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isFeedbackOpen, setIsFeedbackOpen] = useState(false);
  /** Recherche globale (Ctrl+K), et section des Réglages qu'elle demande d'ouvrir. */
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSectionKey | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
      // Éditeur de cours, tableau blanc ou présentation ouverts par-dessus la page : Ctrl+K est à eux
      if (document.querySelector('.ce-root, .wb') || document.body.classList.contains('ce-presenting')) return;
      e.preventDefault();
      setIsSearchOpen((open) => !open);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const notifs = useNotifications(user?.id, user?.email);
  const [rail, toggleRail] = useSidebarRail();
  const isDev = user?.email === DEV_EMAIL;

  // Menu regroupé (lib/appNav.ts) : cinq entrées, celle de la page affichée se déplie
  const groups = visibleGroups(isTabVisible, isDev);
  const currentGroup = activeGroup(groups, location.pathname);

  // État Pronote (encart bas de sidebar) — même clé que le Dashboard.
  // L'encart « non connecté » se ferme pour la session de navigation (audit V8).
  const pronoteConnected = typeof window !== 'undefined' && !!localStorage.getItem('pronote_session');
  const [pronoteHintHidden, setPronoteHintHidden] = useState(() => {
    try { return sessionStorage.getItem('gc_pronote_hint_hidden') === '1'; } catch { return false; }
  });
  const hidePronoteHint = () => {
    setPronoteHintHidden(true);
    try { sessionStorage.setItem('gc_pronote_hint_hidden', '1'); } catch { /* stockage indisponible */ }
  };

  const renderNavLink = (item: { path: string; label: string; icon: string }, isActive: boolean) => (
    <Link
      key={item.path}
      to={item.path}
      className={`gc-sidenav__item ${isActive ? 'gc-sidenav__item--active' : ''}`}
      title={rail ? item.label : undefined}
    >
      <NavIcon name={item.icon} size={16} />
      <span>{item.label}</span>
    </Link>
  );

  const renderNavGroup = (group: NavGroup) => {
    // Une seule page (Accueil, ou une entrée dont les autres pages sont masquées) : un lien simple
    if (group.pages.length === 1) {
      const page = group.pages[0];
      return renderNavLink({ path: page.path, label: singlePageLabel(group), icon: group.id === MORE_GROUP_ID ? page.icon : group.icon }, isPageActive(page, location.pathname));
    }
    const open = group.id === currentGroup?.id;
    return (
      <div key={group.id} className="gc-sidenav__group">
        <Link
          to={group.pages[0].path}
          className={`gc-sidenav__item gc-sidenav__head${open ? ' gc-sidenav__head--open' : ''}`}
          title={rail ? group.label : undefined}
          aria-expanded={open}
        >
          <NavIcon name={group.icon} size={16} />
          <span>{group.label}</span>
          <span className="gc-sidenav__chevron"><NavIcon name="chevron" size={13} /></span>
        </Link>
        {open && (
          <div className="gc-sidenav__sub">
            {group.pages.map((page) => renderNavLink(page, isPageActive(page, location.pathname)))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="gc-shell" style={{ background: fullBleed ? 'transparent' : 'var(--bg)' }}>
      {/* ---- Barre latérale (desktop) ---- */}
      <aside className={`gc-sidebar${rail ? ' gc-sidebar--rail' : ''}`}>
        <div className="gc-sidebar__brand">
          <Brand trimestre={settings.schoolYear.trimestre} year={settings.schoolYear.label} />
        </div>

        <div className="gc-sidebar__search">
          <button type="button" className="gc-search-button" onClick={() => setIsSearchOpen(true)} title="Rechercher (Ctrl+K)" aria-label="Rechercher dans l'application">
            <NavIcon name="search" size={15} />
            <span>Rechercher</span>
            <kbd>Ctrl K</kbd>
          </button>
        </div>

        <nav className="gc-sidenav">
          {groups.map(renderNavGroup)}
        </nav>

        <div className="gc-sidebar__foot">
          {!pronoteConnected && !pronoteHintHidden && (
            <div className="gc-pronote-card" title={rail ? 'Pronote non connecté — Connecter' : undefined}>
              <span style={{ flexShrink: 0, marginTop: 1 }}>
                <NavIcon name="info" size={14} />
              </span>
              <span className="gc-pronote-card__text" style={{ flex: 1, minWidth: 0 }}>Pronote non connecté</span>
              <Link to="/pronote" className="gc-pronote-card__cta">Connecter</Link>
              <button
                type="button"
                className="gc-pronote-card__close"
                onClick={hidePronoteHint}
                title="Masquer pour cette session"
                aria-label="Masquer le rappel Pronote"
              >
                ×
              </button>
            </div>
          )}

          {/* Guide animé de l'application (public/guide/, page statique publiée avec le site) */}
          <a
            className="gc-rail-toggle"
            href={`${import.meta.env.BASE_URL}guide/`}
            target="_blank"
            rel="noopener"
            title="Guide de l'application : chaque fonction expliquée pas à pas"
            style={{ textDecoration: 'none' }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5z" /><path d="M8 7h7M8 11h5" />
            </svg>
            <span>Guide</span>
          </a>

          <button
            type="button"
            className="gc-rail-toggle"
            onClick={toggleRail}
            title={rail ? 'Afficher les libellés du menu' : 'Réduire le menu aux icônes'}
            aria-label={rail ? 'Afficher les libellés du menu' : 'Réduire le menu aux icônes'}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              {rail ? <path d="M13 17l5-5-5-5M6 17l5-5-5-5" /> : <path d="M11 17l-5-5 5-5M18 17l-5-5 5-5" />}
            </svg>
            <span>Réduire le menu</span>
          </button>

          <div className="gc-sidebar__account">
            <AccountRow
              notifs={notifs}
              email={user?.email}
              onSignOut={signOut}
              onOpenSettings={() => setIsSettingsOpen(true)}
              onOpenFeedback={() => setIsFeedbackOpen(true)}
              placement="up"
            />
          </div>
        </div>
      </aside>

      {/* ---- Colonne de contenu ---- */}
      <div className="gc-shell__main">
        {/* Barre du haut — mobile / tablette uniquement */}
        <header className="gc-topbar">
          <Brand trimestre={settings.schoolYear.trimestre} year={settings.schoolYear.label} />
          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <button type="button" className="gc-topbar__search" onClick={() => setIsSearchOpen(true)} aria-label="Rechercher dans l'application">
              <NavIcon name="search" size={20} />
            </button>
            <AccountRow
              notifs={notifs}
              email={user?.email}
              onSignOut={signOut}
              onOpenSettings={() => setIsSettingsOpen(true)}
              onOpenFeedback={() => setIsFeedbackOpen(true)}
              placement="down"
            />
          </div>
        </header>

        {currentGroup && currentGroup.pages.length > 1 && (
          <nav className="gc-subnav" aria-label={currentGroup.label}>
            {currentGroup.pages.map((page) => (
              <Link
                key={page.path}
                to={page.path}
                className={`gc-subnav__item${isPageActive(page, location.pathname) ? ' gc-subnav__item--active' : ''}`}
              >
                {page.label}
              </Link>
            ))}
          </nav>
        )}

        <HeldWorksAlert />
        <AnnouncementBanner />

        {/* Largeur : --bleed (plein écran, sans marge) > --fluid (pages de travail) > défaut (lecture).
            Les plafonds et l'agrandissement grand écran sont dans index.css (section « Adaptatif »). */}
        <main
          className={`gc-main ${
            fullBleed ? 'gc-main--bleed' : `gc-main--padded ${fluid ? 'gc-main--fluid' : 'gc-main--reading'}`
          }`}
        >
          {children}
        </main>
      </div>

      {/* Tab bar mobile (reskin Direction B) — masquee sur desktop via .mobile-nav */}
      <MobileTabBar
        groups={groups}
        currentGroup={currentGroup}
        currentPath={location.pathname}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenFeedback={() => setIsFeedbackOpen(true)}
      />

      <FeedbackDialog open={isFeedbackOpen} onClose={() => setIsFeedbackOpen(false)} />
      {/* Une section demandée par la recherche remonte la fenêtre dessus ; fermée, elle repart des onglets */}
      <SettingsModal
        key={settingsSection ?? 'tabs'}
        open={isSettingsOpen}
        initialSection={settingsSection ?? undefined}
        onClose={() => { setIsSettingsOpen(false); setSettingsSection(null); }}
      />
      {isSearchOpen && (
        <GlobalSearch
          userId={user?.id ?? null}
          groups={groups}
          onOpenSettings={(section) => { setSettingsSection(section); setIsSettingsOpen(true); }}
          onClose={() => setIsSearchOpen(false)}
        />
      )}
    </div>
  );
}

/* ============================================================
   Tab bar mobile — une case par entrée du menu + "Plus" (reskin Direction B)
   ============================================================ */

function MobileTabBar({
  groups,
  currentGroup,
  currentPath,
  onOpenSettings,
  onOpenFeedback,
}: {
  groups: NavGroup[];
  currentGroup: NavGroup | null;
  currentPath: string;
  onOpenSettings: () => void;
  onOpenFeedback: () => void;
}) {
  const [showMore, setShowMore] = useState(false);
  const tabs = groups.filter((g) => g.id !== MORE_GROUP_ID);
  const moreItems = groups.find((g) => g.id === MORE_GROUP_ID)?.pages ?? [];
  const isMoreActive = currentGroup?.id === MORE_GROUP_ID;

  return (
    <>
      <nav
        className="mobile-nav"
        style={{
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 60,
          background: 'var(--surface)',
          borderTop: '1px solid var(--border)',
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}
      >
        {tabs.map(group => {
          const isActive = group.id === currentGroup?.id;
          return (
            <Link
              key={group.id}
              to={group.pages[0].path}
              style={{
                flex: 1,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 3,
                padding: '8px 2px 7px',
                textDecoration: 'none',
                color: isActive ? 'var(--indigo-ink)' : 'var(--text-muted)',
              }}
            >
              <NavIcon name={group.icon} size={22} />
              <span style={{ fontSize: 11, fontWeight: isActive ? 600 : 500 }}>
                {group.short}
              </span>
            </Link>
          );
        })}
        <button
          onClick={() => setShowMore(true)}
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 3,
            padding: '8px 2px 7px',
            background: 'none',
            border: 'none',
            color: isMoreActive ? 'var(--indigo-ink)' : 'var(--text-muted)',
          }}
        >
          <svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round">
            <circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" />
          </svg>
          <span style={{ fontSize: 11, fontWeight: isMoreActive ? 600 : 500 }}>Plus</span>
        </button>
      </nav>

      {/* Sheet "Plus" : les autres pages + reglages */}
      {showMore && (
        <div
          className="mobile-nav-sheet"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 90,
            background: 'rgba(15,23,42,0.35)',
            display: 'flex',
            alignItems: 'flex-end',
          }}
          onClick={() => setShowMore(false)}
        >
          <div
            style={{
              width: '100%',
              background: 'var(--surface)',
              borderRadius: '20px 20px 0 0',
              padding: '10px 20px 20px',
              paddingBottom: 'calc(20px + env(safe-area-inset-bottom))',
              maxHeight: '80vh',
              overflowY: 'auto',
            }}
            onClick={e => e.stopPropagation()}
          >
            <div style={{ width: 38, height: 4, borderRadius: 2, background: 'var(--border)', margin: '0 auto 16px' }} />
            {moreItems.map(item => {
              const isActive = isPageActive(item, currentPath);
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={() => setShowMore(false)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    padding: '13px 12px',
                    borderRadius: 10,
                    textDecoration: 'none',
                    color: isActive ? 'var(--indigo-ink)' : 'var(--text)',
                    background: isActive ? 'var(--indigo-soft)' : 'transparent',
                    fontSize: 15,
                    fontWeight: 500,
                  }}
                >
                  <span style={{ width: 24, display: 'grid', placeItems: 'center' }}>
                    <NavIcon name={item.icon} size={18} />
                  </span>
                  {item.label}
                </Link>
              );
            })}
            <button
              onClick={() => { setShowMore(false); onOpenSettings(); }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                width: '100%',
                padding: '13px 12px',
                marginTop: 4,
                borderRadius: 10,
                border: 'none',
                background: 'transparent',
                color: 'var(--text)',
                fontSize: 15,
                fontWeight: 500,
                textAlign: 'left',
              }}
            >
              <span style={{ width: 24, display: 'grid', placeItems: 'center' }}>
                <NavIcon name="settings" size={18} />
              </span>
              Réglages
            </button>
            <button
              onClick={() => { setShowMore(false); onOpenFeedback(); }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                width: '100%',
                padding: '13px 12px',
                borderRadius: 10,
                border: 'none',
                background: 'transparent',
                color: 'var(--text)',
                fontSize: 15,
                fontWeight: 500,
                textAlign: 'left',
              }}
            >
              <span style={{ width: 24, display: 'grid', placeItems: 'center' }}>
                <NavIcon name="message" size={18} />
              </span>
              Envoyer un retour
            </button>
          </div>
        </div>
      )}
    </>
  );
}
