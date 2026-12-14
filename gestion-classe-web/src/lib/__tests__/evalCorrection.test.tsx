import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// « Ma correction » sur la page du QR (lot 5) : lue par la fonction serveur eval-eleve seulement.
const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../supabase', () => {
  const forbidden = () => { throw new Error('la page du QR ne doit pas toucher la base'); };
  return { supabase: { functions: { invoke: (...args: unknown[]) => invoke(...args) }, from: forbidden, rpc: forbidden, storage: { from: forbidden } } };
});

import { EvalPageError, fetchEvalCorrection, parseEvalCorrection } from '../evalPage';
import { evalView } from '../../../../supabase/functions/eval-eleve/logic';
import { mobileDoc } from '../../../../supabase/functions/version-mobile/rules';
import { OpenPage } from '../../pages/EvalStudent';

const TOKEN = 'Ab3_-Ab3_-Ab3_-Ab3_-';
const DOC = { version: 1, content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Q1. Faux : le froid arrête la multiplication.' }] }] } };

beforeEach(() => invoke.mockReset());

describe('lecture de la correction', () => {
  it('envoie le jeton dans le corps d’un appel « correction » à eval-eleve', async () => {
    invoke.mockResolvedValue({ data: { state: 'open', correction: { title: 'Corrigé', doc: DOC, images: {} } }, error: null });
    const result = await fetchEvalCorrection(TOKEN);
    expect(invoke).toHaveBeenCalledWith('eval-eleve', { body: { action: 'correction', token: TOKEN } });
    expect(result).toEqual({ state: 'open', correction: { title: 'Corrigé', doc: DOC, images: {} } });
  });

  it('suit les verrous rendus par le serveur', () => {
    expect(parseEvalCorrection({ state: 'pending' })).toEqual({ state: 'pending' });
    expect(parseEvalCorrection({ state: 'expired' })).toEqual({ state: 'expired' });
    expect(parseEvalCorrection(null)).toEqual({ state: 'expired' });
    expect(parseEvalCorrection({ state: 'open', correction: null })).toEqual({ state: 'open', correction: null });
    expect(parseEvalCorrection({ state: 'open', correction: { doc: { content: {} } } })).toEqual({ state: 'open', correction: null });
  });

  it('ne garde que le document et des adresses d’images en https', () => {
    const result = parseEvalCorrection({
      state: 'open', grade: 13.5,
      correction: { title: 'Corrigé', doc: { ...DOC, layer: { notes: 'du professeur' } }, images: { 'a/b.png': 'https://x/y', 'c.png': 'javascript:alert(1)', 'd.png': 3 } },
    });
    expect(result).toEqual({ state: 'open', correction: { title: 'Corrigé', doc: DOC, images: { 'a/b.png': 'https://x/y' } } });
  });

  it('distingue « pas de connexion » d’une panne du serveur', async () => {
    invoke.mockResolvedValue({ data: null, error: { context: {} } });
    await expect(fetchEvalCorrection(TOKEN)).rejects.toMatchObject({ kind: 'network' });
    invoke.mockResolvedValue({ data: null, error: { context: { status: 500 } } });
    await expect(fetchEvalCorrection(TOKEN)).rejects.toBeInstanceOf(EvalPageError);
  });
});

describe('ce que le serveur laisse sortir du cours de correction', () => {
  it('ni écran du tableau, ni zone d’écriture, ni note du professeur', () => {
    const doc = {
      version: 1,
      content: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Q1. Faux : le froid arrête la multiplication.' }] },
          { type: 'encart', attrs: { board: 'x' } },
          { type: 'writingZone' },
          { type: 'callout', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Note professeur : accepter « ralentit ».' }] }] },
        ],
      },
    };
    const out = JSON.stringify(mobileDoc(doc, 'qr'));
    expect(out).toContain('le froid arrête');
    expect(out).not.toMatch(/encart|writingZone|Note professeur/);
  });
});

describe('la rubrique « Ma correction »', () => {
  const raw = (hasCorrection: boolean) => ({
    state: 'open', prenom: 'Lina', assessment: { name: 'Devoir', date: '2026-12-02' }, has_correction: hasCorrection, remediation: null,
  });
  const load = () => Promise.resolve({ state: 'open' as const, correction: null });

  it('apparaît quand l’éval a un cours de correction', () => {
    const view = evalView(raw(true));
    if (view.state !== 'open') throw new Error('page fermée');
    expect(renderToStaticMarkup(<OpenPage view={view} progress={{}} onDone={() => {}} loadCorrection={load} />)).toContain('Ma correction');
  });

  it('n’apparaît pas sans cours de correction', () => {
    const view = evalView(raw(false));
    if (view.state !== 'open') throw new Error('page fermée');
    expect(renderToStaticMarkup(<OpenPage view={view} progress={{}} onDone={() => {}} loadCorrection={load} />)).not.toContain('Ma correction');
  });
});
