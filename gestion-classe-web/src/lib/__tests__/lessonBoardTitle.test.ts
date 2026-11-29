import { describe, expect, it, vi } from 'vitest';

vi.mock('../supabase', () => ({ supabase: {} }));

import { copiedBoardTitle, isDefaultLessonTitle, lessonBoardTitle, type LessonRef } from '../timetable/lessonBoardsQueries';

const lesson: LessonRef = {
  start: new Date('2026-12-01T14:40:00'),
  end: new Date('2026-12-01T15:40:00'),
  label: '3°AP1',
  classId: 'c3a',
  className: '3A',
  groupId: 'g1',
  groupName: 'Groupe 1',
};

describe('isDefaultLessonTitle', () => {
  it('reconnaît les titres par défaut, avec ou sans groupe', () => {
    expect(isDefaultLessonTitle('5D · lun. 30 nov.')).toBe(true);
    expect(isDefaultLessonTitle('3A · Groupe 1 · mar. 1 déc.')).toBe(true);
    expect(isDefaultLessonTitle(lessonBoardTitle(lesson))).toBe(true);
  });

  it('laisse passer un vrai nom d’activité', () => {
    expect(isDefaultLessonTitle('Activité 3 — L\'antibiogramme : choisir le bon antibiotique')).toBe(false);
    expect(isDefaultLessonTitle('Activité 1 — Des chenilles en Lorraine (correction)')).toBe(false);
  });
});

describe('copiedBoardTitle', () => {
  it('prend le nom de l’activité d’origine', () => {
    expect(copiedBoardTitle(lesson, 'Activité 3 — L\'antibiogramme', '3A · Groupe 2 · mar. 1 déc.')).toBe('Activité 3 — L\'antibiogramme');
  });

  it('prend le nom du tableau copié quand l’origine est inconnue', () => {
    expect(copiedBoardTitle(lesson, null, 'Activité 3 — L\'antibiogramme')).toBe('Activité 3 — L\'antibiogramme');
  });

  it('ne recopie jamais le titre daté du cours de départ', () => {
    expect(copiedBoardTitle(lesson, undefined, '3A · Groupe 2 · mar. 1 déc.')).toBe(lessonBoardTitle(lesson));
    expect(copiedBoardTitle(lesson, '  ', null)).toBe(lessonBoardTitle(lesson));
  });
});
