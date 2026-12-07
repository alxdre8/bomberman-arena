/** Fonction appelée à chaque émission d'un événement. */
export type EventHandler<T> = (payload: T) => void;

/** Arguments de `emit` : aucun pour un événement sans donnée (`void`). */
type EmitArgs<T> = [T] extends [void] ? [] : [T];

/**
 * Bus d'événements typé (patron Publish/Subscribe).
 *
 * C'est le seul point de contact entre les couches du client : le réseau, le
 * modèle, les entrées et les vues ne se connaissent pas entre elles, elles
 * publient et écoutent des événements sur ce bus.
 *
 * @typeParam Events Table « nom d'événement → type de la donnée transportée ».
 */
export class EventBus<Events extends object> {
  private readonly handlers = new Map<keyof Events, Set<EventHandler<never>>>();

  /**
   * Abonne un écouteur à un événement.
   *
   * @returns Une fonction qui désabonne l'écouteur.
   */
  on<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): () => void {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler as EventHandler<never>);
    return () => this.off(event, handler);
  }

  /** Désabonne un écouteur. */
  off<K extends keyof Events>(event: K, handler: EventHandler<Events[K]>): void {
    this.handlers.get(event)?.delete(handler as EventHandler<never>);
  }

  /**
   * Publie un événement vers tous ses écouteurs, dans l'ordre d'abonnement.
   * Une erreur dans un écouteur est journalisée sans empêcher les suivants.
   */
  emit<K extends keyof Events>(event: K, ...args: EmitArgs<Events[K]>): void {
    const set = this.handlers.get(event);
    if (!set) return;
    for (const handler of [...set]) {
      try {
        (handler as EventHandler<Events[K] | undefined>)(args[0]);
      } catch (error) {
        console.error(`[EventBus] Erreur dans un écouteur de "${String(event)}" :`, error);
      }
    }
  }

  /** Nombre d'écouteurs d'un événement (utile pour les tests). */
  listenerCount(event: keyof Events): number {
    return this.handlers.get(event)?.size ?? 0;
  }

  /** Retire tous les écouteurs (fin de session). */
  clear(): void {
    this.handlers.clear();
  }
}
