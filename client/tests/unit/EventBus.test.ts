import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../../src/renderer/src/core/EventBus';

interface TestEvents {
  ping: { value: number };
  tick: void;
}

describe('EventBus', () => {
  it('transmet la donnée à tous les écouteurs, dans l’ordre d’abonnement', () => {
    const bus = new EventBus<TestEvents>();
    const calls: string[] = [];
    bus.on('ping', ({ value }) => calls.push(`a${value}`));
    bus.on('ping', ({ value }) => calls.push(`b${value}`));

    bus.emit('ping', { value: 1 });

    expect(calls).toEqual(['a1', 'b1']);
  });

  it('accepte les événements sans donnée', () => {
    const bus = new EventBus<TestEvents>();
    const handler = vi.fn();
    bus.on('tick', handler);

    bus.emit('tick');

    expect(handler).toHaveBeenCalledOnce();
  });

  it('cesse d’appeler un écouteur désabonné', () => {
    const bus = new EventBus<TestEvents>();
    const handler = vi.fn();
    const unsubscribe = bus.on('ping', handler);

    unsubscribe();
    bus.emit('ping', { value: 2 });

    expect(handler).not.toHaveBeenCalled();
    expect(bus.listenerCount('ping')).toBe(0);
  });

  it('isole les erreurs d’un écouteur des autres', () => {
    const bus = new EventBus<TestEvents>();
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const after = vi.fn();
    bus.on('ping', () => {
      throw new Error('boum');
    });
    bus.on('ping', after);

    bus.emit('ping', { value: 3 });

    expect(after).toHaveBeenCalledWith({ value: 3 });
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it('clear retire tous les écouteurs', () => {
    const bus = new EventBus<TestEvents>();
    const handler = vi.fn();
    bus.on('ping', handler);
    bus.on('tick', handler);

    bus.clear();
    bus.emit('ping', { value: 4 });
    bus.emit('tick');

    expect(handler).not.toHaveBeenCalled();
  });
});
