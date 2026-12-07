/** Préférences du joueur, conservées entre deux lancements. */
export interface Settings {
  playerName: string;
  serverUrl: string;
}

/** Stockage clé/valeur minimal (`localStorage` en production). */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const STORAGE_KEY = 'bomberman-arena:settings';
export const MAX_NAME_LENGTH = 16;

/** Adresse du serveur par défaut (surchargée par `VITE_SERVER_URL` au build). */
export const DEFAULT_SERVER_URL: string =
  (import.meta.env?.VITE_SERVER_URL as string | undefined) ?? 'http://localhost:3000';

/** Nom par défaut, avec un suffixe pour distinguer deux joueurs. */
export function defaultPlayerName(random: () => number = Math.random): string {
  return `Joueur-${Math.floor(random() * 9000 + 1000)}`;
}

/** Nettoie un nom saisi (espaces, longueur) ; `null` s'il est vide. */
export function sanitizePlayerName(raw: string): string | null {
  const name = raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH);
  return name.length > 0 ? name : null;
}

/** Valide une adresse de serveur http(s) ; renvoie sa forme normalisée ou `null`. */
export function normalizeServerUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const withScheme = /^[a-z]+:\/\//i.test(value) ? value : `http://${value}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.origin;
  } catch {
    return null;
  }
}

/**
 * Nom par défaut de cette instance du client. Il n'est pas enregistré : deux
 * clients lancés sur le même poste (qui partagent le stockage) auront ainsi
 * deux noms différents tant que le joueur n'en choisit pas un.
 */
const instanceDefaultName = defaultPlayerName();

/** Lit les préférences (valeurs par défaut si absentes ou illisibles). */
export function loadSettings(storage: KeyValueStorage | null = safeLocalStorage()): Settings {
  const fallback: Settings = { playerName: instanceDefaultName, serverUrl: DEFAULT_SERVER_URL };
  const raw = storage?.getItem(STORAGE_KEY);
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      playerName: sanitizePlayerName(parsed.playerName ?? '') ?? fallback.playerName,
      serverUrl: normalizeServerUrl(parsed.serverUrl ?? '') ?? fallback.serverUrl,
    };
  } catch {
    return fallback;
  }
}

/** Enregistre les préférences. */
export function saveSettings(
  settings: Settings,
  storage: KeyValueStorage | null = safeLocalStorage(),
): void {
  storage?.setItem(STORAGE_KEY, JSON.stringify(settings));
}

function safeLocalStorage(): KeyValueStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
