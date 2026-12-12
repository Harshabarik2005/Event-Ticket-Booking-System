import { Router } from 'express';
import { requireAdmin, requireSession } from './sessions.js';
import { EventInputError, eventValues, priceInPaise } from './event-input.js';
import { upcomingQuery } from './event-search.js';
import { bookTickets } from './bookings.js';
import { inTransaction } from './database.js';
import { isUuid } from './ids.js';
import { addEventSeats, lockEventInventory } from './event-inventory.js';
import { ActionError } from './action-error.js';

const eventColumns = `
  id, revision, code, name, venue, category, starts_at AS "startsAt",
  ticket_price_minor::float / 100 AS "ticketPrice", seats_available AS "seatsAvailable"
`;

const missingEvent = { error: 'Event not found.' };

function requireEventId(req, res, next) {
  if (isUuid(req.params.id)) return next();
  res.status(404).json(missingEvent);
}

async function findUpcoming(pool, filters = {}) {
  const { where, values } = upcomingQuery(filters);
  const { rows } = await pool.query(`
    SELECT ${eventColumns} FROM events WHERE ${where} ORDER BY starts_at, id
  `, values);
  return rows;
}

export function createEventsRouter(pool) {
  const router = Router();
  router.use(requireSession(pool));

  router.get('/', async (req, res) => {
    res.json(await findUpcoming(pool));
  });

  router.get('/search', async (req, res) => {
    res.json(await findUpcoming(pool, req.query));
  });

  router.post('/', requireAdmin, async (req, res) => {
    const { rows: [event] } = await pool.query(`
      INSERT INTO events (code, name, venue, category, starts_at, ticket_price_minor, seats_available)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING ${eventColumns}
    `, eventValues(req.body));
    res.status(201).json(event);
  });

  router.post('/:id/book', requireEventId, async (req, res) => {
    const quote = req.body?.expectedTicketPrice;
    const expectedUnitPriceMinor = quote === undefined
      ? undefined
      : priceInPaise(quote, 'Expected ticket price');

    const booking = await bookTickets(pool, req.params.id, req.user.id, req.body?.tickets, {
      requestId: req.body?.requestId, expectedUnitPriceMinor,
    });
    res.status(201).json(booking);
  });

  router.post('/:id/add-seats', requireAdmin, requireEventId, async (req, res) => {
    res.json(await addEventSeats(pool, req.params.id, req.user.id, req.body?.seats, req.body?.requestId));
  });

  router.put('/:id', requireAdmin, requireEventId, async (req, res) => {
    const { id } = req.params;
    const fields = eventValues(req.body);
    const event = await inTransaction(pool, async client => {
      const inventory = await lockEventInventory(client, id);
      if (!inventory) return null;
      if (req.body.revision !== inventory.revision) {
        throw new ActionError(409, 'Event details changed or the revision is missing. Refresh and reopen the editor.');
      }
      if (inventory.seats_available !== req.body.seatsAvailable) {
        const { rows: [{ hasBookings }] } = await client.query(
          'SELECT EXISTS (SELECT 1 FROM bookings WHERE event_id = $1) AS "hasBookings"', [id],
        );
        if (hasBookings) {
          throw new ActionError(409, 'Available seats cannot be changed here once the event has bookings.');
        }
        if (req.body.expectedSeatsAvailable !== inventory.seats_available) {
          throw new ActionError(
            409,
            'Available seats have changed or were not confirmed. Reload the dashboard and reopen the editor.',
          );
        }
      }
      const { rows: [updated] } = await client.query(`
        UPDATE events SET revision = revision + 1, code = $1, name = $2, venue = $3, category = $4,
          starts_at = $5, ticket_price_minor = $6, seats_available = $7
        WHERE id = $8 RETURNING ${eventColumns}
      `, [...fields, id]);
      return updated;
    });
    if (!event) return res.status(404).json(missingEvent);
    res.json(event);
  });

  router.delete('/:id', requireAdmin, requireEventId, async (req, res) => {
    const { rowCount } = await pool.query('DELETE FROM events WHERE id = $1', [req.params.id]);
    if (!rowCount) return res.status(404).json(missingEvent);
    res.status(204).end();
  });

  router.use((error, req, res, next) => {
    if (error instanceof EventInputError) return res.status(400).json({ error: error.message });
    if (error.code === '23505' && error.constraint === 'events_code_unique') {
      return res.status(409).json({ error: 'An event already uses this event code.' });
    }
    if (['23001', '23503'].includes(error.code) && error.constraint === 'bookings_event_id_fkey') {
      return res.status(409).json({ error: 'This event has bookings and cannot be deleted.' });
    }
    next(error);
  });
  return router;
}
