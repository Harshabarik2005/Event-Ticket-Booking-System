import pg from 'pg';
import { promoteAdmin } from './admin.js';
import { migrate } from './database.js';

const email = process.argv[2];
if (!email || !process.env.DATABASE_URL) {
  console.error('Set DATABASE_URL and run npm run admin:promote -- <email>.');
  process.exitCode = 1;
} else {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    await migrate(pool);
    const admin = await promoteAdmin(pool, email);
    if (admin) {
      console.log('Admin access granted to ' + admin.email);
    } else {
      console.error('No account has that email. Register the account first.');
      process.exitCode = 1;
    }
  } finally {
    await pool.end();
  }
}
