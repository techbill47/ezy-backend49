import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

if (!process.env.EZY_TEST_ADMIN_DATABASE_URL) throw new Error('Set EZY_TEST_ADMIN_DATABASE_URL to a local disposable PostgreSQL server.');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDirectory = path.join(root, 'migrations');
const disposableName = `ezy_test_${randomUUID().replaceAll('-', '')}`;
const sourceUrl = new URL(process.env.EZY_TEST_ADMIN_DATABASE_URL);
if (!['127.0.0.1','localhost','::1'].includes(sourceUrl.hostname)) throw new Error('Disposable test database must be on loopback; refusing any remote database host.');
const adminUrl = new URL(sourceUrl);
adminUrl.pathname = '/postgres';
const disposableUrl = new URL(sourceUrl);
disposableUrl.pathname = `/${disposableName}`;
const { Client } = pg;
const admin = new Client({ connectionString: adminUrl.toString() });
let created = false;

try {
  await admin.connect();
  await admin.query(`CREATE DATABASE ${disposableName}`);
  created = true;
  const database = new Client({ connectionString: disposableUrl.toString() });
  await database.connect();
  try {
    const migrations = (await readdir(migrationsDirectory))
      .filter((file) => /^\d{3,}_[a-z0-9_]+\.sql$/.test(file)).sort();
    for (const migration of migrations) await database.query(await readFile(path.join(migrationsDirectory, migration), 'utf8'));
  } finally {
    await database.end();
  }

  const result = spawnSync(process.execPath, ['--test'], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: disposableUrl.toString(), EZY_TEST_DATABASE_URL: disposableUrl.toString(), NODE_ENV: 'test' },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status ?? 1;
} finally {
  if (created) {
    await admin.query(`DROP DATABASE ${disposableName} WITH (FORCE)`);
  }
  await admin.end();
}
