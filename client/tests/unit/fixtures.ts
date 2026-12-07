import type { GameStatePayload, PlayerState } from '../../src/renderer/src/protocol/types';

/** Joueur de test. */
export function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    id: 'p1',
    name: 'Alice',
    position: { x: 1, y: 1 },
    alive: true,
    maxBombs: 1,
    bombRange: 2,
    speed: 0,
    ...overrides,
  };
}

/** État de partie minimal : grille 5x5 bordée de murs, deux joueurs. */
export function makeGameState(overrides: Partial<GameStatePayload> = {}): GameStatePayload {
  const tiles = Array.from({ length: 5 }, (_, y) =>
    Array.from({ length: 5 }, (_, x) =>
      x === 0 || y === 0 || x === 4 || y === 4 ? 'indestructible_wall' : 'empty',
    ),
  ) as GameStatePayload['grid']['tiles'];
  tiles[1][3] = 'destructible_wall';
  tiles[3][1] = 'bonus';

  return {
    status: 'running',
    grid: { width: 5, height: 5, tiles },
    players: [
      makePlayer(),
      makePlayer({ id: 'p2', name: 'Bob', position: { x: 3, y: 3 } }),
    ],
    bombs: [],
    powerUps: [{ position: { x: 1, y: 3 }, kind: 'increase_range' }],
    winnerId: null,
    ...overrides,
  };
}
