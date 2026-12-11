export async function migrate(pool) {
  await pool.query('SELECT 1');
}
