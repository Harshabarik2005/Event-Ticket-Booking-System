import express from 'express';
import { createAuthRouter } from './auth.js';
import { createEventsRouter } from './events.js';
import { createBookingsRouter } from './bookings-router.js';
import { ActionError } from './action-error.js';

export function createApp(pool, authLimits) {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', createAuthRouter(pool, authLimits));
  app.use('/api/events', createEventsRouter(pool));
  app.use('/api/bookings', createBookingsRouter(pool));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof ActionError) return res.status(error.status).json({ error: error.message });
    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Send a valid JSON request.' });
    }
    console.error(error.message);
    res.status(500).json({ error: 'Something went wrong. Try again.' });
  });
  return app;
}
