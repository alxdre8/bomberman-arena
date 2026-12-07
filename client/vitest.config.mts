import { defineConfig } from 'vitest/config';

/**
 * Tests du client : logique pure (bus, modèle, entrées, réseau, mock),
 * exécutée sous Node sans navigateur ni PixiJS.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      include: ['src/renderer/src/**/*.ts'],
      exclude: ['src/renderer/src/**/*.d.ts'],
    },
  },
});
