import type { AppBus, ConnectionStatus } from '../core/events';
import type {
  BombPlantedPayload,
  GameStatePayload,
  PlayerId,
  PlayerState,
  Position,
  PowerUpKind,
  RoomPlayersPayload,
  TileKind,
} from '../protocol/types';

/** Durée d'affichage d'une explosion (ms), purement visuelle. */
export const EXPLOSION_DISPLAY_MS = 500;

/** Étape de la session vue par l'interface. */
export type SessionPhase = 'connecting' | 'lobby' | 'running' | 'finished';

/** Informations sur la salle d'attente. */
export type LobbyInfo = RoomPlayersPayload;

/** Bombe connue du client, avec l'instant local où elle a été vue. */
export interface BombView extends BombPlantedPayload {
  seenAt: number;
}

/** Explosion en cours d'affichage. */
export interface ExplosionView {
  bombId: string;
  cells: Position[];
  startedAt: number;
}

/** Bonus visible sur la grille. */
export interface PowerUpView {
  position: Position;
  kind: PowerUpKind;
}

/** Grille de jeu (lignes = y, colonnes = x). */
export interface GridView {
  width: number;
  height: number;
  tiles: TileKind[][];
}

/** Clé unique d'une case, pour indexer les cartes par position. */
export function cellKey(position: Position): string {
  return `${position.x},${position.y}`;
}

/**
 * Modèle du client : image locale de l'état envoyé par le serveur.
 *
 * Le store n'invente aucune règle de jeu : il applique les messages réseau
 * reçus via le bus (`net:*`) puis publie `store:changed`. Les vues (rendu
 * PixiJS, HUD, salle d'attente) lisent ce modèle sans jamais parler au réseau.
 */
export class GameStore {
  phase: SessionPhase = 'connecting';
  connection: ConnectionStatus = 'connecting';
  /** Dernier message d'erreur (connexion ou serveur). */
  errorMessage: string | null = null;

  localPlayerId: PlayerId | null = null;
  /** Nom du joueur local tel que le serveur l'a enregistré. */
  localPlayerName: string | null = null;
  /**
   * Rang du joueur local parmi les joueurs du même nom (le serveur n'envoie
   * que des noms en salle d'attente ; deux joueurs peuvent porter le même).
   */
  localNameOccurrence = 0;
  lobby: LobbyInfo | null = null;

  grid: GridView | null = null;
  /** Incrémenté à chaque changement de la grille (évite de la redessiner pour rien). */
  gridVersion = 0;

  /** Joueurs dans l'ordre d'apparition (l'index sert à choisir leur couleur). */
  readonly players = new Map<PlayerId, PlayerState>();
  readonly bombs = new Map<string, BombView>();
  readonly powerUps = new Map<string, PowerUpView>();
  explosions: ExplosionView[] = [];
  winnerId: PlayerId | null = null;

  private readonly unsubscribers: Array<() => void> = [];

  /**
   * @param bus Bus de la session.
   * @param now Horloge locale (injectable pour les tests).
   */
  constructor(
    private readonly bus: AppBus,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.listen();
  }

  /** Joueur contrôlé par ce client, une fois la partie lancée. */
  get localPlayer(): PlayerState | undefined {
    return this.localPlayerId ? this.players.get(this.localPlayerId) : undefined;
  }

  /** Vrai si l'entrée `index` de la salle d'attente désigne le joueur local. */
  isLocalLobbyEntry(index: number): boolean {
    const names = this.lobby?.playerNames ?? [];
    if (names[index] !== this.localPlayerName) return false;
    return names.slice(0, index).filter((n) => n === this.localPlayerName).length ===
      this.localNameOccurrence;
  }

  /** Index d'un joueur dans l'ordre d'apparition (-1 s'il est inconnu). */
  playerIndex(playerId: PlayerId): number {
    return [...this.players.keys()].indexOf(playerId);
  }

  /** Nom d'un joueur (ou un libellé générique s'il est inconnu). */
  playerName(playerId: PlayerId | null): string {
    if (!playerId) return 'Personne';
    return this.players.get(playerId)?.name ?? 'Joueur inconnu';
  }

  /** Retire les explosions dont l'affichage est terminé. */
  pruneExplosions(): void {
    const limit = this.now() - EXPLOSION_DISPLAY_MS;
    this.explosions = this.explosions.filter((explosion) => explosion.startedAt > limit);
  }

