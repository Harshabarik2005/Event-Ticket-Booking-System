export class BookingError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function bookTickets(pool, eventId, userId, tickets) {
  if (!Number.isInteger(tickets) || tickets < 1 || tickets > 2147483647) {
    throw new BookingError(400, 'Tickets must be a whole number from 1 to 2,147,483,647.');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    const { rows: [event] } = await client.query(
      'SELECT ticket_price_minor, seats_available FROM events WHERE id = $1 FOR UPDATE', [eventId],
    );
    if (!event) throw new BookingError(404, 'Event not found.');
    const { rows: [{ started }] } = await client.query(
      'SELECT starts_at <= clock_timestamp() AS started FROM events WHERE id = $1', [eventId],
    );
    if (started) throw new BookingError(409, 'This event has already started.');
    if (event.seats_available === null || event.ticket_price_minor === null) {
      throw new BookingError(409, 'Ticket booking is unavailable for this event.');
    }
    if (event.seats_available < tickets) {
      throw new BookingError(409, 'Not enough seats are available.');
    }
    const { rows: [inventory] } = await client.query(
      'UPDATE events SET seats_available = seats_available - $2 WHERE id = $1 RETURNING seats_available',
      [eventId, tickets],
    );
    const { rows: [booking] } = await client.query(`
      INSERT INTO bookings (event_id, user_id, tickets, unit_price_minor)
      VALUES ($1, $2, $3, $4)
      RETURNING id, user_id AS "userId", event_id AS "eventId", tickets, status,
        booked_at AS "bookedAt", (total_price_minor::numeric / 100)::numeric(20, 2)::text AS "totalPrice"
    `, [eventId, userId, tickets, event.ticket_price_minor]);
    await client.query('COMMIT');
    return { ...booking, seatsAvailable: inventory.seats_available };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
