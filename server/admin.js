export async function promoteAdmin(pool, email) {
  const { rows } = await pool.query(
    "UPDATE users SET role = 'admin' WHERE email = $1 RETURNING id, email, role",
    [email.trim().toLowerCase()],
  );
  return rows[0] ?? null;
}
