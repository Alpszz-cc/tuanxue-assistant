import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

function deepSeekKeyGuard(key: string) {
  const guard = (middlewares: import('vite').ViteDevServer['middlewares']) => {
    middlewares.use((request, response, next) => {
      const incoming = request as unknown as { url?: string; headers: Record<string, string | undefined> };
      if (!incoming.url?.startsWith('/deepseek/')) return next();
      if (!key) {
        response.writeHead(503, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        response.end(JSON.stringify({ error: { message: '本地服务尚未配置 DEEPSEEK_API_KEY。' } }));
        return;
      }
      // Ignore any browser-supplied credentials; only the server environment is trusted.
      delete incoming.headers.authorization;
      delete incoming.headers.cookie;
      next();
    });
  };
  return {
    name: 'local-deepseek-key-guard',
    configureServer(server: import('vite').ViteDevServer) { guard(server.middlewares); },
    configurePreviewServer(server: import('vite').PreviewServer) { guard(server.middlewares); },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const proxy: Record<string, import('vite').ProxyOptions> = {
    '/deepseek': {
      target: 'https://api.deepseek.com',
      changeOrigin: true,
      secure: true,
      rewrite: (path) => path.replace(/^\/deepseek/, ''),
      configure: (server) => {
        server.on('proxyReq', (request) => {
          request.removeHeader('authorization');
          if (env.DEEPSEEK_API_KEY) request.setHeader('Authorization', `Bearer ${env.DEEPSEEK_API_KEY}`);
        });
      },
    },
  };
  if (env.HERMES_API_BASE) proxy['/hermes'] = {
    target: env.HERMES_API_BASE,
    changeOrigin: true,
    rewrite: (path) => path.replace(/^\/hermes/, ''),
    configure: (server) => {
      server.on('proxyReq', (request) => {
        request.removeHeader('authorization');
        if (env.HERMES_API_KEY) request.setHeader('Authorization', `Bearer ${env.HERMES_API_KEY}`);
      });
    },
  };
  return {
    base: './',
    plugins: [react(), deepSeekKeyGuard(env.DEEPSEEK_API_KEY ?? '')],
    server: { host: '127.0.0.1', proxy },
    preview: { host: '127.0.0.1', proxy },
    // Only the model id is exposed to browser code; API credentials stay in Node.
    define: { __HERMES_MODEL__: JSON.stringify(env.HERMES_MODEL || 'tuanxue') },
  };
});
