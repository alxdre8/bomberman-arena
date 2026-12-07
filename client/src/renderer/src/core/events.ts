import type {
  BombPlantedPayload,
  Direction,
  ErrorPayload,
  ExplosionOccurredPayload,
  GameEndPayload,
  GameStatePayload,
  PlayerDeadPayload,
  PositionUpdatedPayload,
  PowerUpCollectedPayload,
  RoomJoinedPayload,
  RoomPlayersPayload,
} from '../protocol/types';
import { EventBus } from './EventBus';

/** État de la connexion au serveur (ou au faux serveur hors ligne). */
export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

/**
 * Catalogue des événements du client.
 *
 * - `net:*` : publiés par la couche réseau, à partir des messages serveur.
 * - `intent:*` : intentions du joueur (clavier, boutons), consommées par la
 *   couche réseau qui les transmet au serveur.
 * - `store:changed` : publié par le modèle après chaque mise à jour, écouté
 *   par les vues.
 */
export interface AppEvents {
  'net:status': { status: ConnectionStatus; message?: string };
  'net:room-joined': RoomJoinedPayload;
  'net:room-players': RoomPlayersPayload;
  'net:game-start': GameStatePayload;
  'net:game-state': GameStatePayload;
  'net:position': PositionUpdatedPayload;
  'net:bomb-planted': BombPlantedPayload;
  'net:explosion': ExplosionOccurredPayload;
  'net:player-dead': PlayerDeadPayload;
  'net:powerup-collected': PowerUpCollectedPayload;
  'net:game-end': GameEndPayload;
  'net:error': ErrorPayload;

  'intent:move': { direction: Direction };
  'intent:plant-bomb': void;
  'intent:ready': void;

  'store:changed': void;
}

/** Bus d'événements de l'application. */
export type AppBus = EventBus<AppEvents>;

/** Crée un bus d'événements vierge (un par session de jeu). */
export function createAppBus(): AppBus {
  return new EventBus<AppEvents>();
}
