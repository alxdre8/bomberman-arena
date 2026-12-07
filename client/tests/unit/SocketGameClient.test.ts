import { describe, expect, it, vi } from 'vitest';
import { createAppBus } from '../../src/renderer/src/core/events';
import {
  SocketGameClient,
  type GameSocket,
} from '../../src/renderer/src/network/SocketGameClient';
import { makeGameState } from './fixtures';

/** Fausse socket : enregistre les écouteurs et les messages émis. */
function createFakeSocket() {
  const listeners = new Map<string, (payload?: unknown) => void>();
  const emitted: Array<[string, unknown]> = [];
  const socket = {
    connected: true,
    on: vi.fn((event: string, listener: (payload?: unknown) => void) => {
      listeners.set(event, listener);
      return socket;
    }),
    emit: vi.fn((event: string, payload?: unknown) => {
      emitted.push([event, payload]);
      return socket;
    }),
    removeAllListeners: vi.fn(() => listeners.clear()),
    disconnect: vi.fn(),
  };
  const receive = (event: string, payload?: unknown) => listeners.get(event)?.(payload);
  return { socket: socket as unknown as GameSocket, raw: socket, emitted, receive };
}

describe('SocketGameClient', () => {
  it('rejoint une salle une fois connecté', () => {
    const bus = createAppBus();
    const fake = createFakeSocket();
    const statuses: string[] = [];
    bus.on('net:status', ({ status }) => statuses.push(status));

    new SocketGameClient(bus, 'http://serveur:3000', () => fake.socket).connect('Alice');
    fake.receive('connect');

    expect(statuses).toEqual(['connecting', 'connected']);
    expect(fake.emitted).toContainEqual(['room:join', { playerName: 'Alice' }]);
  });

  it('relaie les messages du serveur sur le bus', () => {
    const bus = createAppBus();
    const fake = createFakeSocket();
    const started = vi.fn();
    const moved = vi.fn();
    bus.on('net:game-start', started);
    bus.on('net:position', moved);

    new SocketGameClient(bus, 'http://serveur:3000', () => fake.socket).connect('Alice');
    const state = makeGameState();
    fake.receive('game:start', state);
    fake.receive('game:position', { playerId: 'p1', position: { x: 2, y: 1 } });

    expect(started).toHaveBeenCalledWith(state);
    expect(moved).toHaveBeenCalledWith({ playerId: 'p1', position: { x: 2, y: 1 } });
  });

  it('transmet les intentions du joueur au serveur', () => {
    const bus = createAppBus();
    const fake = createFakeSocket();
    new SocketGameClient(bus, 'http://serveur:3000', () => fake.socket).connect('Alice');

    bus.emit('intent:move', { direction: 'left' });
    bus.emit('intent:plant-bomb');
    bus.emit('intent:ready');

    expect(fake.emitted).toEqual([
      ['player:move', { direction: 'left' }],
      ['player:plant-bomb', undefined],
      ['player:ready', undefined],
    ]);
  });

  it('signale un serveur injoignable', () => {
    const bus = createAppBus();
    const fake = createFakeSocket();
    const status = vi.fn();
    bus.on('net:status', status);

    new SocketGameClient(bus, 'http://serveur:3000', () => fake.socket).connect('Alice');
    fake.receive('connect_error', new Error('timeout'));

    expect(status).toHaveBeenLastCalledWith({
      status: 'error',
      message: 'Serveur injoignable (http://serveur:3000) : timeout',
    });
  });

  it('quitte la salle et se déconnecte à la fermeture', () => {
    const bus = createAppBus();
    const fake = createFakeSocket();
    const client = new SocketGameClient(bus, 'http://serveur:3000', () => fake.socket);
    client.connect('Alice');

    client.dispose();
    bus.emit('intent:move', { direction: 'up' });

    expect(fake.emitted).toEqual([['room:leave', undefined]]);
    expect(fake.raw.disconnect).toHaveBeenCalled();
    expect(bus.listenerCount('intent:move')).toBe(0);
  });
});
