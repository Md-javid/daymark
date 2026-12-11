import { Readable } from 'node:stream';
import { defineConfig, loadEnv } from 'vite';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import netlify from '@netlify/vite-plugin';

/**
 * Local dev only. The Netlify emulator rebuilds each function on every request (about 10 s here),
 * so /api/* is served straight from the same handler file instead, loaded once and hot-reloaded.
 * Production is unaffected: Netlify runs netlify/functions/api.mts itself.
 */
function fastApi(): Plugin {
  return {
    name: 'daymark-fast-api',
    apply: 'serve',
    configureServer(server) {
      for (const [k, v] of Object.entries(loadEnv('development', process.cwd(), ''))) process.env[k] ??= v;
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next();
        try {
          const mod = await server.ssrLoadModule('/netlify/functions/api.mts');
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const body = chunks.length ? Buffer.concat(chunks) : undefined;
          const request = new Request('http://localhost' + req.url, {
            method: req.method,
            headers: req.headers as Record<string, string>,
            body: body && req.method !== 'GET' && req.method !== 'HEAD' ? body : undefined,
          });
          const response: Response = await mod.default(request);
          res.statusCode = response.status;
          response.headers.forEach((v, k) => res.setHeader(k, v));
          if (response.body) Readable.fromWeb(response.body as never).pipe(res);
          else res.end();
        } catch (e) {
          server.ssrFixStacktrace(e as Error);
          console.error(e);
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: 'Local API failed. See the terminal.' }));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), fastApi(), netlify({ edgeFunctions: { enabled: false } })],
  server: { port: 5180, strictPort: true },
  build: { target: 'es2022' },
});
