import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 3000, host: true },
  preview: { port: 3000, host: true },
  build: { chunkSizeWarningLimit: 1000 }, // exceljs is lazy-loaded only when exporting
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
