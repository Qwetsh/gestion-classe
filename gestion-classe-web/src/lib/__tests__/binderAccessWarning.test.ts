import { describe, expect, it } from 'vitest';
import { openedButUnreachable } from '../binderRelease';

const open = { visible: true };
const closed = { visible: false };
const access = (tab: boolean, link: boolean, token: string | null = 'jeton') => ({ tab_enabled: tab, link_enabled: link, link_token: token });

describe('openedButUnreachable', () => {
  it('ne prévient pas quand rien n’est ouvert', () => {
    expect(openedButUnreachable([], null)).toBe(false);
    expect(openedButUnreachable([closed, closed], null)).toBe(false);
  });

  it('prévient quand des pages sont ouvertes sans aucun accès réglé', () => {
    expect(openedButUnreachable([closed, open], null)).toBe(true);
    expect(openedButUnreachable([open], access(false, false))).toBe(true);
  });

  it('se tait dès que l’espace élève ou le lien est ouvert', () => {
    expect(openedButUnreachable([open], access(true, false))).toBe(false);
    expect(openedButUnreachable([open], access(false, true))).toBe(false);
  });

  it('un lien actif sans jeton ne compte pas comme un accès', () => {
    expect(openedButUnreachable([open], access(false, true, null))).toBe(true);
  });
});
