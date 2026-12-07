/**
 * Source des données de jeu, qu'elle soit le vrai serveur ou un faux.
 *
 * Une implémentation traduit les messages serveur en événements `net:*` sur
 * le bus et transmet les événements `intent:*` au serveur. Le reste du client
 * ne connaît que cette interface : on peut donc remplacer le réseau par un
 * mock (`MockGameClient`) sans toucher au rendu ni aux entrées.
 */
export interface GameClient {
  /** Se connecte et rejoint une salle d'attente sous ce nom. */
  connect(playerName: string): void;
  /** Quitte la salle et libère toutes les ressources. */
  dispose(): void;
}
