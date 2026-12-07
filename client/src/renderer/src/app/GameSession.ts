import { createAppBus, type AppBus } from '../core/events';
import { KeyboardInput } from '../input/KeyboardInput';
import { showGame, showWaitingRoom } from '../menu/pages';
import { GameStore } from '../model/GameStore';
import type { GameClient } from '../network/GameClient';
import { MockGameClient } from '../network/MockGameClient';
import { SocketGameClient } from '../network/SocketGameClient';
import { GameRenderer } from '../render/GameRenderer';
import { EndScreenView } from '../ui/EndScreenView';
import { HudView } from '../ui/HudView';
import { WaitingRoomView } from '../ui/WaitingRoomView';
import type { Settings } from './settings';

/** `online` : vrai serveur WebSocket ; `offline` : faux serveur local (mock). */
export type SessionMode = 'online' | 'offline';

/**
 * Une session de jeu, de la salle d'attente à la fin de partie.
 *
 * C'est l'unique endroit qui assemble les couches (patron « composition
 * root ») : réseau → bus → modèle → vues, et clavier → bus → réseau. Changer
 * de mode ne change que la source de données (`GameClient`).
 */
export class GameSession {
  private readonly bus: AppBus = createAppBus();
  private readonly store = new GameStore(this.bus);
  private readonly client: GameClient;
  private readonly input = new KeyboardInput(this.bus);
  private readonly waitingRoom: WaitingRoomView;
  private readonly endScreen: EndScreenView;
  private renderer: GameRenderer | null = null;
  private hud: HudView | null = null;
  private disposed = false;

  constructor(
    mode: SessionMode,
    private readonly settings: Settings,
  ) {
    this.client =
      mode === 'online'
        ? new SocketGameClient(this.bus, settings.serverUrl)
        : new MockGameClient(this.bus);
    this.waitingRoom = new WaitingRoomView(this.bus, this.store, mode === 'offline');
    this.endScreen = new EndScreenView(this.bus, this.store);
    this.bus.on('store:changed', () => this.onStoreChanged());
  }

  /** Affiche la salle d'attente et se connecte. */
  start(): void {
    showWaitingRoom();
    this.client.connect(this.settings.playerName);
  }

  /** Suspend ou reprend les commandes (menu ECHAP ouvert). */
  setPaused(paused: boolean): void {
    this.input.setEnabled(!paused);
  }

  /** Quitte la partie et libère toutes les ressources. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.client.dispose();
    this.input.dispose();
    this.renderer?.dispose();
    this.hud?.dispose();
    this.waitingRoom.dispose();
    this.endScreen.dispose();
    this.store.dispose();
    this.bus.clear();
  }

  /** Passe à l'écran de jeu dès que la partie démarre. */
  private onStoreChanged(): void {
    if (this.disposed || this.renderer || this.store.phase !== 'running') return;

    showGame();
    this.hud = new HudView(this.bus, this.store);
    this.renderer = new GameRenderer(this.store, (now) => this.input.tick(now));
    this.input.attach(window);
    this.renderer.init(document.getElementById('app') as HTMLElement).catch((error: unknown) => {
      console.error("Impossible d'initialiser le rendu PixiJS :", error);
    });
  }
}
