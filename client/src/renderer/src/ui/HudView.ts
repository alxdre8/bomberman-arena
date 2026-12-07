import type { AppBus } from '../core/events';
import type { GameStore } from '../model/GameStore';
import { playerColorCss } from '../render/palette';
import { createElement, requireElement } from './dom';
import { ICONS, type IconName } from './icons';

/**
 * Bandeau d'informations affiché pendant la partie (HTML par-dessus le canevas) :
 * joueurs en vie et caractéristiques du joueur local.
 */
export class HudView {
  private readonly root = requireElement('game-hud');
  private readonly players = requireElement('hud-players');
  private readonly stats = requireElement('hud-stats');
  private readonly unsubscribe: () => void;

  constructor(
    bus: AppBus,
    private readonly store: GameStore,
  ) {
    this.unsubscribe = bus.on('store:changed', () => this.render());
    this.root.classList.remove('hidden');
    this.render();
  }

  dispose(): void {
    this.unsubscribe();
    this.root.classList.add('hidden');
    this.players.replaceChildren();
    this.stats.replaceChildren();
  }

  private render(): void {
    const chips = [...this.store.players.values()].map((player, index) => {
      const chip = createElement('span', `hud-player${player.alive ? '' : ' hud-player-dead'}`);
      const dot = createElement('span', 'hud-player-dot');
      dot.style.background = playerColorCss(index);
      const isLocal = player.id === this.store.localPlayerId;
      chip.append(dot, createElement('span', '', isLocal ? `${player.name} (vous)` : player.name));
      if (!player.alive) chip.append(createElement('span', 'hud-player-skull', '✖'));
      return chip;
    });
    this.players.replaceChildren(...chips);

    const local = this.store.localPlayer;
    if (!local) {
      this.stats.replaceChildren();
      return;
    }
    this.stats.replaceChildren(
      this.stat('bomb', `${local.maxBombs}`, 'Bombes simultanées'),
      this.stat('flame', `${local.bombRange}`, 'Portée des explosions'),
      this.stat('speed', `${local.speed}`, 'Bonus de vitesse'),
      ...(local.alive ? [] : [createElement('span', 'hud-dead', 'Éliminé, vous regardez la partie')]),
    );
  }

  private stat(icon: IconName, value: string, title: string): HTMLElement {
    const element = createElement('span', 'hud-stat');
    // Icône : chaîne SVG fixe ; la valeur passe par textContent.
    element.innerHTML = ICONS[icon];
    element.append(createElement('span', '', value));
    element.title = title;
    return element;
  }
}
