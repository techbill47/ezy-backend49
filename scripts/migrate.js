import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../src/db/pool.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDirectory = path.join(root, 'migrations');
const direction = process.argv[2];

if (!['up', 'down'].includes(direction)) {
  console.error('Usage: npm run migration:up | npm run migration:down');
  process.exitCode = 1;
} else {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    const files = (await readdir(migrationsDirectory))
      .filter((file) => /^\d{3,}_[a-z0-9_]+\.sql$/.test(file))
      .sort();

    if (direction === 'up') {
      const appliedResult = await client.query('SELECT version FROM schema_migrations');
      const applied = new Set(appliedResult.rows.map((row) => row.version));

      for (const file of files) {
        if (applied.has(file)) continue;
        await client.query('BEGIN');
        try {
          await client.query(await readFile(path.join(migrationsDirectory, file), 'utf8'));
          await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
          await client.query('COMMIT');
          console.log(`Applied ${file}`);
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
      }
    } else {
      const appliedResult = await client.query(
        'SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1',
      );
      const file = appliedResult.rows[0]?.version;
      if (file) {
        const downPath = path.join(migrationsDirectory, file.replace(/\.sql$/, '.down.sql'));
        await client.query('BEGIN');
        try {
          await client.query(await readFile(downPath, 'utf8'));
          await client.query('DELETE FROM schema_migrations WHERE version = $1', [file]);
          await client.query('COMMIT');
          console.log(`Reverted ${file}`);
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        }
      } else {
        console.log('No migrations to revert.');
      }
    }
  } catch (error) {
    console.error(`Migration ${direction} failed:`, error.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}
