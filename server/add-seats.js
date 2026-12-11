import { BookingError } from './bookings.js';

export async function addEventSeats(pool, eventId, seats) {
  const { rows: [event] } = await pool.query(`
    UPDATE events SET seats_available = seats_available + $2
    WHERE id = $1
    RETURNING id, seats_available AS "seatsAvailable"
  `, [eventId, seats]);
  if (!event) throw new BookingError(404, 'Event not found.');
  return event;
}
