import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createAppBus, type AppBus } from '../../src/renderer/src/core/events';
import { KeyboardInput, MOVE_REPEAT_MS } from '../../src/renderer/src/input/KeyboardInput';

describe('KeyboardInput', () => {
  let bus: AppBus;
  let input: KeyboardInput;
  let moves: string[];
  let bombs: number;

  beforeEach(() => {
    bus = createAppBus();
    input = new KeyboardInput(bus);
    moves = [];
    bombs = 0;
    bus.on('intent:move', ({ direction }) => moves.push(direction));
    bus.on('intent:plant-bomb', () => {
      bombs += 1;
    });
  });

  it.each([
    ['z', 'up'],
    ['W', 'up'],
    ['ArrowDown', 'down'],
    ['q', 'left'],
    ['a', 'left'],
    ['d', 'right'],
  ])('traduit la touche %s en déplacement %s', (key, direction) => {
    expect(input.handleKeyDown(key, 0)).toBe(true);
    expect(moves).toEqual([direction]);
  });

  it('pose une bombe avec Espace, une seule fois par appui', () => {
    input.handleKeyDown(' ', 0);
    input.handleKeyDown(' ', 10, true);

    expect(bombs).toBe(1);
  });

  it('ignore les touches sans rôle dans le jeu', () => {
    expect(input.handleKeyDown('x', 0)).toBe(false);
    expect(moves).toEqual([]);
  });

  it('répète le déplacement tant que la touche est maintenue', () => {
    input.handleKeyDown('d', 0);
    input.tick(MOVE_REPEAT_MS - 1);
    input.tick(MOVE_REPEAT_MS);
    input.handleKeyUp('d');
    input.tick(MOVE_REPEAT_MS * 3);

    expect(moves).toEqual(['right', 'right']);
  });

  it('suit la dernière direction enfoncée', () => {
    input.handleKeyDown('d', 0);
    input.handleKeyDown('s', 10);
    input.tick(10 + MOVE_REPEAT_MS);
    input.handleKeyUp('s');
    input.tick(10 + MOVE_REPEAT_MS * 2);

    expect(moves).toEqual(['right', 'down', 'down', 'right']);
  });

  it('n’envoie rien quand il est désactivé', () => {
    input.setEnabled(false);

    expect(input.handleKeyDown('d', 0)).toBe(false);
    input.handleKeyDown(' ', 0);
    input.tick(1000);

    expect(moves).toEqual([]);
    expect(bombs).toBe(0);
  });

  it('se branche sur une cible DOM et s’en débranche', () => {
    const listeners = new Map<string, (event: unknown) => void>();
    const target = {
      addEventListener: vi.fn((type: string, listener: (event: unknown) => void) =>
        listeners.set(type, listener),
      ),
      removeEventListener: vi.fn((type: string) => listeners.delete(type)),
    };
    input.attach(target as unknown as Window);

    const event = { key: 'z', repeat: false, preventDefault: vi.fn(), stopPropagation: vi.fn() };
    listeners.get('keydown')?.(event);
    expect(moves).toEqual(['up']);
    expect(event.preventDefault).toHaveBeenCalled();

    input.dispose();
    expect(listeners.size).toBe(0);
  });
});
