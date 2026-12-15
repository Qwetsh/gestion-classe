import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('../supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }));

const { confirmPseudoChange, fetchSharedWith } = await import('../schoolQueries');

describe('confirmPseudoChange', () => {
  beforeEach(() => rpc.mockReset());

  it('ne demande rien pour un élève qui n’est pas partagé', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    const ask = vi.fn();
    expect(await confirmPseudoChange('s1', ask)).toBe(true);
    expect(ask).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith('student_shared_with', { p_student_ids: ['s1'] });
  });

  it('prévient en nommant les matières, et suit la réponse', async () => {
    rpc.mockResolvedValue({ data: [{ student_id: 's1', display_name: 'Prof B', subject: 'Français' }], error: null });
    const ask = vi.fn().mockResolvedValue(false);
    expect(await confirmPseudoChange('s1', ask)).toBe(false);
    expect(ask.mock.calls[0][0].message).toContain('Français');
  });

  it('demande quand même si la vérification échoue', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'réseau' } });
    const ask = vi.fn().mockResolvedValue(true);
    expect(await confirmPseudoChange('s1', ask)).toBe(true);
    expect(ask).toHaveBeenCalledOnce();
  });
});

describe('fetchSharedWith', () => {
  beforeEach(() => rpc.mockReset());

  it('regroupe les collègues par élève, sans appel pour une liste vide', async () => {
    expect((await fetchSharedWith([])).size).toBe(0);
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValue({ data: [
      { student_id: 'a', display_name: 'Prof B', subject: 'Français' },
      { student_id: 'a', display_name: 'Prof C', subject: '' },
      { student_id: 'b', display_name: 'Prof B', subject: 'Français' },
    ], error: null });
    const m = await fetchSharedWith(['a', 'b']);
    expect(m.get('a')).toEqual([{ displayName: 'Prof B', subject: 'Français' }, { displayName: 'Prof C', subject: null }]);
    expect(m.get('b')).toHaveLength(1);
  });
});
