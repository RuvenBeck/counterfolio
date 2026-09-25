import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': resolve('src') } },
  test: {
    // Node by default, which is what the database, connector and provider suites need.
    // Component suites opt into jsdom with a `@vitest-environment jsdom` docblock.
    environment: 'node',
    coverage: { reporter: ['text', 'html'] }
  }
});
