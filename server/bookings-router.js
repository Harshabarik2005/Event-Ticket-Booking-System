import { Router } from 'express';
import { BookingError, cancelBooking, findUserBookings } from './bookings.js';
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
  router.use((error, req, res, next) => {
    if (error instanceof BookingError) return res.status(error.status).json({ error: error.message });
    next(error);
  });
  return router;
}
