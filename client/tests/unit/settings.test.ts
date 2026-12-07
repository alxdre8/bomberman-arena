import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SERVER_URL,
  defaultPlayerName,
  loadSettings,
  normalizeServerUrl,
  sanitizePlayerName,
  saveSettings,
  type KeyValueStorage,
} from '../../src/renderer/src/app/settings';

function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
  };
}

describe('settings', () => {
  it('nettoie le nom du joueur', () => {
    expect(sanitizePlayerName('  Alice   Martin ')).toBe('Alice Martin');
    expect(sanitizePlayerName('   ')).toBeNull();
    expect(sanitizePlayerName('x'.repeat(40))).toHaveLength(16);
  });

  it('normalise l’adresse du serveur', () => {
    expect(normalizeServerUrl('192.168.1.10:3000')).toBe('http://192.168.1.10:3000');
    expect(normalizeServerUrl('https://jeu.example.com/chemin')).toBe('https://jeu.example.com');
    expect(normalizeServerUrl('ftp://serveur')).toBeNull();
    expect(normalizeServerUrl('')).toBeNull();
  });

  it('génère un nom par défaut', () => {
    expect(defaultPlayerName(() => 0)).toBe('Joueur-1000');
  });

  it('fournit des valeurs par défaut et les mémorise', () => {
    const storage = memoryStorage();
    const first = loadSettings(storage);

    expect(first.serverUrl).toBe(DEFAULT_SERVER_URL);
    expect(loadSettings(storage)).toEqual(first);
  });

  it('relit les préférences enregistrées', () => {
    const storage = memoryStorage();
    saveSettings({ playerName: 'Alice', serverUrl: 'http://10.0.0.2:3000' }, storage);

    expect(loadSettings(storage)).toEqual({
      playerName: 'Alice',
      serverUrl: 'http://10.0.0.2:3000',
    });
  });

  it('résiste à des données corrompues', () => {
    const storage = memoryStorage({ 'bomberman-arena:settings': '{pas du json' });

    expect(loadSettings(storage).serverUrl).toBe(DEFAULT_SERVER_URL);
  });
});
