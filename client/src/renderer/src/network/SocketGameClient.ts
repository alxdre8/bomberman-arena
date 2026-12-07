import { io, type Socket } from 'socket.io-client';
import type { AppBus, AppEvents } from '../core/events';
import type { ClientToServerEvents, ServerToClientEvents } from '../protocol/types';
import type { GameClient } from './GameClient';

/** Socket typée par le contrat du protocole. */
export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/** Fabrique de socket (injectable pour les tests). */
export type SocketFactory = (url: string) => GameSocket;

const defaultFactory: SocketFactory = (url) =>
  io(url, { reconnection: false, timeout: 5000 }) as GameSocket;

/** Correspondance « message serveur → événement du bus ». */
const SERVER_TO_BUS = {
  'room:joined': 'net:room-joined',
  'room:players': 'net:room-players',
  'game:start': 'net:game-start',
  'game:state': 'net:game-state',
  'game:position': 'net:position',
  'bomb:planted': 'net:bomb-planted',
  'explosion:occurred': 'net:explosion',
  'player:dead': 'net:player-dead',
  'powerup:collected': 'net:powerup-collected',
  'game:end': 'net:game-end',
  error: 'net:error',
} as const satisfies Record<keyof ServerToClientEvents, keyof AppEvents>;

/**
 * Client réseau réel (Socket.IO / WebSocket).
 *
 * Seule classe du client qui manipule la socket : elle relaie chaque message
 * serveur sur le bus et transforme les intentions du joueur en messages.
 */
export class SocketGameClient implements GameClient {
  private socket: GameSocket | null = null;
  private readonly unsubscribers: Array<() => void> = [];

  constructor(
    private readonly bus: AppBus,
    private readonly serverUrl: string,
    private readonly createSocket: SocketFactory = defaultFactory,
  ) {}

  connect(playerName: string): void {
    if (this.socket) return;
    this.bus.emit('net:status', { status: 'connecting' });

    const socket = this.createSocket(this.serverUrl);
    this.socket = socket;

    socket.on('connect', () => {
      this.bus.emit('net:status', { status: 'connected' });
      socket.emit('room:join', { playerName });
    });
    socket.on('connect_error', (error) => {
      this.bus.emit('net:status', {
        status: 'error',
        message: `Serveur injoignable (${this.serverUrl}) : ${error.message}`,
      });
    });
    socket.on('disconnect', () => {
      this.bus.emit('net:status', {
        status: 'disconnected',
        message: 'Connexion au serveur perdue.',
      });
    });

    this.forwardServerEvents(socket);
    this.forwardIntents(socket);
  }

  dispose(): void {
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers.length = 0;
    if (!this.socket) return;
    this.socket.removeAllListeners();
    if (this.socket.connected) this.socket.emit('room:leave');
    this.socket.disconnect();
    this.socket = null;
  }

  private forwardServerEvents(socket: GameSocket): void {
    for (const [serverEvent, busEvent] of Object.entries(SERVER_TO_BUS)) {
      // Les deux tables sont alignées par construction (cf. `satisfies` plus haut).
      (socket.on as (event: string, listener: (payload: unknown) => void) => void)(
        serverEvent,
        (payload) => (this.bus.emit as (event: string, data: unknown) => void)(busEvent, payload),
      );
    }
  }

  private forwardIntents(socket: GameSocket): void {
    this.unsubscribers.push(
      this.bus.on('intent:move', ({ direction }) => socket.emit('player:move', { direction })),
      this.bus.on('intent:plant-bomb', () => socket.emit('player:plant-bomb')),
      this.bus.on('intent:ready', () => socket.emit('player:ready')),
    );
  }
}
