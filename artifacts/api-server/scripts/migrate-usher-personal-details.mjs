import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../../../lib/db/package.json', import.meta.url));
const { Client } = require('pg');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const client = new Client({ connectionString: process.env.DATABASE_URL });
try {
  await client.connect();
  await client.query("SET lock_timeout = '5s'");
  await client.query("SET statement_timeout = '30s'");
  const migration = await readFile(new URL('../../../lib/db/drizzle/0013_usher_personal_details.sql', import.meta.url), 'utf8');
  await client.query(migration);
  console.log('Usher personal-detail columns are ready.');
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  await client.end();
}
