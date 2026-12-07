import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppBus, type AppBus } from '../../src/renderer/src/core/events';
import { GameStore } from '../../src/renderer/src/model/GameStore';
import {
  MOCK_BOT_ID,
  MOCK_LOCAL_ID,
  MockGameClient,
} from '../../src/renderer/src/network/MockGameClient';

describe('MockGameClient (mode hors ligne)', () => {
  let bus: AppBus;
  let store: GameStore;
  let client: MockGameClient;

  /** Démarre une partie simulée sans murs cassables ni bot mobile. */
  function startGame(options: { random?: () => number } = {}): void {
    client = new MockGameClient(bus, {
      random: options.random ?? (() => 0.99),
      botStepMs: 0,
      fuseMs: 1000,
      startDelayMs: 100,
      powerUpDropRate: 0,
    });
    client.connect('Alice');
    bus.emit('intent:ready');
    vi.advanceTimersByTime(100);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    bus = createAppBus();
    store = new GameStore(bus, () => Date.now());
  });

  afterEach(() => {
    client?.dispose();
    vi.useRealTimers();
  });

  it('simule une salle d’attente avec un bot déjà prêt', () => {
    client = new MockGameClient(bus);
    client.connect('Alice');

    expect(store.phase).toBe('lobby');
    expect(store.localPlayerId).toBe(MOCK_LOCAL_ID);
    expect(store.lobby?.readyPlayerNames).toEqual(['Bot Alpha']);
    // Le joueur local est le dernier arrivé, comme avec le vrai serveur.
    expect(store.isLocalLobbyEntry(1)).toBe(true);
    expect(store.isLocalLobbyEntry(0)).toBe(false);
  });

  it('lance la partie quand le joueur est prêt', () => {
    startGame();

    expect(store.phase).toBe('running');
    expect(store.grid?.width).toBe(13);
    expect(store.players.get(MOCK_LOCAL_ID)?.position).toEqual({ x: 1, y: 1 });
    expect(store.players.get(MOCK_BOT_ID)?.position).toEqual({ x: 11, y: 9 });
  });

  it('génère une grille bordée de murs indestructibles', () => {
    startGame({ random: () => 0 });
    const tiles = client.currentTiles;

    expect(tiles[0].every((tile) => tile === 'indestructible_wall')).toBe(true);
    expect(tiles[2][2]).toBe('indestructible_wall');
    // Les coins de départ restent dégagés même avec une densité maximale.
    expect(tiles[1][1]).toBe('empty');
    expect(tiles[1][2]).toBe('empty');
    expect(tiles[5][5]).toBe('destructible_wall');
  });

  it('accepte un déplacement libre et refuse un mur', () => {
    startGame();

    bus.emit('intent:move', { direction: 'up' });
    expect(store.players.get(MOCK_LOCAL_ID)?.position).toEqual({ x: 1, y: 1 });

    bus.emit('intent:move', { direction: 'right' });
    expect(store.players.get(MOCK_LOCAL_ID)?.position).toEqual({ x: 2, y: 1 });
  });

  it('limite la cadence des déplacements', () => {
    startGame();

    bus.emit('intent:move', { direction: 'right' });
    bus.emit('intent:move', { direction: 'right' });
    expect(store.players.get(MOCK_LOCAL_ID)?.position).toEqual({ x: 2, y: 1 });

    vi.advanceTimersByTime(200);
    bus.emit('intent:move', { direction: 'right' });
    expect(store.players.get(MOCK_LOCAL_ID)?.position).toEqual({ x: 3, y: 1 });
  });

  it('fait exploser une bombe et élimine le poseur resté dessus', () => {
    startGame();
    const ended = vi.fn();
    bus.on('net:game-end', ended);

    bus.emit('intent:plant-bomb');
    expect(store.bombs.size).toBe(1);

    vi.advanceTimersByTime(1000);
    expect(store.bombs.size).toBe(0);
    expect(store.explosions[0]?.cells).toContainEqual({ x: 1, y: 1 });
    expect(store.players.get(MOCK_LOCAL_ID)?.alive).toBe(false);
    expect(store.phase).toBe('finished');
    expect(ended).toHaveBeenCalledWith({ winnerId: MOCK_BOT_ID });
  });

  it('refuse une deuxième bombe au-delà de la limite du joueur', () => {
    startGame();

    bus.emit('intent:plant-bomb');
    vi.advanceTimersByTime(200);
    bus.emit('intent:move', { direction: 'right' });
    bus.emit('intent:plant-bomb');

    expect(store.bombs.size).toBe(1);
  });

  it('arrête tous ses minuteurs à la fermeture', () => {
    startGame();
    bus.emit('intent:plant-bomb');

    client.dispose();
    vi.advanceTimersByTime(5000);

    expect(store.players.get(MOCK_LOCAL_ID)?.alive).toBe(true);
  });
});
