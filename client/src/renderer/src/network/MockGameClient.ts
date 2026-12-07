import type { AppBus } from '../core/events';
import type {
  BombPlantedPayload,
  Direction,
  GameStatePayload,
  GameStatus,
  PlayerId,
  PlayerState,
  Position,
  PowerUpKind,
  TileKind,
} from '../protocol/types';
import type { GameClient } from './GameClient';

/** Identifiants des joueurs simulés. */
export const MOCK_LOCAL_ID = 'mock-local';
export const MOCK_BOT_ID = 'mock-bot';
export const MOCK_BOT_NAME = 'Bot Alpha';

/** Réglages du faux serveur (injectables pour les tests). */
export interface MockGameClientOptions {
  /** Générateur aléatoire dans [0, 1[ (défaut : Math.random). */
  random?: () => number;
  /** Largeur de la grille, impaire (défaut : 13). */
  width?: number;
  /** Hauteur de la grille, impaire (défaut : 11). */
  height?: number;
  /** Mèche des bombes en ms (défaut : 2500). */
  fuseMs?: number;
  /** Délai entre « prêt » et le début de la partie en ms (défaut : 600). */
  startDelayMs?: number;
  /** Intervalle entre deux pas du bot en ms (défaut : 450, 0 = bot immobile). */
  botStepMs?: number;
  /** Probabilité qu'un mur détruit libère un bonus (défaut : 0.35). */
  powerUpDropRate?: number;
}

const DIRECTION_DELTAS: Record<Direction, Position> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};
const DIRECTIONS = Object.keys(DIRECTION_DELTAS) as Direction[];
const POWER_UP_KINDS: PowerUpKind[] = ['extra_bomb', 'increase_range', 'increase_speed'];
const BASE_MOVE_DELAY_MS = 180;
const SPEED_STEP_MS = 25;
const MIN_MOVE_DELAY_MS = 80;
const DESTRUCTIBLE_DENSITY = 0.55;

/**
 * Faux serveur, pour lancer et tester l'interface hors ligne.
 *
 * Il publie sur le bus exactement les mêmes événements `net:*` que
 * `SocketGameClient`, avec des données fabriquées localement : une grille
 * générée, un bot qui se déplace au hasard, des bombes et des bonus. Ses
 * règles sont volontairement simplifiées : la vraie logique de jeu reste
 * celle du serveur.
 */
export class MockGameClient implements GameClient {
  private readonly random: () => number;
  private readonly width: number;
  private readonly height: number;
  private readonly fuseMs: number;
  private readonly startDelayMs: number;
  private readonly botStepMs: number;
  private readonly powerUpDropRate: number;

  private status: GameStatus = 'waiting';
  private localName = 'Joueur';
  private tiles: TileKind[][] = [];
  private readonly players = new Map<PlayerId, PlayerState>();
  private readonly bombs = new Map<string, BombPlantedPayload>();
  private readonly powerUps = new Map<string, PowerUpKind>();
  private readonly lastMoveAt = new Map<PlayerId, number>();
  private winnerId: PlayerId | null = null;
  private bombCounter = 0;

  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private botTimer: ReturnType<typeof setInterval> | null = null;
  private readonly unsubscribers: Array<() => void> = [];

  constructor(
    private readonly bus: AppBus,
    options: MockGameClientOptions = {},
  ) {
    this.random = options.random ?? Math.random;
    this.width = options.width ?? 13;
    this.height = options.height ?? 11;
    this.fuseMs = options.fuseMs ?? 2500;
    this.startDelayMs = options.startDelayMs ?? 600;
    this.botStepMs = options.botStepMs ?? 450;
    this.powerUpDropRate = options.powerUpDropRate ?? 0.35;
  }

  connect(playerName: string): void {
    this.localName = playerName;
    this.unsubscribers.push(
      this.bus.on('intent:ready', () => this.handleReady()),
      this.bus.on('intent:move', ({ direction }) => this.movePlayer(MOCK_LOCAL_ID, direction)),
      this.bus.on('intent:plant-bomb', () => this.plantBomb(MOCK_LOCAL_ID)),
    );

    this.bus.emit('net:status', { status: 'connected' });
    this.bus.emit('net:room-joined', {
      lobbyId: 'hors-ligne',
      playerId: MOCK_LOCAL_ID,
      // Comme le vrai serveur : le nouvel arrivant est ajouté après le bot déjà présent.
      playerNames: [MOCK_BOT_NAME, playerName],
      minPlayers: 2,
      maxPlayers: 4,
    });
    this.emitLobby([MOCK_BOT_NAME]);
  }

  dispose(): void {
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers.length = 0;
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.stopBot();
  }

  /** Grille courante (lecture seule, pour les tests). */
  get currentTiles(): readonly (readonly TileKind[])[] {
    return this.tiles;
  }

  // ── Salle d'attente ────────────────────────────────────────────────────

