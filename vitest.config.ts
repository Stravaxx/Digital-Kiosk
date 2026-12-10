import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: [
      {
        find: /^react(\/.*)?$/,
        replacement: `${path.resolve(__dirname, 'node_modules/react')}$1`,
      },
      {
        find: /^react-dom(\/.*)?$/,
        replacement: `${path.resolve(__dirname, 'node_modules/react-dom')}$1`,
      },
      {
        find: 'lucide-react',
        replacement: path.resolve(__dirname, 'node_modules/lucide-react'),
      },
      { find: '@', replacement: path.resolve(__dirname, 'src') },
    ],
  },
  test: {
    environment: 'node',
    server: {
      deps: {
        inline: ['lucide-react', 'react', 'react-router', 'react-router-dom'],
      },
    },
    include: [
      'tests/**/*.test.ts',
      'tests/**/*.test.tsx',
      'clients/player/src/**/*.test.ts',
      'clients/player/src/**/*.test.tsx',
    ],
    exclude: ['tests/next/**', 'node_modules/**', 'dist/**'],
  },
});
