import { createHash, randomBytes } from 'node:crypto';

function tokenDigest(token) {
  return createHash('sha256').update(token).digest('hex');
}

export async function issueSession(pool, userId) {
  const token = randomBytes(32).toString('base64url');
  await pool.query(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '1 hour')",
    [tokenDigest(token), userId],
  );
  return token;
}

export function requireSession(pool) {
  return async (req, res, next) => {
    const token = /^Bearer ([a-zA-Z0-9_-]{43})$/i.exec(req.get('Authorization') ?? '')?.[1];
    if (token) {
      const digest = tokenDigest(token);
      const { rows: [user] } = await pool.query(
        `SELECT users.id, users.email, users.role FROM sessions
         JOIN users ON users.id = sessions.user_id
         WHERE sessions.token_hash = $1 AND sessions.expires_at > now()`,
        [digest],
      );
      if (user) {
        req.user = user;
        req.sessionDigest = digest;
        return next();
      }
    }
    res.set('WWW-Authenticate', 'Bearer').status(401).json({ error: 'Sign in to view events.' });
  };
}

export function requireAdmin(req, res, next) {
  if (req.user.role === 'admin') return next();
  res.status(403).json({ error: 'Admin access is required.' });
}
