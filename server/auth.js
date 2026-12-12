import { Router } from 'express';
import { hashPassword, matchesPassword } from './passwords.js';
import { issueSession, requireSession } from './sessions.js';
import { limitRequests } from './auth-rate-limit.js';
import { redeemAdminInvite } from './admin.js';

const invalidCredentials = { error: 'Email or password is incorrect.' };

function normalizeEmail(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function createAuthRouter(pool, { registerSource = 30, loginSource = 120, loginAccount = 10 } = {}) {
  const router = Router();
  const source = req => req.ip;
  const registrationLimit = limitRequests(pool, 'register', registerSource, source);
  const loginLimit = limitRequests(pool, 'login', loginSource, source);
  const accountLimit = limitRequests(pool, 'account', loginAccount, req => normalizeEmail(req.body?.email));

  router.post('/register', registrationLimit, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.' });
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'Use a password between 8 and 128 characters.' });
    }

    const hash = await hashPassword(password);
    const { rows: [user] } = await pool.query(`
      INSERT INTO users (email, password_hash) VALUES ($1, $2)
      ON CONFLICT (email) DO NOTHING RETURNING id, email
    `, [email, hash]);
    if (!user) return res.status(409).json({ error: 'An account already uses this email.' });
    res.status(201).json({ user });
  });

  router.post('/login', loginLimit, accountLimit, async (req, res) => {
    const email = normalizeEmail(req.body?.email);
    const password = req.body?.password;
    if (!email || typeof password !== 'string' || password.length > 128) {
      return res.status(401).json(invalidCredentials);
    }

    const { rows: [user] } = await pool.query('SELECT id, password_hash FROM users WHERE email = $1', [email]);
    const matches = await matchesPassword(password, user?.password_hash);
    if (!user || !matches) return res.status(401).json(invalidCredentials);

    const token = await issueSession(pool, user.id);
    res.set('Cache-Control', 'no-store').json({ token });
  });

  router.get('/me', requireSession(pool), (req, res) => {
    res.set('Cache-Control', 'no-store').json({ user: req.user });
  });

  router.post('/admin-invite', requireSession(pool), async (req, res) => {
    await redeemAdminInvite(pool, req.user.id, req.sessionDigest, req.body?.code);
    res.set('Cache-Control', 'no-store').status(204).end();
  });

  router.post('/logout', requireSession(pool), async (req, res) => {
    await pool.query('DELETE FROM sessions WHERE token_hash = $1', [req.sessionDigest]);
    res.set('Cache-Control', 'no-store').status(204).end();
  });
  return router;
}
