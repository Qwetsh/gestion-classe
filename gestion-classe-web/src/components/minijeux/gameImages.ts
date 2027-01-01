import quatreFragments from '../../assets/minijeux/quatre-fragments.webp';

/** Image d'un jeu : celle de sa fiche en base, sinon celle rangée dans l'application. */
const IMAGES: Record<string, string> = { 'quatre-fragments': quatreFragments };

export const gameImage = (game: { id: string; image_url: string | null }): string | null => game.image_url ?? IMAGES[game.id] ?? null;
