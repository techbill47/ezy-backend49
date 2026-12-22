import pg from 'pg';
import { env } from '../config/env.js';

const { Pool } = pg;

export const pool = new Pool({ connectionString: env.DATABASE_URL });

pool.on('error', (error) => {
  // Do not log query parameters or credentials.
  console.error('Unexpected PostgreSQL pool error:', error.message);
});
