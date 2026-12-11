import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createServer } from 'vite';
import { createApp } from '../../server/app.js';
import { migrate } from '../../server/database.js';
import { createTestDatabase } from './database.js';

export default async function startBrowserServer(config) {
  if (existsSync('.env')) process.loadEnvFile('.env');
  const { pool, close } = await createTestDatabase();
  let api;
  let web;

  async function stop() {
    try {
      await web?.close();
    } finally {
      try {
        if (api?.listening) {
          await new Promise((resolve, reject) => {
            api.close(error => error ? reject(error) : resolve());
            api.closeAllConnections();
          });
        }
      } finally {
        await close();
      }
    }
  }

  try {
    await migrate(pool);
    api = createApp(pool).listen(0, '127.0.0.1');
    await once(api, 'listening');
    const url = new URL(config.projects[0].use.baseURL);
    web = await createServer({
      logLevel: 'error',
      server: {
        host: url.hostname,
        port: Number(url.port),
        strictPort: true,
        hmr: false,
        watch: null,
        proxy: { '/api': `http://127.0.0.1:${api.address().port}` },
      },
    });
    await web.listen();
    return stop;
  } catch (error) {
    await stop();
    throw error;
  }
}
