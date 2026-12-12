import { defineConfig } from 'vitest/config';
import { loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { handleStt } from './server/stt';

/**
 * Serves /api/stt from the dev (and preview) server, with SARVAM_API_KEY read from .env.local.
 * Only SARVAM_* variables are loaded here, and they are never exposed to the browser bundle.
 * On Vercel the same handler runs as api/stt.ts. The Docker image (static nginx) has no /api, so the
 * app falls back to Chrome speech there.
 */
function sarvamApi(): Plugin {
  let key: string | undefined;
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const middleware = async (req: any, res: any) => {
    try {
      const chunks: Uint8Array[] = [];
      for await (const c of req) chunks.push(c);
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers ?? {})) if (typeof v === 'string') headers[k] = v;
      const request = new Request(`http://localhost${req.originalUrl ?? '/api/stt'}`, {
        method: req.method,
        headers,
        body: req.method === 'POST' ? new Blob(chunks) : undefined,
      });
      const response = await handleStt(request, { apiKey: key });
      res.statusCode = response.status;
      response.headers.forEach((v: string, k: string) => res.setHeader(k, v));
      res.end(new Uint8Array(await response.arrayBuffer()));
    } catch {
      res.statusCode = 500;
      res.end('{"error":"server"}');
    }
  };
  return {
    name: 'boliqc-sarvam-api',
    configResolved(c) { key = loadEnv(c.mode, c.envDir || c.root, 'SARVAM_').SARVAM_API_KEY; },
    configureServer(server) { server.middlewares.use('/api/stt', middleware); },
    configurePreviewServer(server) { server.middlewares.use('/api/stt', middleware); },
  };
}

export default defineConfig({
  plugins: [react(), sarvamApi()],
  // the ONNX runtime (Silero speech detector) loads its own WebAssembly: Vite ships it as an asset
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  server: { port: 3000, host: true },
  preview: { port: 3000, host: true },
  build: { chunkSizeWarningLimit: 1000 }, // exceljs is lazy-loaded only when exporting
  test: { environment: 'node', include: ['src/**/*.test.ts', 'server/**/*.test.ts'] },
});
