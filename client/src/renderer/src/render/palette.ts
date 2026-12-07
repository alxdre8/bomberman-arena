import type { PowerUpKind } from '../protocol/types';

/** Couleur de chaque joueur, selon son ordre d'arrivée dans la partie. */
export const PLAYER_COLORS = [0x4fc3f7, 0xff6b6b, 0x8ee05a, 0xffd23f] as const;

function wrap(index: number): number {
  const n = PLAYER_COLORS.length;
  return ((index % n) + n) % n;
}

/** Couleur d'un joueur au format PixiJS. */
export function playerColor(index: number): number {
  return PLAYER_COLORS[wrap(index)];
}

/** Couleur d'un joueur au format CSS (pour le HUD en HTML). */
export function playerColorCss(index: number): string {
  return `#${playerColor(index).toString(16).padStart(6, '0')}`;
}

/** Couleur de fond et libellé de chaque bonus. */
export const POWER_UP_STYLES: Readonly<Record<PowerUpKind, { color: number; label: string }>> = {
  extra_bomb: { color: 0x7e57c2, label: 'Bombe supplémentaire' },
  increase_range: { color: 0xe2553a, label: 'Portée augmentée' },
  increase_speed: { color: 0x2f7bff, label: 'Vitesse augmentée' },
};

/** Couleurs du plateau (même charte que styles.css). */
export const BOARD = {
  background: 0x17123d,
  ink: 0x140f2b,
  grassA: 0x5fca52,
  grassB: 0x55bd49,
  grassTuft: 0x3f9e38,
  shadow: 0x0f3b18,
  stoneTop: 0xb4bbcc,
  stoneFront: 0x6c7288,
  stoneLight: 0xdde1ea,
  rampartTop: 0x8f97ab,
  rampartFront: 0x545a6e,
  brickTop: 0xe2553a,
  brickFront: 0xa8331f,
  mortar: 0xf6c9a6,
  bomb: 0x26232f,
  bombCap: 0x9aa0b4,
  fuse: 0xc8a165,
  spark: 0xffd23f,
  sparkHot: 0xff8c1a,
  flameOuter: 0xff6a00,
  flameMid: 0xffd23f,
  flameCore: 0xfff7e3,
} as const;
