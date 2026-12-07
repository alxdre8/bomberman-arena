/**
 * Navigation entre les écrans (menu, salle d'attente, jeu).
 *
 * Un seul écran est visible à la fois ; `currentPage()` permet au reste de
 * l'interface (raccourcis, menu ECHAP) de savoir où se trouve le joueur.
 */
export type Page = 'menu' | 'waiting' | 'game';

let current: Page = 'menu';

/** Écran actuellement affiché. */
export function currentPage(): Page {
  return current;
}

function toggle(selector: string, visible: boolean): void {
  document.querySelector<HTMLElement>(selector)?.classList.toggle('hidden', !visible);
}

/** Affiche un écran et masque les autres. */
export function showPage(page: Page): void {
  current = page;
  toggle('.menu-stage', page === 'menu');
  toggle('#itchio-link', page === 'menu');
  toggle('.arena-bg', page !== 'game');
  toggle('#waiting-room', page === 'waiting');
  document.getElementById('app')?.classList.toggle('block', page === 'game');
}

export const showMenu = (): void => showPage('menu');
export const showWaitingRoom = (): void => showPage('waiting');
export const showGame = (): void => showPage('game');
