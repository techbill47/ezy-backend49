export async function expireRetainedData(db, at = new Date()) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const audit = await client.query(`DELETE FROM audit_log l WHERE l.retention_expires_at<=$1
      AND NOT EXISTS (SELECT 1 FROM account_legal_holds h WHERE (h.user_id=l.target_id OR h.user_id=l.actor_user_id)
        AND h.released_at IS NULL AND (h.covered_data ? 'all' OR h.covered_data ? 'security_audit'))`, [at]);
    const reports = await client.query(`DELETE FROM not_me_reports n WHERE n.status<>'pending' AND n.retention_expires_at<=$1
      AND NOT EXISTS (SELECT 1 FROM account_legal_holds h JOIN users u ON u.id=h.user_id
        WHERE h.released_at IS NULL AND (h.covered_data ? 'all' OR h.covered_data ? 'security_audit')
          AND n.matricule IS NOT NULL AND n.school_id=u.school_id AND upper(n.matricule)=upper(u.matricule))
      AND NOT EXISTS (SELECT 1 FROM account_legal_hold_records r JOIN account_legal_holds h ON h.id=r.hold_id
        WHERE r.category='not_me_reports' AND h.released_at IS NULL
          AND (h.covered_data ? 'all' OR h.covered_data ? 'security_audit')
          AND r.payload->'reports' @> jsonb_build_array(jsonb_build_object('id',n.id)))`, [at]);
    const requests = await client.query(`DELETE FROM account_deletion_requests d WHERE d.status<>'pending' AND d.retention_expires_at<=$1
      AND NOT EXISTS (SELECT 1 FROM account_legal_hold_records r JOIN account_legal_holds h ON h.id=r.hold_id
        WHERE r.category='deletion_request' AND (r.payload->>'requestId')=d.id::text AND h.released_at IS NULL
          AND (h.covered_data ? 'all' OR h.covered_data ? 'deletion_request'))`, [at]);
    await client.query('DELETE FROM account_legal_hold_records r USING account_legal_holds h WHERE r.hold_id=h.id AND h.released_at IS NOT NULL');
    await client.query('COMMIT');
    return { audit: audit.rowCount, reports: reports.rowCount, requests: requests.rowCount };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