  private emitLobby(readyNames: string[]): void {
    this.bus.emit('net:room-players', {
      lobbyId: 'hors-ligne',
      playerNames: [MOCK_BOT_NAME, this.localName],
      readyPlayerNames: readyNames,
      minPlayers: 2,
      maxPlayers: 4,
    });
  }

  private handleReady(): void {
    if (this.status !== 'waiting') return;
    this.emitLobby([MOCK_BOT_NAME, this.localName]);
    this.schedule(() => this.startGame(), this.startDelayMs);
  }

  private startGame(): void {
    this.tiles = this.generateTiles();
    const bottomRight = { x: this.width - 2, y: this.height - 2 };
    this.players.clear();
    // Même ordre que la salle d'attente, pour garder les mêmes couleurs.
    this.players.set(MOCK_BOT_ID, this.createPlayer(MOCK_BOT_ID, MOCK_BOT_NAME, bottomRight));
    this.players.set(MOCK_LOCAL_ID, this.createPlayer(MOCK_LOCAL_ID, this.localName, { x: 1, y: 1 }));
    this.status = 'running';
    this.bus.emit('net:game-start', this.buildState());

    if (this.botStepMs > 0) {
      this.botTimer = setInterval(() => this.moveBot(), this.botStepMs);
    }
  }

  private createPlayer(id: PlayerId, name: string, position: Position): PlayerState {
    return { id, name, position, alive: true, maxBombs: 1, bombRange: 2, speed: 0 };
  }

  /** Grille classique : bordure et piliers indestructibles, murs cassables ailleurs. */
  private generateTiles(): TileKind[][] {
    const safe = new Set(
      this.spawnSafeCells().map((cell) => key(cell)),
    );
    return Array.from({ length: this.height }, (_, y) =>
      Array.from({ length: this.width }, (_, x): TileKind => {
        const border = x === 0 || y === 0 || x === this.width - 1 || y === this.height - 1;
        if (border || (x % 2 === 0 && y % 2 === 0)) return 'indestructible_wall';
        if (safe.has(key({ x, y }))) return 'empty';
        return this.random() < DESTRUCTIBLE_DENSITY ? 'destructible_wall' : 'empty';
      }),
    );
  }

  /** Coins de départ et leurs deux voisines, gardés libres. */
  private spawnSafeCells(): Position[] {
    const right = this.width - 2;
    const bottom = this.height - 2;
    return [
      { x: 1, y: 1 },
      { x: right, y: bottom },
      { x: right, y: 1 },
      { x: 1, y: bottom },
    ].flatMap((spawn) => {
      const dx = spawn.x === 1 ? 1 : -1;
      const dy = spawn.y === 1 ? 1 : -1;
      return [spawn, { x: spawn.x + dx, y: spawn.y }, { x: spawn.x, y: spawn.y + dy }];
    });
  }

  // ── Actions des joueurs ────────────────────────────────────────────────

  private movePlayer(playerId: PlayerId, direction: Direction): boolean {
    const player = this.players.get(playerId);
    if (this.status !== 'running' || !player?.alive) return false;

    const now = Date.now();
    const delay = Math.max(MIN_MOVE_DELAY_MS, BASE_MOVE_DELAY_MS - player.speed * SPEED_STEP_MS);
    if (now - (this.lastMoveAt.get(playerId) ?? -Infinity) < delay) return false;

    const delta = DIRECTION_DELTAS[direction];
    const target = { x: player.position.x + delta.x, y: player.position.y + delta.y };
    if (!this.isWalkable(target)) return false;

    this.lastMoveAt.set(playerId, now);
    player.position = target;
    this.bus.emit('net:position', { playerId, position: { ...target } });

    const powerUp = this.powerUps.get(key(target));
    if (powerUp) this.collectPowerUp(player, powerUp, target);
    return true;
  }

  private collectPowerUp(player: PlayerState, kind: PowerUpKind, position: Position): void {
    this.powerUps.delete(key(position));
    this.tiles[position.y][position.x] = 'empty';
    if (kind === 'extra_bomb') player.maxBombs += 1;
    if (kind === 'increase_range') player.bombRange += 1;
    if (kind === 'increase_speed') player.speed += 1;
    this.bus.emit('net:powerup-collected', {
      playerId: player.id,
      kind,
      position: { ...position },
      player: { ...player, position: { ...player.position } },
    });
  }

  private plantBomb(playerId: PlayerId): void {
    const player = this.players.get(playerId);
    if (this.status !== 'running' || !player?.alive) return;
    const active = [...this.bombs.values()].filter((bomb) => bomb.ownerId === playerId).length;
    if (active >= player.maxBombs || this.bombAt(player.position)) return;

    this.bombCounter += 1;
    const bomb: BombPlantedPayload = {
      bombId: `mock-bomb-${this.bombCounter}`,
      ownerId: playerId,
      position: { ...player.position },
      fuseMs: this.fuseMs,
      range: player.bombRange,
    };
    this.bombs.set(bomb.bombId, bomb);
    this.bus.emit('net:bomb-planted', bomb);
    this.schedule(() => this.detonate(bomb.bombId), this.fuseMs);
  }

