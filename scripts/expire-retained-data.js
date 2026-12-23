import 'dotenv/config';
import { pool } from '../src/db/pool.js';
import { expireRetainedData } from '../src/services/retention.js';

try {
  if (process.env.RETENTION_POLICY_APPROVED !== 'true') {
    throw new Error('Retention expiry is disabled until the deletion and retention policy is approved.');
  }
  const counts = await expireRetainedData(pool);
  console.log(`Expired records: ${counts.audit} audit, ${counts.reports} reports, ${counts.requests} deletion requests.`);
} catch (error) {
  console.error('Retention expiry failed:', error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
