import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('../supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }));

const { fetchAccountLevel, parseAccountLevel } = await import('../accountLevel');

describe('parseAccountLevel', () => {
  it('ne reconnaît que « complet »', () => {
    expect(parseAccountLevel('complet')).toBe('complet');
    expect(parseAccountLevel('standard')).toBe('standard');
    expect(parseAccountLevel('Complet')).toBe('standard');
    expect(parseAccountLevel(true)).toBe('standard');
    expect(parseAccountLevel(null)).toBe('standard');
    expect(parseAccountLevel(undefined)).toBe('standard');
  });
});

describe('fetchAccountLevel', () => {
  beforeEach(() => { rpc.mockReset(); });

  it('demande my_account_level et rend la réponse', async () => {
    rpc.mockResolvedValue({ data: 'complet', error: null });
    expect(await fetchAccountLevel('compte-a')).toBe('complet');
    expect(rpc).toHaveBeenCalledWith('my_account_level');
  });

  it('ne redemande pas pour le même compte', async () => {
    rpc.mockResolvedValue({ data: 'standard', error: null });
    await fetchAccountLevel('compte-b');
    await fetchAccountLevel('compte-b');
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('redemande quand le compte change (déconnexion puis autre compte dans la même page)', async () => {
    rpc.mockResolvedValueOnce({ data: 'complet', error: null }).mockResolvedValueOnce({ data: 'standard', error: null });
    expect(await fetchAccountLevel('compte-c')).toBe('complet');
    expect(await fetchAccountLevel('compte-d')).toBe('standard');
  });

  it('une erreur de la base vaut « standard »', async () => {
    rpc.mockResolvedValue({ data: 'complet', error: { message: 'boom' } });
    expect(await fetchAccountLevel('compte-e')).toBe('standard');
  });

  it('une panne réseau vaut « standard »', async () => {
    rpc.mockRejectedValue(new Error('réseau'));
    expect(await fetchAccountLevel('compte-f')).toBe('standard');
  });
});
