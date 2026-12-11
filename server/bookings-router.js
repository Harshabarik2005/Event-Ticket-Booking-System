import { Router } from 'express';
import { findUserBookings } from './bookings.js';
import { requireSession } from './sessions.js';

export function createBookingsRouter(pool) {
  const router = Router();
  router.use(requireSession(pool));
  router.get('/me', async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await findUserBookings(pool, req.user.id));
  });
  return router;
}
