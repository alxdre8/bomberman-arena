import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppBus, type AppBus } from '../../src/renderer/src/core/events';
import { EXPLOSION_DISPLAY_MS, GameStore } from '../../src/renderer/src/model/GameStore';
import { describeEnd } from '../../src/renderer/src/ui/EndScreenView';
import { makeGameState, makePlayer } from './fixtures';

describe('GameStore', () => {
  let bus: AppBus;
  let now: number;
  let store: GameStore;

  beforeEach(() => {
    bus = createAppBus();
    now = 1000;
    store = new GameStore(bus, () => now);
  });

  it('passe en salle d’attente à l’arrivée dans un lobby', () => {
    bus.emit('net:room-joined', {
      lobbyId: 'l1',
      playerId: 'p1',
      playerNames: ['Alice'],
      minPlayers: 2,
      maxPlayers: 4,
    });

    expect(store.phase).toBe('lobby');
    expect(store.localPlayerId).toBe('p1');
    expect(store.lobby?.readyPlayerNames).toEqual([]);
  });

  it('repère le joueur local même si un autre porte le même nom', () => {
    bus.emit('net:room-joined', {
      lobbyId: 'l1',
      playerId: 'p2',
      playerNames: ['Alice', 'Alice'],
      minPlayers: 2,
      maxPlayers: 4,
    });

    expect(store.isLocalLobbyEntry(0)).toBe(false);
    expect(store.isLocalLobbyEntry(1)).toBe(true);
  });

  it('met à jour la liste des joueurs prêts', () => {
    bus.emit('net:room-players', {
      lobbyId: 'l1',
      playerNames: ['Alice', 'Bob'],
      readyPlayerNames: ['Bob'],
      minPlayers: 2,
      maxPlayers: 4,
    });

    expect(store.lobby?.playerNames).toEqual(['Alice', 'Bob']);
    expect(store.lobby?.readyPlayerNames).toEqual(['Bob']);
  });

  it('charge l’état complet au démarrage de la partie', () => {
    bus.emit('net:game-start', makeGameState());

    expect(store.phase).toBe('running');
    expect(store.grid?.width).toBe(5);
    expect(store.players.size).toBe(2);
    expect(store.powerUps.get('1,3')?.kind).toBe('increase_range');
    expect(store.playerIndex('p2')).toBe(1);
  });

  it('publie store:changed après chaque mise à jour', () => {
    const changed = vi.fn();
    bus.on('store:changed', changed);

    bus.emit('net:game-start', makeGameState());
    bus.emit('net:position', { playerId: 'p1', position: { x: 2, y: 1 } });

    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('applique les déplacements validés par le serveur', () => {
    bus.emit('net:game-start', makeGameState());
    bus.emit('net:position', { playerId: 'p1', position: { x: 2, y: 1 } });

    expect(store.players.get('p1')?.position).toEqual({ x: 2, y: 1 });
  });

  it('ignore la position d’un joueur inconnu', () => {
    bus.emit('net:game-start', makeGameState());
    const changed = vi.fn();
    bus.on('store:changed', changed);

    bus.emit('net:position', { playerId: 'fantome', position: { x: 2, y: 1 } });

    expect(changed).not.toHaveBeenCalled();
  });

  it('remplace une bombe par une explosion temporaire', () => {
    bus.emit('net:game-start', makeGameState());
    bus.emit('net:bomb-planted', {
      bombId: 'b1',
      ownerId: 'p1',
      position: { x: 1, y: 1 },
      fuseMs: 3000,
      range: 2,
    });
    expect(store.bombs.get('b1')?.seenAt).toBe(1000);

    bus.emit('net:explosion', {
      bombId: 'b1',
      origin: { x: 1, y: 1 },
      affectedCells: [{ x: 1, y: 1 }, { x: 2, y: 1 }],
    });
    expect(store.bombs.size).toBe(0);
    expect(store.explosions).toHaveLength(1);

    now += EXPLOSION_DISPLAY_MS + 1;
    store.pruneExplosions();
    expect(store.explosions).toHaveLength(0);
  });

  it('conserve l’instant d’apparition d’une bombe lors d’une resynchronisation', () => {
    const bomb = { bombId: 'b1', ownerId: 'p1', position: { x: 1, y: 1 }, fuseMs: 3000, range: 2 };
    bus.emit('net:game-start', makeGameState());
    bus.emit('net:bomb-planted', bomb);

    now = 2500;
    bus.emit('net:game-state', makeGameState({ bombs: [bomb] }));

    expect(store.bombs.get('b1')?.seenAt).toBe(1000);
  });

  it('marque un joueur mort', () => {
    bus.emit('net:game-start', makeGameState());
    bus.emit('net:player-dead', { playerId: 'p2' });

    expect(store.players.get('p2')?.alive).toBe(false);
  });

  it('retire un bonus ramassé et met à jour le joueur', () => {
    bus.emit('net:game-start', makeGameState());
    const version = store.gridVersion;

    bus.emit('net:powerup-collected', {
      playerId: 'p1',
      kind: 'increase_range',
      position: { x: 1, y: 3 },
      player: makePlayer({ bombRange: 3, position: { x: 1, y: 3 } }),
    });

    expect(store.powerUps.size).toBe(0);
    expect(store.grid?.tiles[3][1]).toBe('empty');
    expect(store.gridVersion).toBe(version + 1);
    expect(store.players.get('p1')?.bombRange).toBe(3);
  });

  it('termine la partie et désigne le vainqueur', () => {
    bus.emit('net:room-joined', {
      lobbyId: 'l1',
      playerId: 'p1',
      playerNames: ['Alice', 'Bob'],
      minPlayers: 2,
      maxPlayers: 4,
    });
    bus.emit('net:game-start', makeGameState());
    bus.emit('net:game-end', { winnerId: 'p1' });

    expect(store.phase).toBe('finished');
    expect(describeEnd(store).outcome).toBe('victory');
  });

  it('décrit une défaite et un match nul', () => {
    bus.emit('net:room-joined', {
      lobbyId: 'l1',
      playerId: 'p1',
      playerNames: ['Alice', 'Bob'],
      minPlayers: 2,
      maxPlayers: 4,
    });
    bus.emit('net:game-start', makeGameState());

    bus.emit('net:game-end', { winnerId: 'p2' });
    expect(describeEnd(store)).toMatchObject({ outcome: 'defeat', subtitle: 'Bob remporte la partie.' });

    bus.emit('net:game-end', { winnerId: null });
    expect(describeEnd(store).outcome).toBe('draw');
  });

  it('retient les erreurs de connexion', () => {
    bus.emit('net:status', { status: 'error', message: 'Serveur injoignable' });
    expect(store.connection).toBe('error');
    expect(store.errorMessage).toBe('Serveur injoignable');

    bus.emit('net:status', { status: 'connected' });
    expect(store.errorMessage).toBeNull();
  });

  it('ne réagit plus après dispose', () => {
    store.dispose();
    bus.emit('net:game-start', makeGameState());
    expect(store.grid).toBeNull();
  });
});
