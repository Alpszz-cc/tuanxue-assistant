import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'HERMES_');
  const proxy: Record<string, import('vite').ProxyOptions> = {};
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
    plugins: [react()],
    server: { host: '127.0.0.1', proxy },
    preview: { host: '127.0.0.1', proxy },
    // Only the model id is exposed to browser code; API credentials stay in Node.
    define: { __HERMES_MODEL__: JSON.stringify(env.HERMES_MODEL || 'tuanxue') },
  };
});
