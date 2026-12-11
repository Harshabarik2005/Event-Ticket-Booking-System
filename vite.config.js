import { defineConfig, loadEnv } from 'vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const { API_PORT = '3001' } = loadEnv(mode, process.cwd(), 'API_');
  return {
    plugins: [tailwindcss()],
    esbuild: { jsx: 'automatic' },
    optimizeDeps: { include: ['react/jsx-dev-runtime'] },
    server: {
      proxy: { '/api': `http://127.0.0.1:${API_PORT}` },
    },
  };
});
