import type { AppBus } from '../core/events';
import type { GameStore } from '../model/GameStore';
import { requireElement } from './dom';

/** Résultat d'une partie, du point de vue du joueur local. */
export interface EndResult {
  title: string;
  subtitle: string;
  outcome: 'victory' | 'defeat' | 'draw';
}

/** Calcule le message de fin de partie à partir du modèle. */
export function describeEnd(store: GameStore): EndResult {
  const { winnerId, localPlayerId } = store;
  if (!winnerId) {
    return { title: 'Match nul', subtitle: 'Tous les joueurs ont été éliminés.', outcome: 'draw' };
  }
  if (winnerId === localPlayerId) {
    return { title: 'Victoire !', subtitle: 'Vous êtes le dernier survivant.', outcome: 'victory' };
  }
  return {
    title: 'Défaite',
    subtitle: `${store.playerName(winnerId)} remporte la partie.`,
    outcome: 'defeat',
  };
}

/** Fenêtre de fin de partie, affichée quand le modèle passe en phase `finished`. */
export class EndScreenView {
  private readonly modal = requireElement('end-screen');
  private readonly title = requireElement('end-title');
  private readonly subtitle = requireElement('end-subtitle');
  private readonly unsubscribe: () => void;

  constructor(
    bus: AppBus,
    private readonly store: GameStore,
  ) {
    this.unsubscribe = bus.on('store:changed', () => this.render());
  }

  dispose(): void {
    this.unsubscribe();
    this.modal.classList.remove('open');
    this.modal.setAttribute('aria-hidden', 'true');
  }

  private render(): void {
    if (this.modal.classList.contains('open')) return;
    const connectionLost =
      this.store.phase === 'running' &&
      (this.store.connection === 'disconnected' || this.store.connection === 'error');
    if (this.store.phase !== 'finished' && !connectionLost) return;

    const result: EndResult = connectionLost
      ? {
          title: 'Connexion perdue',
          subtitle: this.store.errorMessage ?? 'Le serveur ne répond plus.',
          outcome: 'draw',
        }
      : describeEnd(this.store);
    this.title.textContent = result.title;
    this.title.dataset.outcome = result.outcome;
    this.subtitle.textContent = result.subtitle;
    this.modal.classList.add('open');
    this.modal.setAttribute('aria-hidden', 'false');
  }
}
