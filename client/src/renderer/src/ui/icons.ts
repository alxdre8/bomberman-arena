/**
 * Icônes du HUD, dessinées dans le même style que le plateau (contour épais
 * foncé, aplats vifs). Ce sont des chaînes fixes : aucune donnée externe n'y
 * est insérée.
 */
const OUTLINE = 'stroke="#000" stroke-width="2.5" stroke-linejoin="round"';

export const ICONS = {
  bomb: `<svg viewBox="0 0 32 32" aria-hidden="true">
    <path d="M20 7 q4-5 8-2" fill="none" stroke="#c8a165" stroke-width="3" stroke-linecap="round"/>
    <circle cx="28" cy="5" r="3" fill="#ffd23f"/>
    <rect x="15" y="7" width="7" height="6" rx="1.5" fill="#9aa0b4" ${OUTLINE} transform="rotate(20 18 10)"/>
    <circle cx="14" cy="19" r="10" fill="#26232f" ${OUTLINE}/>
    <circle cx="10.5" cy="15.5" r="3" fill="#fff" opacity=".45"/>
  </svg>`,
  flame: `<svg viewBox="0 0 32 32" aria-hidden="true">
    <path d="M16 3 C19 9 26 12 26 20 a10 10 0 0 1-20 0 c0-5 3-7 4-11 c2 3 3 4 4 4 c0-4 0-7 2-10z" fill="#ff8c1a" ${OUTLINE}/>
    <path d="M16 15 c2 3 5 4 5 8 a5 5 0 0 1-10 0 c0-3 3-4 5-8z" fill="#ffd23f"/>
  </svg>`,
  speed: `<svg viewBox="0 0 32 32" aria-hidden="true">
    <path d="M19 2 L6 18 h8 l-3 12 L26 13 h-8 z" fill="#4fd1ff" ${OUTLINE}/>
  </svg>`,
} as const;

export type IconName = keyof typeof ICONS;
