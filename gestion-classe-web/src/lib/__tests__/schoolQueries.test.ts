import { describe, expect, it } from 'vitest';
import {
  parseMySchool, pendingRequests, sharedWithLabel, schoolErrorCode, schoolErrorMessage,
  sanitizeSchoolPrompt, shouldAskSchool, snoozeSchoolPrompt,
} from '../schoolQueries';

const raw = {
  id: 's1', name: 'Collège Essai', city: 'Ville', uai: null, verified: false,
  my_role: 'admin', my_status: 'active', my_display_name: 'Prof A', my_subject: 'SVT',
  my_promoted_at: null, school_year: '2026-2027', school_years: ['2026-2027'],
  members: [
    { user_id: 'a', display_name: 'Prof A', subject: 'SVT', role: 'admin', status: 'active', is_me: true },
    { user_id: 'b', display_name: 'Prof B', subject: null, role: 'member', status: 'pending', is_me: false },
  ],
};

describe('parseMySchool', () => {
  it('rend null sans collège', () => {
    expect(parseMySchool(null)).toBeNull();
    expect(parseMySchool({})).toBeNull();
  });

  it('met en forme la réponse de get_my_school', () => {
    const s = parseMySchool(raw)!;
    expect(s.name).toBe('Collège Essai');
    expect(s.uai).toBeNull();
    expect(s.myRole).toBe('admin');
    expect(s.members).toHaveLength(2);
    expect(s.members[1]).toMatchObject({ userId: 'b', status: 'pending', subject: null, isMe: false });
  });

  it('retombe sur l’année courante si la liste des années manque', () => {
    expect(parseMySchool({ ...raw, school_years: null })!.schoolYears).toEqual(['2026-2027']);
  });

  it('une demande en attente ne voit pas de membres', () => {
    const s = parseMySchool({ ...raw, my_role: 'member', my_status: 'pending', members: [] })!;
    expect(s.myStatus).toBe('pending');
    expect(s.members).toEqual([]);
  });
});

describe('pendingRequests', () => {
  it('seulement pour l’administrateur actif', () => {
    expect(pendingRequests(parseMySchool(raw)).map(m => m.userId)).toEqual(['b']);
    expect(pendingRequests(parseMySchool({ ...raw, my_role: 'member' }))).toEqual([]);
    expect(pendingRequests(null)).toEqual([]);
  });
});

describe('sharedWithLabel', () => {
  it('matière, à défaut le nom, sans doublon', () => {
    expect(sharedWithLabel([
      { displayName: 'Prof B', subject: 'Français' },
      { displayName: 'Prof C', subject: null },
      { displayName: 'Prof D', subject: 'français' },
    ])).toBe('Français, Prof C');
    expect(sharedWithLabel([])).toBe('');
  });
});

describe('erreurs', () => {
  it('reconnaît le code dans le message de la base', () => {
    expect(schoolErrorCode({ message: 'pending_requests' })).toBe('pending_requests');
    expect(schoolErrorMessage(new Error('uai_taken'))).toMatch(/UAI/);
    expect(schoolErrorMessage('autre chose')).toMatch(/inattendue/);
  });
});

describe('questionnaire', () => {
  const now = new Date('2026-12-15T10:00:00Z');

  it('demande à qui n’a ni collège ni réponse', () => {
    expect(shouldAskSchool({}, false, now)).toBe(true);
    expect(shouldAskSchool({}, true, now)).toBe(false);
  });

  it('« Plus tard » tient 30 jours', () => {
    const snoozed = snoozeSchoolPrompt(now);
    expect(shouldAskSchool(snoozed, false, new Date('2027-01-13T10:00:00Z'))).toBe(false);
    expect(shouldAskSchool(snoozed, false, new Date('2027-01-15T10:00:00Z'))).toBe(true);
  });

  it('« Je travaille seul » tient pour toujours', () => {
    expect(shouldAskSchool({ solo: true }, false, new Date('2030-01-01'))).toBe(false);
  });

  it('écarte une préférence abîmée', () => {
    expect(sanitizeSchoolPrompt('x')).toEqual({});
    expect(sanitizeSchoolPrompt({ solo: 'oui', snoozedUntil: 3 })).toEqual({});
    expect(sanitizeSchoolPrompt({ solo: true })).toEqual({ solo: true });
  });
});
