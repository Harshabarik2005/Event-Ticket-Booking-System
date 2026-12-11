import { inTransaction } from './database.js';

export async function findUserBookings(pool, userId) {
  const { rows } = await pool.query(`
    SELECT b.id, b.event_id AS "eventId", e.name AS "eventName", e.starts_at AS "startsAt",
      b.booked_at AS "bookedAt", b.tickets, b.status,
      (b.total_price_minor * 0.01)::numeric(20, 2)::text AS "totalPrice",
      (b.status = 'confirmed' AND e.starts_at > statement_timestamp()) AS "canCancel"
    FROM bookings AS b
    JOIN events AS e ON e.id = b.event_id
    WHERE b.user_id = $1
    ORDER BY b.booked_at DESC, b.id DESC
  `, [userId]);
  return rows;
}

export async function cancelBooking(pool, bookingId, userId) {
  return inTransaction(pool, async client => {
    const { rows: [owned] } = await client.query(
      'SELECT event_id FROM bookings WHERE id = $1 AND user_id = $2', [bookingId, userId],
    );
    if (!owned) throw new BookingError(404, 'Booking not found.');
    await lockEventInventory(client, owned.event_id);
    const { rows: [{ started }] } = await client.query(
      'SELECT starts_at <= clock_timestamp() AS started FROM events WHERE id = $1', [owned.event_id],
    );
    if (started) throw new BookingError(409, 'This event has already started.');

    const { rows: [cancelled] } = await client.query(`
      UPDATE bookings SET status = 'cancelled'
      WHERE id = $1 AND user_id = $2 AND status = 'confirmed'
      RETURNING id, status, tickets
    `, [bookingId, userId]);
    if (!cancelled) throw new BookingError(409, 'This booking has already been cancelled.');
    await client.query(
      'UPDATE events SET seats_available = seats_available + $2 WHERE id = $1', [owned.event_id, cancelled.tickets],
    );
    return { id: cancelled.id, status: cancelled.status };
  });
}

export class BookingError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function lockEventInventory(client, eventId) {
  const { rows: [event] } = await client.query(
    'SELECT ticket_price_minor, seats_available FROM events WHERE id = $1 FOR UPDATE', [eventId],
  );
  return event;
}

export async function bookTickets(pool, eventId, userId, tickets) {
  if (!Number.isInteger(tickets) || tickets < 1 || tickets > 2147483647) {
    throw new BookingError(400, 'Tickets must be a whole number from 1 to 2,147,483,647.');
  }

  return inTransaction(pool, async client => {
    const event = await lockEventInventory(client, eventId);
    if (!event) throw new BookingError(404, 'Event not found.');
    const { rows: [{ started }] } = await client.query(
      'SELECT starts_at <= clock_timestamp() AS started FROM events WHERE id = $1', [eventId],
    );
    if (started) throw new BookingError(409, 'This event has already started.');
    if (event.seats_available === null || event.ticket_price_minor === null) {
      throw new BookingError(409, 'Ticket booking is unavailable for this event.');
    }
    if (event.seats_available < tickets) throw new BookingError(409, 'Not enough seats are available.');

    const { rows: [inventory] } = await client.query(
      'UPDATE events SET seats_available = seats_available - $2 WHERE id = $1 RETURNING seats_available',
      [eventId, tickets],
    );
    const { rows: [booking] } = await client.query(`
      INSERT INTO bookings (event_id, user_id, tickets, unit_price_minor)
      VALUES ($1, $2, $3, $4)
      RETURNING id, user_id AS "userId", event_id AS "eventId", tickets, status,
        booked_at AS "bookedAt", (total_price_minor * 0.01)::numeric(20, 2)::text AS "totalPrice"
    `, [eventId, userId, tickets, event.ticket_price_minor]);
    return { ...booking, seatsAvailable: inventory.seats_available };
  });
}
