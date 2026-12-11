import { Router } from 'express';
import { cancelBooking, findUserBookings } from './bookings.js';
import { isUuid } from './ids.js';
import { requireSession } from './sessions.js';

export function createBookingsRouter(pool) {
  const router = Router();
  router.use(requireSession(pool));
  router.get('/me', async (req, res) => {
    res.set('Cache-Control', 'no-store').json(await findUserBookings(pool, req.user.id));
  });
  router.post('/:id/cancel', async (req, res) => {
    if (!isUuid(req.params.id)) return res.status(404).json({ error: 'Booking not found.' });
    res.json(await cancelBooking(pool, req.params.id, req.user.id));
  });
  return router;
}
