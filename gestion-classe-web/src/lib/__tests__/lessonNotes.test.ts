import { describe, expect, it, vi } from 'vitest';

vi.mock('../supabase', () => ({ supabase: {} }));

import { nextNoteRow, pickPreviousLesson } from '../timetable/lessonNotesQueries';

describe('nextNoteRow', () => {
  it('titre et note vides : la ligne est supprimée', () => {
    expect(nextNoteRow(null, { title: '  ', content: '' })).toBeNull();
    expect(nextNoteRow({ content: 'Rendre les copies', done: false }, { title: '', content: ' ' })).toBeNull();
  });

  it('un titre sans note est écrit « vu » : le téléphone n’affiche pas de bandeau vide', () => {
    expect(nextNoteRow(null, { title: ' Activité 2 ', content: '' })).toEqual({ title: 'Activité 2', content: '', done: true });
  });

  it('une note nouvelle ou changée est à voir', () => {
    expect(nextNoteRow(null, { title: '', content: 'Interro' })).toEqual({ title: null, content: 'Interro', done: false });
    expect(nextNoteRow({ content: 'Interro', done: true }, { title: '', content: 'Interro 10 min' })?.done).toBe(false);
  });

  it('changer seulement le titre garde l’état « vu » de la note', () => {
    expect(nextNoteRow({ content: 'Interro', done: true }, { title: 'Activité 3', content: 'Interro' })?.done).toBe(true);
    expect(nextNoteRow({ content: 'Interro', done: false }, { title: 'Activité 3', content: 'Interro' })?.done).toBe(false);
  });
});

describe('pickPreviousLesson', () => {
  const d = (day: number, h = 10) => new Date(2026, 10, day, h, 0);
  const lesson = { start: d(30), label: '4D', classId: 'c4d', groupId: null };
  const note = (day: number, title: string | null, extra: Partial<{ classId: string; groupId: string | null; label: string }> = {}) => ({
    startsAt: d(day), label: extra.label ?? '4D', classId: extra.classId ?? 'c4d', groupId: extra.groupId ?? null, title,
  });
  const board = (day: number, title: string, extra: Partial<{ classId: string; groupId: string | null }> = {}) => ({
    startsAt: d(day), label: '4D', classId: extra.classId ?? 'c4d', groupId: extra.groupId ?? null, title,
  });

  it('prend le cours titré le plus récent avant celui-ci', () => {
    const p = pickPreviousLesson(lesson, [note(19, 'Activité 1'), note(26, 'Activité 2')], []);
    expect(p).toMatchObject({ title: 'Activité 2', source: 'title' });
    expect(p?.startsAt).toEqual(d(26));
  });

  it('ignore le cours lui-même, les cours suivants et les autres classes', () => {
    const p = pickPreviousLesson(lesson, [note(30, 'Lui-même'), note(31, 'Plus tard'), note(27, 'Autre classe', { classId: 'c4b' })], []);
    expect(p).toBeNull();
  });

  it('à défaut de titre, reprend le nom du tableau posé sur le cours', () => {
    expect(pickPreviousLesson(lesson, [], [board(26, 'Activité 2 — La digestion')]))
      .toMatchObject({ title: 'Activité 2 — La digestion', source: 'board' });
  });

  it('le titre écrit l’emporte sur le tableau du même cours, et le plus récent l’emporte', () => {
    expect(pickPreviousLesson(lesson, [note(26, 'Titre écrit')], [board(26, 'Nom du tableau')])?.title).toBe('Titre écrit');
    expect(pickPreviousLesson(lesson, [note(19, 'Ancien titre')], [board(26, 'Tableau récent')])?.title).toBe('Tableau récent');
  });

  it('un demi-groupe ne voit que son groupe et la classe entière', () => {
    const g1 = { ...lesson, groupId: 'g1' };
    expect(pickPreviousLesson(g1, [note(27, 'Groupe 2', { groupId: 'g2' }), note(24, 'Classe entière')], [])?.title).toBe('Classe entière');
    expect(pickPreviousLesson(g1, [note(27, 'Groupe 1', { groupId: 'g1' })], [])?.title).toBe('Groupe 1');
  });

  it('un cours sans classe reliée n’a pas de cours précédent', () => {
    expect(pickPreviousLesson({ ...lesson, classId: null }, [note(26, 'Activité 2')], [])).toBeNull();
  });
});
