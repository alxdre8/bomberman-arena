/**
 * Contrat réseau côté client.
 *
 * Miroir de `backend/src/protocol/types.ts` et `backend/src/engine/types.ts` :
 * le client et le serveur sont deux paquets distincts du monorepo, ces types
 * doivent donc être tenus à jour à la main si le protocole évolue.
 */

/** Coordonnées d'une case de la grille (en cases, pas en pixels). */
export interface Position {
  x: number;
  y: number;
}

/** Direction d'un déplacement demandé au serveur. */
export type Direction = 'up' | 'down' | 'left' | 'right';

/** Nature d'une case de la grille. */
export type TileKind = 'empty' | 'indestructible_wall' | 'destructible_wall' | 'bonus';

/** Bonus ramassables. */
export type PowerUpKind = 'extra_bomb' | 'increase_range' | 'increase_speed';

/** Cycle de vie d'une partie. */
export type GameStatus = 'waiting' | 'running' | 'finished';

/** Identifiant d'un joueur (id de la socket côté serveur). */
export type PlayerId = string;

/** État d'un joueur tel que diffusé par le serveur. */
export interface PlayerState {
  id: PlayerId;
  name: string;
  position: Position;
  alive: boolean;
  maxBombs: number;
  bombRange: number;
  speed: number;
}

/** --- Payloads envoyés par le client ------------------------------------- */

export interface JoinRoomPayload {
  playerName: string;
}

export interface MovePayload {
  direction: Direction;
}

/** --- Payloads reçus du serveur ------------------------------------------ */

export interface RoomJoinedPayload {
  lobbyId: string;
  playerId: PlayerId;
  playerNames: string[];
  minPlayers: number;
  maxPlayers: number;
}

export interface RoomPlayersPayload {
  lobbyId: string;
  playerNames: string[];
  readyPlayerNames: string[];
  minPlayers: number;
  maxPlayers: number;
}

export interface PowerUpOnGridPayload {
  position: Position;
  kind: PowerUpKind;
}

export interface BombPlantedPayload {
  bombId: string;
  ownerId: PlayerId;
  position: Position;
  fuseMs: number;
  range: number;
}

export interface GameStatePayload {
  status: GameStatus;
  grid: {
    width: number;
    height: number;
    tiles: TileKind[][];
  };
  players: PlayerState[];
  bombs: BombPlantedPayload[];
  powerUps: PowerUpOnGridPayload[];
  winnerId: PlayerId | null;
}

export interface PositionUpdatedPayload {
  playerId: PlayerId;
  position: Position;
}

export interface ExplosionOccurredPayload {
  bombId: string;
  origin: Position;
  affectedCells: Position[];
}

export interface PowerUpCollectedPayload {
  playerId: PlayerId;
  kind: PowerUpKind;
  position: Position;
  player: PlayerState;
}

export interface PlayerDeadPayload {
  playerId: PlayerId;
}

export interface GameEndPayload {
  winnerId: PlayerId | null;
}

export interface ErrorPayload {
  message: string;
}

/** Événements Socket.IO émis par le client. */
export interface ClientToServerEvents {
  'room:join': (payload: JoinRoomPayload) => void;
  'room:leave': () => void;
  'player:move': (payload: MovePayload) => void;
  'player:plant-bomb': () => void;
  'player:ready': () => void;
}

/** Événements Socket.IO émis par le serveur. */
export interface ServerToClientEvents {
  'room:joined': (payload: RoomJoinedPayload) => void;
  'room:players': (payload: RoomPlayersPayload) => void;
  'game:start': (payload: GameStatePayload) => void;
  'game:state': (payload: GameStatePayload) => void;
  'game:position': (payload: PositionUpdatedPayload) => void;
  'bomb:planted': (payload: BombPlantedPayload) => void;
  'explosion:occurred': (payload: ExplosionOccurredPayload) => void;
  'player:dead': (payload: PlayerDeadPayload) => void;
  'powerup:collected': (payload: PowerUpCollectedPayload) => void;
  'game:end': (payload: GameEndPayload) => void;
  error: (payload: ErrorPayload) => void;
}
