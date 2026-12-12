import { createHash } from 'node:crypto';

export function limitRequests(pool, scope, limit, identify) {
  return async (req, res, next) => {
    const identity = createHash('sha256').update(identify(req)).digest('hex');
    await pool.query('DELETE FROM auth_limits WHERE expires_at <= now()');

    // PostgreSQL serializes competing increments for the same account or source.
    const { rowCount } = await pool.query(`
      INSERT INTO auth_limits (key, attempts, expires_at)
      VALUES ($1, 1, now() + interval '1 minute')
      ON CONFLICT (key) DO UPDATE SET attempts = auth_limits.attempts + 1
      WHERE auth_limits.attempts < $2
    `, [scope + ':' + identity, limit]);

    if (rowCount) return next();
    res.set('Retry-After', '60').status(429).json({ error: 'Too many attempts. Try again in a minute.' });
  };
}
