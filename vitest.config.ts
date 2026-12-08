import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  test: {
    environment: 'node',
    include: [
      'tests/**/*.test.ts',
      'tests/**/*.test.tsx',
      'clients/player/src/**/*.test.ts',
      'clients/player/src/**/*.test.tsx',
    ],
    exclude: ['tests/next/**', 'node_modules/**', 'dist/**'],
  },
});
