import { createHash, randomBytes } from 'node:crypto';
import { ActionError } from './action-error.js';
import { inTransaction } from './database.js';

function inviteDigest(code) {
  return createHash('sha256').update(code).digest('hex');
}

export async function issueAdminInvite(pool, email) {
  const code = randomBytes(32).toString('base64url');
  const { rows: [user] } = await pool.query(`
    UPDATE users SET admin_invite_hash = $2, admin_invite_expires_at = now() + interval '15 minutes'
    WHERE email = $1 AND role = 'user' RETURNING email
  `, [email.trim().toLowerCase(), inviteDigest(code)]);
  return user ? { email: user.email, code } : null;
}

export async function redeemAdminInvite(pool, userId, sessionDigest, code) {
  const denied = 'The invitation is invalid or has expired.';
  if (typeof code !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(code)) throw new ActionError(403, denied);

  await inTransaction(pool, async client => {
    const { rowCount } = await client.query(`
      UPDATE users SET role = 'admin', admin_invite_hash = NULL, admin_invite_expires_at = NULL
      WHERE id = $1 AND admin_invite_hash = $2 AND admin_invite_expires_at > clock_timestamp()
    `, [userId, inviteDigest(code)]);
    if (!rowCount) throw new ActionError(403, denied);
    await client.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [userId, sessionDigest]);
  });
}
