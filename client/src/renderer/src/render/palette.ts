import type { PowerUpKind } from '../protocol/types';

/** Couleur de chaque joueur, selon son ordre d'arrivée dans la partie. */
export const PLAYER_COLORS = [0x4fc3f7, 0xff6b6b, 0x9ccc65, 0xffca28] as const;

/** Couleur d'un joueur au format CSS (pour le HUD en HTML). */
export function playerColorCss(index: number): string {
  const color = PLAYER_COLORS[((index % PLAYER_COLORS.length) + PLAYER_COLORS.length) % PLAYER_COLORS.length];
  return `#${color.toString(16).padStart(6, '0')}`;
}

/** Couleur d'un joueur au format PixiJS. */
export function playerColor(index: number): number {
  return PLAYER_COLORS[((index % PLAYER_COLORS.length) + PLAYER_COLORS.length) % PLAYER_COLORS.length];
}

/** Apparence et libellé de chaque bonus. */
export const POWER_UP_STYLES: Readonly<
  Record<PowerUpKind, { color: number; icon: string; label: string }>
> = {
  extra_bomb: { color: 0x7e57c2, icon: '💣', label: 'Bombe supplémentaire' },
  increase_range: { color: 0xef6c00, icon: '🔥', label: 'Portée augmentée' },
  increase_speed: { color: 0x00acc1, icon: '⚡', label: 'Vitesse augmentée' },
};

/** Couleurs du terrain. */
export const TILE_COLORS = {
  floorA: 0x1b2a3a,
  floorB: 0x1f3044,
  pillar: 0x3a4a5e,
  pillarLight: 0x56697f,
  pillarShade: 0x26323f,
  crate: 0x9c6b3c,
  crateDark: 0x6d4524,
  crateLight: 0xc08a52,
} as const;
