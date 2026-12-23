import 'dotenv/config';
import { pool } from '../src/db/pool.js';

try {
  await pool.query('BEGIN');
  const audit = await pool.query(`DELETE FROM audit_log l WHERE l.retention_expires_at<=now()
    AND NOT EXISTS (SELECT 1 FROM account_legal_holds h WHERE (h.user_id=l.target_id OR h.user_id=l.actor_user_id)
      AND h.released_at IS NULL AND (h.covered_data ? 'all' OR h.covered_data ? 'security_audit'))`);
  const reports = await pool.query(`DELETE FROM not_me_reports WHERE status<>'pending' AND retention_expires_at<=now()`);
  const requests = await pool.query(`DELETE FROM account_deletion_requests d WHERE d.status<>'pending' AND d.retention_expires_at<=now()
    AND NOT EXISTS (SELECT 1 FROM account_legal_hold_records r JOIN account_legal_holds h ON h.id=r.hold_id
      WHERE r.category='deletion_request' AND (r.payload->>'requestId')=d.id::text AND h.released_at IS NULL)`);
  await pool.query('DELETE FROM account_legal_hold_records r USING account_legal_holds h WHERE r.hold_id=h.id AND h.released_at IS NOT NULL');
  await pool.query('COMMIT');
  console.log(`Expired records: ${audit.rowCount} audit, ${reports.rowCount} reports, ${requests.rowCount} deletion requests.`);
} catch (error) {
  await pool.query('ROLLBACK');
  console.error('Retention expiry failed:', error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
