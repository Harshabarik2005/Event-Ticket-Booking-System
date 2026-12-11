import { Router } from 'express';
import { requireAdmin, requireSession } from './sessions.js';
import { EventInputError, eventValues } from './event-input.js';

const eventColumns = `
  id, code, name, venue, category, starts_at AS "startsAt",
  ticket_price_minor::float / 100 AS "ticketPrice", seats_available AS "seatsAvailable"
`;

export function createEventsRouter(pool) {
  const router = Router();
  router.use(requireSession(pool));

  router.get('/', async (req, res) => {
    const { rows } = await pool.query(`
      SELECT ${eventColumns} FROM events WHERE starts_at > now() ORDER BY starts_at, id
    `);
    res.json(rows);
  });

  router.post('/', requireAdmin, async (req, res) => {
    const { rows: [event] } = await pool.query(`
      INSERT INTO events (code, name, venue, category, starts_at, ticket_price_minor, seats_available)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING ${eventColumns}
    `, eventValues(req.body));
    res.status(201).json(event);
  });

  router.use((error, req, res, next) => {
    if (error instanceof EventInputError) return res.status(400).json({ error: error.message });
    if (error.code === '23505' && error.constraint === 'events_code_unique') {
      return res.status(409).json({ error: 'An event already uses this event code.' });
    }
    next(error);
  });
  return router;
}
