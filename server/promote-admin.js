import pg from 'pg';
import { issueAdminInvite } from './admin.js';
import { migrate } from './database.js';

const email = process.argv[2];
if (!email || !process.env.DATABASE_URL) {
  console.error('Set DATABASE_URL and run npm run admin:promote -- <email>.');
  process.exitCode = 1;
} else {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await migrate(pool);
    const invite = await issueAdminInvite(pool, email);
    if (invite) {
      console.log('Send this code privately to ' + invite.email + '. It expires in 15 minutes.');
      console.log('The recipient should sign in at /#admin-invite on the ticket site.');
      console.log(invite.code);
    } else {
      console.error('A registered regular account is required for an invitation.');
      process.exitCode = 1;
    }
  } finally {
    await pool.end();
  }
}
