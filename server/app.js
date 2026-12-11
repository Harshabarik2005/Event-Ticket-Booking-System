import express from 'express';
import { createAuthRouter } from './auth.js';
import { requireSession } from './sessions.js';

export function createApp(pool) {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', createAuthRouter(pool));
  app.get('/api/events', requireSession(pool), async (req, res) => {
    const { rows } = await pool.query(`
      SELECT id, name, starts_at AS "startsAt" FROM events
      WHERE starts_at > now() ORDER BY starts_at, id
    `);
    res.json(rows);
  });
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Send a valid JSON request.' });
    }
    console.error(error.message);
    res.status(500).json({ error: 'Something went wrong. Try again.' });
  });
  return app;
}
