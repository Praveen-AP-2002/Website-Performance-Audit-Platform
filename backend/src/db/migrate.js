import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 5000
});
const retryable = new Set(['EAI_AGAIN', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', '57P03']);
const maxAttempts = 5;

async function connectForMigration() {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await pool.connect();
    } catch (error) {
      if (attempt === maxAttempts || !retryable.has(error.code)) throw error;
      console.warn(`Database connection failed (${error.code}). Retrying migration connection (${attempt + 1}/${maxAttempts}).`);
      await delay(1000);
    }
  }
}

let client;
try {
  client = await connectForMigration();
  await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto');
  const sql = await fs.readFile(path.join(__dirname, 'schema.sql'), 'utf8');
  await client.query(sql);
  console.log('Database migration completed.');
} catch (error) {
  console.error('Database migration failed:', error.message);
  process.exitCode = 1;
} finally {
  client?.release();
  await pool.end();
}
