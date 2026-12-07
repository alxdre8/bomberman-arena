import type { AppBus } from '../core/events';
import type { GameStore } from '../model/GameStore';
import { playerColorCss } from '../render/palette';
import { createElement, requireElement } from './dom';

/**
 * Vue de la salle d'attente : joueurs présents, joueurs prêts, bouton « Prêt ».
 *
 * Elle lit le `GameStore` et publie l'intention `intent:ready` sur le bus.
 */
export class WaitingRoomView {
  private readonly title = requireElement('waiting-title');
  private readonly status = requireElement('waiting-status');
  private readonly list = requireElement('waiting-players');
  private readonly readyButton = requireElement<HTMLButtonElement>('ready-btn');
  private readonly error = requireElement('waiting-error');
  private readySent = false;
  private readonly onReadyClick = (): void => this.sendReady();
  private readonly unsubscribe: () => void;

  constructor(
    private readonly bus: AppBus,
    private readonly store: GameStore,
    offline: boolean,
  ) {
    this.title.textContent = offline ? 'Salle d’entraînement (hors ligne)' : 'Salle d’attente';
    this.readyButton.addEventListener('click', this.onReadyClick);
    this.unsubscribe = bus.on('store:changed', () => this.render());
    this.render();
  }

  /** Débranche la vue (fin de session). */
  dispose(): void {
    this.unsubscribe();
    this.readyButton.removeEventListener('click', this.onReadyClick);
    this.list.replaceChildren();
  }

  private sendReady(): void {
    if (this.readySent || !this.store.lobby) return;
    this.readySent = true;
    this.bus.emit('intent:ready');
    this.render();
  }

  private render(): void {
    const { lobby, connection, errorMessage } = this.store;

    this.error.textContent = errorMessage ?? '';
    this.error.classList.toggle('hidden', !errorMessage);

    if (!lobby) {
      this.status.textContent =
        connection === 'error' ? 'Connexion impossible.' : 'Connexion au serveur…';
      this.readyButton.disabled = true;
      this.list.replaceChildren();
      return;
    }

    const count = lobby.playerNames.length;
    const missing = Math.max(0, lobby.minPlayers - count);
    this.status.textContent =
      missing > 0
        ? `${count}/${lobby.maxPlayers} joueurs · en attente de ${missing} joueur${missing > 1 ? 's' : ''}`
        : `${count}/${lobby.maxPlayers} joueurs · la partie démarre quand tout le monde est prêt`;

    const ready = new Set(lobby.readyPlayerNames);
    this.list.replaceChildren(
      ...lobby.playerNames.map((name, index) => this.renderPlayer(name, index, ready.has(name))),
      ...Array.from({ length: lobby.maxPlayers - count }, () => this.renderEmptySlot()),
    );

    const localReady = this.readySent;
    this.readyButton.disabled = localReady;
    this.readyButton.textContent = localReady ? 'Prêt ✔' : 'Je suis prêt';
  }

  private renderPlayer(name: string, index: number, isReady: boolean): HTMLElement {
    const card = createElement('div', 'lobby-card waiting-player');
    const dot = createElement('span', 'lobby-dot');
    dot.style.background = playerColorCss(index);
    dot.style.boxShadow = `0 0 10px ${playerColorCss(index)}`;

    const info = createElement('div', 'lobby-info');
    const label = this.store.isLocalLobbyEntry(index) ? `${name} (vous)` : name;
    info.append(createElement('span', 'lobby-host', label));

    const badge = createElement(
      'span',
      `lobby-badge ${isReady ? 'lobby-badge-ready' : 'lobby-badge-waiting'}`,
      isReady ? 'PRÊT' : 'EN ATTENTE',
    );
    card.append(dot, info, badge);
    return card;
  }

  private renderEmptySlot(): HTMLElement {
    const card = createElement('div', 'lobby-card waiting-player waiting-player-empty');
    card.append(createElement('span', 'lobby-meta', 'Place libre'));
    return card;
  }
}
