import { readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migrationsDirectory = path.join(root, 'migrations');
const rawName = process.argv.slice(2).join(' ').trim();

if (!rawName) {
  console.error('Usage: npm run migration:create -- <migration_name>');
  process.exit(1);
}

const name = rawName
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '_')
  .replace(/^_+|_+$/g, '');

if (!name) {
  console.error('Migration name must contain letters or numbers.');
  process.exit(1);
}

const files = await readdir(migrationsDirectory);
const numbers = files
  .map((file) => file.match(/^(\d{3,})_[a-z0-9_]+\.sql$/)?.[1])
  .filter(Boolean)
  .map(Number);
const nextNumber = String(Math.max(0, ...numbers) + 1).padStart(3, '0');
const filePath = path.join(migrationsDirectory, `${nextNumber}_${name}.sql`);

await writeFile(filePath, '-- Add the forward schema change below.\n', { flag: 'wx' });
console.log(`Created migrations/${path.basename(filePath)}`);
