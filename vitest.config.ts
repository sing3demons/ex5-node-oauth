import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    // Use pure JS bcrypt in test to avoid native build hassles
    alias: {
      bcrypt: 'bcryptjs'
    }
  },
  test: {
    globals: true,
    environment: 'node',
    setupFiles: ['./tests/setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html', 'lcov'],
      exclude: [
        '**/node_modules/**',
        '**/dist/**',
        '**/tests/**',
        '**/coverage/**',
        '**/*.config.*',
        '**/scripts/**'
      ],
      include: ['src/**/*.ts'],
      all: true,
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80
      }
    }
  }
});
