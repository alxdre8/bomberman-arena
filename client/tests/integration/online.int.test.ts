import { afterEach, describe, expect, it } from 'vitest';
import { createAppBus, type AppBus } from '../../src/renderer/src/core/events';
import { GameStore } from '../../src/renderer/src/model/GameStore';
import { SocketGameClient } from '../../src/renderer/src/network/SocketGameClient';

/**
 * Scénario de bout en bout contre un vrai serveur de jeu.
 *
 * Nécessite un serveur lancé (`npm run dev` dans backend/) ; l'adresse se
 * règle avec la variable SERVER_URL. Le test est ignoré si elle est absente.
 */
const SERVER_URL = process.env.SERVER_URL;

interface TestClient {
  bus: AppBus;
  store: GameStore;
  client: SocketGameClient;
}

function createClient(name: string): TestClient {
  const bus = createAppBus();
  const store = new GameStore(bus);
  const client = new SocketGameClient(bus, SERVER_URL as string);
  client.connect(name);
  return { bus, store, client };
}

/** Attend qu'une condition sur le modèle devienne vraie. */
async function waitFor(condition: () => boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error('Délai dépassé');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

describe.skipIf(!SERVER_URL)('Client ↔ serveur réel', () => {
  const clients: TestClient[] = [];

  afterEach(() => {
    for (const { client, store, bus } of clients.splice(0)) {
      client.dispose();
      store.dispose();
      bus.clear();
    }
  });

  it('joue une partie complète à deux', async () => {
    const alice = createClient('Alice');
    clients.push(alice);
    await waitFor(() => alice.store.phase === 'lobby');
    const bob = createClient('Bob');
    clients.push(bob);
    await waitFor(() => alice.store.lobby?.playerNames.length === 2);

    // Salle d'attente : les deux joueurs se déclarent prêts.
    alice.bus.emit('intent:ready');
    bob.bus.emit('intent:ready');
    await waitFor(() => alice.store.phase === 'running' && bob.store.phase === 'running');

    const grid = alice.store.grid;
    expect(grid?.width).toBeGreaterThan(0);
    expect(alice.store.players.size).toBe(2);
    const start = alice.store.localPlayer?.position;
    expect(start).toEqual({ x: 1, y: 1 });

    // Déplacement : Bob voit Alice bouger.
    alice.bus.emit('intent:move', { direction: 'right' });
    const aliceId = alice.store.localPlayerId as string;
    await waitFor(() => bob.store.players.get(aliceId)?.position.x === 2);

    // Bombe : visible par les deux, puis explosion.
    alice.bus.emit('intent:plant-bomb');
    await waitFor(() => bob.store.bombs.size === 1);
    await waitFor(() => alice.store.explosions.length > 0 || alice.store.bombs.size === 0, 5000);
    expect(alice.store.bombs.size).toBe(0);
  }, 15000);
});
