import type { AppBus } from '../core/events';
import type { Direction } from '../protocol/types';

/** Touches de déplacement : ZQSD (AZERTY), WASD (QWERTY) et flèches. */
export const MOVE_KEYS: Readonly<Record<string, Direction>> = {
  z: 'up',
  w: 'up',
  arrowup: 'up',
  s: 'down',
  arrowdown: 'down',
  q: 'left',
  a: 'left',
  arrowleft: 'left',
  d: 'right',
  arrowright: 'right',
};

/** Touches de pose de bombe. */
export const BOMB_KEYS: ReadonlySet<string> = new Set([' ', 'e', 'enter']);

/** Intervalle (ms) de répétition d'un déplacement quand la touche reste enfoncée. */
export const MOVE_REPEAT_MS = 60;

/**
 * Traduit le clavier en intentions de jeu (`intent:*`) sur le bus.
 *
 * Il ne connaît ni le réseau ni le rendu. Une touche maintenue renvoie le
 * déplacement à intervalle régulier (`tick`) : le serveur décide seul si le
 * pas est autorisé (cadence, collisions).
 */
export class KeyboardInput {
  /** Directions enfoncées, la plus récente en dernier. */
  private readonly heldDirections: Direction[] = [];
  private lastMoveSentAt = -Infinity;
  private enabled = true;
  private detach: (() => void) | null = null;

  constructor(private readonly bus: AppBus) {}

  /** Active ou suspend la capture (ex. : menu ECHAP ouvert). */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) this.heldDirections.length = 0;
  }

  /**
   * Traite l'appui d'une touche.
   *
   * @returns Vrai si la touche est une commande de jeu (à ne pas propager).
   */
  handleKeyDown(rawKey: string, now: number, repeat = false): boolean {
    const key = rawKey.toLowerCase();
    const direction = MOVE_KEYS[key];
    if (!this.enabled) return false;

    if (direction) {
      if (!repeat) {
        this.release(direction);
        this.heldDirections.push(direction);
        this.sendMove(direction, now);
      }
      return true;
    }
    if (BOMB_KEYS.has(key)) {
      if (!repeat) this.bus.emit('intent:plant-bomb');
      return true;
    }
    return false;
  }

  /** Traite le relâchement d'une touche. */
  handleKeyUp(rawKey: string): void {
    const direction = MOVE_KEYS[rawKey.toLowerCase()];
    if (direction) this.release(direction);
  }

  /** À appeler à chaque image : répète le déplacement de la touche maintenue. */
  tick(now: number): void {
    if (!this.enabled) return;
    const direction = this.heldDirections[this.heldDirections.length - 1];
    if (direction && now - this.lastMoveSentAt >= MOVE_REPEAT_MS) {
      this.sendMove(direction, now);
    }
  }

  /** Branche l'écoute sur une cible DOM (la fenêtre par défaut). */
  attach(target: Window = window): void {
    this.dispose();
    const onKeyDown = (event: KeyboardEvent): void => {
      if (this.handleKeyDown(event.key, performance.now(), event.repeat)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    const onKeyUp = (event: KeyboardEvent): void => this.handleKeyUp(event.key);
    const onBlur = (): void => {
      this.heldDirections.length = 0;
    };
    // Phase de capture : le jeu passe avant les raccourcis du menu.
    target.addEventListener('keydown', onKeyDown, true);
    target.addEventListener('keyup', onKeyUp, true);
    target.addEventListener('blur', onBlur);
    this.detach = () => {
      target.removeEventListener('keydown', onKeyDown, true);
      target.removeEventListener('keyup', onKeyUp, true);
      target.removeEventListener('blur', onBlur);
    };
  }

  /** Débranche l'écoute du clavier. */
  dispose(): void {
    this.detach?.();
    this.detach = null;
    this.heldDirections.length = 0;
  }

  private sendMove(direction: Direction, now: number): void {
    this.lastMoveSentAt = now;
    this.bus.emit('intent:move', { direction });
  }

  private release(direction: Direction): void {
    const index = this.heldDirections.indexOf(direction);
    if (index >= 0) this.heldDirections.splice(index, 1);
  }
}
