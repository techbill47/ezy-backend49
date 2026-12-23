import 'dotenv/config';
import { z } from 'zod';
import { pool } from '../src/db/pool.js';
import { hashSecret } from '../src/services/accounts.js';

const input = z.object({
  ADMIN_BOOTSTRAP_EMAIL: z.string().trim().email().max(254),
  ADMIN_BOOTSTRAP_NAME: z.string().trim().min(1).max(200),
  ADMIN_BOOTSTRAP_PASSWORD: z.string().min(12).max(1024),
  ADMIN_BOOTSTRAP_PRIVACY_OFFICER: z.enum(['true','false']).default('false'),
}).safeParse(process.env);

if (!input.success) {
  console.error('Set ADMIN_BOOTSTRAP_EMAIL, ADMIN_BOOTSTRAP_NAME, and ADMIN_BOOTSTRAP_PASSWORD in the process environment. Password must have at least 12 characters.');
  process.exitCode = 1;
  await pool.end();
} else {
  const passwordHash = await hashSecret(input.data.ADMIN_BOOTSTRAP_PASSWORD);
  delete process.env.ADMIN_BOOTSTRAP_PASSWORD;
  try {
    const result = await pool.query(`INSERT INTO admin_accounts(email,name,password_hash,is_privacy_officer)
      VALUES(lower($1),$2,$3,$4) RETURNING id,email,name`, [input.data.ADMIN_BOOTSTRAP_EMAIL,input.data.ADMIN_BOOTSTRAP_NAME,passwordHash,input.data.ADMIN_BOOTSTRAP_PRIVACY_OFFICER==='true']);
    console.log(`Created admin account ${result.rows[0].email} (${result.rows[0].id}).`);
  } catch (error) {
    if (error.code === '23505') console.error('An admin account with this email already exists.');
    else console.error('Could not create the admin account:', error.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
