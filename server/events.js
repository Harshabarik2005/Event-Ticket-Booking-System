import { Router } from 'express';
import { requireAdmin, requireSession } from './sessions.js';
import { EventInputError, eventValues } from './event-input.js';
import { upcomingQuery } from './event-search.js';

const eventColumns = `
  id, code, name, venue, category, starts_at AS "startsAt",
  ticket_price_minor::float / 100 AS "ticketPrice", seats_available AS "seatsAvailable"
`;

const eventIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function createEventsRouter(pool) {
  const router = Router();
  router.use(requireSession(pool));

  router.get('/', async (req, res) => {
    const { rows } = await pool.query(`
      SELECT ${eventColumns} FROM events WHERE starts_at > now() ORDER BY starts_at, id
    `);
    res.json(rows);
  });

  router.get('/search', async (req, res) => {
    const { where, values } = upcomingQuery(req.query);
    const { rows } = await pool.query(`
      SELECT ${eventColumns} FROM events WHERE ${where} ORDER BY starts_at, id
    `, values);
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

  router.put('/:id', requireAdmin, async (req, res) => {
    const { id } = req.params;
    if (!eventIdPattern.test(id)) return res.status(404).json({ error: 'Event not found.' });
    const { rows: [event] } = await pool.query(`
      UPDATE events SET code = $1, name = $2, venue = $3, category = $4,
        starts_at = $5, ticket_price_minor = $6, seats_available = $7
      WHERE id = $8 RETURNING ${eventColumns}
    `, [...eventValues(req.body), id]);
    if (!event) return res.status(404).json({ error: 'Event not found.' });
    res.json(event);
  });

  router.delete('/:id', requireAdmin, async (req, res) => {
    const { id } = req.params;
    if (!eventIdPattern.test(id)) return res.status(404).json({ error: 'Event not found.' });
    const { rowCount } = await pool.query('DELETE FROM events WHERE id = $1', [id]);
    if (!rowCount) return res.status(404).json({ error: 'Event not found.' });
    res.status(204).end();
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
