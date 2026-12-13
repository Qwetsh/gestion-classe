import { beforeEach, describe, expect, it, vi } from 'vitest';
import { studentArgs, studentBody } from '../studentKey';

const rpc = vi.fn();
vi.mock('../supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }));

const {
  fetchStudentDashboard, forgetSpace, parseStudentSpaces, rememberSpace, rememberedSpace, spaceTitle,
} = await import('../studentDashboard');

/** Stockage en mémoire, à la place de celui du navigateur. */
function memoryStore() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    raw: map,
  };
}

const A = { student_id: 'fiche-a', teacher: 'M. Durand', subject: 'SVT', class_name: '4C' };
const B = { student_id: 'fiche-b', teacher: 'Professeur', subject: null, class_name: '4C' };

describe('studentArgs / studentBody', () => {
  it('ne transmet l’élève choisi que s’il y en a un', () => {
    expect(studentArgs({ code: '123456' })).toEqual({ p_code: '123456' });
    expect(studentArgs({ code: '123456', studentId: 'x' })).toEqual({ p_code: '123456', p_student_id: 'x' });
    expect(studentBody({ code: '123456' })).toEqual({ code: '123456' });
    expect(studentBody({ code: '123456', studentId: 'x' })).toEqual({ code: '123456', studentId: 'x' });
  });
});

describe('parseStudentSpaces', () => {
  it('garde les entrées complètes et complète ce qui manque', () => {
    expect(parseStudentSpaces([
      A,
      { student_id: 'fiche-b', teacher: '  ', subject: '', class_name: '4C' },
      { teacher: 'sans fiche' },
      null,
      'texte',
    ])).toEqual([A, B]);
  });

  it('rend une liste vide pour une réponse inattendue', () => {
    expect(parseStudentSpaces(null)).toEqual([]);
    expect(parseStudentSpaces({ student_id: 'x' })).toEqual([]);
  });

  it('écrit la matière devant le nom quand elle est connue', () => {
    expect(spaceTitle(A)).toBe('SVT · M. Durand');
    expect(spaceTitle(B)).toBe('Professeur');
  });
});

describe('fetchStudentDashboard', () => {
  beforeEach(() => { rpc.mockReset(); });

  it('passe l’élève choisi à la base', async () => {
    rpc.mockResolvedValue({ data: { pseudo: 'Léa M.', malus: 2 }, error: null });
    const answer = await fetchStudentDashboard({ code: '123456', studentId: 'fiche-a' });
    expect(rpc).toHaveBeenCalledWith('get_student_dashboard', { p_code: '123456', p_student_id: 'fiche-a' });
    expect(answer.kind).toBe('ok');
  });

  it('propose la liste quand le code mène à plusieurs professeurs', async () => {
    rpc.mockResolvedValue({ data: { error: 'choose_space', spaces: [A, B] }, error: null });
    expect(await fetchStudentDashboard({ code: '123456' })).toEqual({ kind: 'choose', spaces: [A, B] });
  });

  it('traite une liste vide comme un code incorrect', async () => {
    rpc.mockResolvedValue({ data: { error: 'choose_space', spaces: [] }, error: null });
    expect(await fetchStudentDashboard({ code: '123456' })).toEqual({ kind: 'invalid' });
  });

  it('rend « malus » depuis l’ancien nom « bavardages »', async () => {
    rpc.mockResolvedValue({ data: { pseudo: 'Léa M.', bavardages: 3 }, error: null });
    const answer = await fetchStudentDashboard({ code: '123456' });
    expect(answer.kind === 'ok' && answer.data.malus).toBe(3);
  });

  it('signale un code refusé', async () => {
    rpc.mockResolvedValue({ data: { error: 'invalid_code' }, error: null });
    expect(await fetchStudentDashboard({ code: '000000' })).toEqual({ kind: 'invalid' });
  });

  it('lève une erreur si la base ne répond pas', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'réseau' } });
    await expect(fetchStudentDashboard({ code: '123456' })).rejects.toBeTruthy();
  });
});

describe('professeur gardé sur l’appareil', () => {
  it('retrouve le choix fait pour ce code, et seulement lui', () => {
    const store = memoryStore();
    expect(rememberedSpace([A, B], store)).toBeNull();
    rememberSpace('fiche-b', [A, B], store);
    expect(rememberedSpace([A, B], store)).toBe('fiche-b');
    expect(rememberedSpace([{ ...A, student_id: 'autre' }], store)).toBeNull();
  });

  it('un nouveau choix remplace l’ancien pour le même code', () => {
    const store = memoryStore();
    rememberSpace('fiche-a', [A, B], store);
    rememberSpace('fiche-b', [A, B], store);
    expect(JSON.parse(store.raw.get('gc-eleve-professeur') ?? '[]')).toEqual(['fiche-b']);
  });

  it('ne garde jamais le code lui-même', () => {
    const store = memoryStore();
    rememberSpace('fiche-a', [A, B], store);
    expect([...store.raw.values()].join(' ')).not.toMatch(/\d{6}/);
  });

  it('« Changer de professeur » oublie le choix', () => {
    const store = memoryStore();
    rememberSpace('fiche-a', [A, B], store);
    forgetSpace([A, B], store);
    expect(rememberedSpace([A, B], store)).toBeNull();
  });

  it('supporte un stockage abîmé ou absent', () => {
    const store = memoryStore();
    store.setItem('gc-eleve-professeur', '{pas du json');
    expect(rememberedSpace([A, B], store)).toBeNull();
    expect(rememberedSpace([A, B], null)).toBeNull();
    expect(() => rememberSpace('fiche-a', [A, B], null)).not.toThrow();
  });
});