  /** Détache le store du bus (fin de session). */
  dispose(): void {
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers.length = 0;
  }

  private listen(): void {
    const on = this.bus.on.bind(this.bus);
    this.unsubscribers.push(
      on('net:status', ({ status, message }) => {
        this.connection = status;
        if (status === 'error' || status === 'disconnected') {
          this.errorMessage = message ?? this.errorMessage;
        } else if (status === 'connected') {
          this.errorMessage = null;
        }
        this.changed();
      }),
      on('net:room-joined', (payload) => {
        this.localPlayerId = payload.playerId;
        // Le serveur ajoute le nouvel arrivant en fin de liste.
        const name = payload.playerNames[payload.playerNames.length - 1] ?? null;
        this.localPlayerName = name;
        this.localNameOccurrence = payload.playerNames.filter((n) => n === name).length - 1;
        this.lobby = {
          lobbyId: payload.lobbyId,
          playerNames: payload.playerNames,
          readyPlayerNames: [],
          minPlayers: payload.minPlayers,
          maxPlayers: payload.maxPlayers,
        };
        this.phase = 'lobby';
        this.changed();
      }),
      on('net:room-players', (payload) => {
        this.lobby = payload;
        this.changed();
      }),
      on('net:game-start', (state) => {
        this.applyFullState(state);
        this.explosions = [];
        this.phase = 'running';
        this.changed();
      }),
      on('net:game-state', (state) => {
        this.applyFullState(state);
        if (state.status === 'finished') this.phase = 'finished';
        this.changed();
      }),
      on('net:position', ({ playerId, position }) => {
        const player = this.players.get(playerId);
        if (!player) return;
        this.players.set(playerId, { ...player, position: { ...position } });
        this.changed();
      }),
      on('net:bomb-planted', (bomb) => {
        this.bombs.set(bomb.bombId, { ...bomb, seenAt: this.now() });
        this.changed();
      }),
      on('net:explosion', ({ bombId, affectedCells }) => {
        this.bombs.delete(bombId);
        this.explosions.push({ bombId, cells: affectedCells, startedAt: this.now() });
        this.changed();
      }),
      on('net:player-dead', ({ playerId }) => {
        const player = this.players.get(playerId);
        if (!player) return;
        this.players.set(playerId, { ...player, alive: false });
        this.changed();
      }),
      on('net:powerup-collected', ({ playerId, position, player }) => {
        this.players.set(playerId, player);
        this.powerUps.delete(cellKey(position));
        this.setTile(position, 'empty');
        this.changed();
      }),
      on('net:game-end', ({ winnerId }) => {
        this.winnerId = winnerId;
        this.phase = 'finished';
        this.changed();
      }),
      on('net:error', ({ message }) => {
        this.errorMessage = message;
        this.changed();
      }),
    );
  }

  /** Remplace tout l'état de jeu par celui envoyé par le serveur. */
  private applyFullState(state: GameStatePayload): void {
    this.grid = {
      width: state.grid.width,
      height: state.grid.height,
      tiles: state.grid.tiles.map((row) => [...row]),
    };
    this.gridVersion += 1;

    // On garde l'ordre d'apparition initial pour que les couleurs restent stables.
    const incoming = new Map(state.players.map((player) => [player.id, player]));
    for (const id of [...this.players.keys()]) {
      if (!incoming.has(id)) this.players.delete(id);
    }
    for (const player of state.players) this.players.set(player.id, player);

    const now = this.now();
    const previousBombs = new Map(this.bombs);
    this.bombs.clear();
    for (const bomb of state.bombs) {
      this.bombs.set(bomb.bombId, { ...bomb, seenAt: previousBombs.get(bomb.bombId)?.seenAt ?? now });
    }

    this.powerUps.clear();
    for (const powerUp of state.powerUps) {
      this.powerUps.set(cellKey(powerUp.position), { ...powerUp });
    }

    this.winnerId = state.winnerId;
  }

  private setTile(position: Position, kind: TileKind): void {
    const row = this.grid?.tiles[position.y];
    if (!row || row[position.x] === undefined || row[position.x] === kind) return;
    row[position.x] = kind;
    this.gridVersion += 1;
  }

  private changed(): void {
    this.bus.emit('store:changed');
  }
}