  // ── Explosions ─────────────────────────────────────────────────────────

  private detonate(bombId: string): void {
    if (this.status !== 'running' || !this.bombs.has(bombId)) return;

    const killed = new Set<PlayerId>();
    const queue = [bombId];
    while (queue.length > 0) {
      const bomb = this.bombs.get(queue.shift() as string);
      if (!bomb) continue;
      this.bombs.delete(bomb.bombId);

      const cells = this.blastCells(bomb);
      this.bus.emit('net:explosion', {
        bombId: bomb.bombId,
        origin: { ...bomb.position },
        affectedCells: cells,
      });

      for (const cell of cells) {
        // Réaction en chaîne : une bombe touchée explose aussitôt.
        const chained = this.bombAt(cell);
        if (chained) queue.push(chained.bombId);
        for (const player of this.players.values()) {
          if (player.alive && samePosition(player.position, cell)) killed.add(player.id);
        }
      }
    }

    for (const playerId of killed) {
      const player = this.players.get(playerId);
      if (player) player.alive = false;
      this.bus.emit('net:player-dead', { playerId });
    }

    const alive = [...this.players.values()].filter((player) => player.alive);
    if (alive.length <= 1) {
      this.status = 'finished';
      this.winnerId = alive[0]?.id ?? null;
      this.stopBot();
    }
    this.bus.emit('net:game-state', this.buildState());
    if (this.status === 'finished') this.bus.emit('net:game-end', { winnerId: this.winnerId });
  }

  /** Cases touchées : la croix s'arrête aux piliers et au premier mur cassable. */
  private blastCells(bomb: BombPlantedPayload): Position[] {
    const cells: Position[] = [{ ...bomb.position }];
    for (const direction of DIRECTIONS) {
      const delta = DIRECTION_DELTAS[direction];
      for (let step = 1; step <= bomb.range; step++) {
        const cell = { x: bomb.position.x + delta.x * step, y: bomb.position.y + delta.y * step };
        const tile = this.tiles[cell.y]?.[cell.x];
        if (tile === undefined || tile === 'indestructible_wall') break;
        cells.push(cell);
        if (tile === 'destructible_wall') {
          this.destroyWall(cell);
          break;
        }
        if (tile === 'bonus') {
          // Un bonus pris dans une explosion est détruit.
          this.powerUps.delete(key(cell));
          this.tiles[cell.y][cell.x] = 'empty';
        }
      }
    }
    return cells;
  }

  private destroyWall(cell: Position): void {
    if (this.random() < this.powerUpDropRate) {
      const kind = POWER_UP_KINDS[Math.floor(this.random() * POWER_UP_KINDS.length)];
      this.tiles[cell.y][cell.x] = 'bonus';
      this.powerUps.set(key(cell), kind);
    } else {
      this.tiles[cell.y][cell.x] = 'empty';
    }
  }

  // ── Bot ────────────────────────────────────────────────────────────────

  private moveBot(): void {
    const bot = this.players.get(MOCK_BOT_ID);
    if (!bot?.alive) return;
    const options = DIRECTIONS.filter((direction) => {
      const delta = DIRECTION_DELTAS[direction];
      return this.isWalkable({ x: bot.position.x + delta.x, y: bot.position.y + delta.y });
    });
    if (options.length === 0) return;
    const direction = options[Math.floor(this.random() * options.length)];
    this.movePlayer(MOCK_BOT_ID, direction);
  }

  private stopBot(): void {
    if (this.botTimer) clearInterval(this.botTimer);
    this.botTimer = null;
  }

  // ── Utilitaires ────────────────────────────────────────────────────────

  private isWalkable(position: Position): boolean {
    const tile = this.tiles[position.y]?.[position.x];
    return (tile === 'empty' || tile === 'bonus') && !this.bombAt(position);
  }

  private bombAt(position: Position): BombPlantedPayload | undefined {
    return [...this.bombs.values()].find((bomb) => samePosition(bomb.position, position));
  }

  private buildState(): GameStatePayload {
    return {
      status: this.status,
      grid: { width: this.width, height: this.height, tiles: this.tiles.map((row) => [...row]) },
      players: [...this.players.values()].map((player) => ({
        ...player,
        position: { ...player.position },
      })),
      bombs: [...this.bombs.values()].map((bomb) => ({ ...bomb, position: { ...bomb.position } })),
      powerUps: [...this.powerUps.entries()].map(([cell, kind]) => ({
        position: parseKey(cell),
        kind,
      })),
      winnerId: this.winnerId,
    };
  }

  private schedule(callback: () => void, delayMs: number): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      callback();
    }, delayMs);
    this.timers.add(timer);
  }
}

function key(position: Position): string {
  return `${position.x},${position.y}`;
}

function parseKey(cell: string): Position {
  const [x, y] = cell.split(',').map(Number);
  return { x, y };
}

function samePosition(a: Position, b: Position): boolean {
  return a.x === b.x && a.y === b.y;
}
