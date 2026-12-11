import pg from 'pg';
import { createApp } from './app.js';
import { migrate } from './database.js';

if (!process.env.DATABASE_URL) {
  throw new Error('Set DATABASE_URL in .env before starting the API.');
}

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
await migrate(pool);
const port = Number(process.env.API_PORT || 3001);
const server = createApp(pool).listen(port, '127.0.0.1', () => {
  console.log('API listening at http://127.0.0.1:' + port);
});

function stop() {
  server.close(() => pool.end());
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
