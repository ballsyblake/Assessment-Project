// Database connection. Two interchangeable engines with the same interface
// (query, exec, transaction, close):
//   - DATABASE_URL set: a hosted Postgres server (Neon, Supabase, Azure, RDS...) via `pg`.
//     Use a direct connection string, not a transaction-pooled one: the system connection
//     keeps session settings.
//   - otherwise: PGlite, Postgres running inside Node with files in DATA_DIR (local and demo).
// The schema, row level security and triggers are identical on both.
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROLE = { club: 'app_club', assessor: 'app_assessor', admin: 'app_admin' };
const schemaSql = () => fs.readFileSync(path.join(here, 'schema.sql'), 'utf8');

export let db;
// Neon's `neon env pull` writes a pooled DATABASE_URL (PgBouncer, transaction mode) and a
// direct DATABASE_URL_UNPOOLED. This is a long-running server with its own pool, a pinned
// session client and schema DDL at start-up, so it uses the direct connection when present.
export const postgresUrl = () => process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || '';
export const usingPostgresServer = () => Boolean(postgresUrl());

// Hosted Postgres: a pool for user transactions, plus one dedicated connection for trusted
// system work (auth, seeding, mail queue) so its session settings stay put.
class PgDatabase {
  constructor(url) {
    this.pool = new pg.Pool({ connectionString: url, max: Number(process.env.PG_POOL_SIZE ?? 8) });
    this.pool.on('error', (e) => console.error('postgres pool', e.message));
  }
  async connect() { this.sysClient = await this.pool.connect(); }
  query(sql, params) { return this.sysClient.query(sql, params); }
  exec(sql) { return this.sysClient.query(sql); }
  async transaction(fn) {
    const c = await this.pool.connect();
    try {
      await c.query('begin');
      const out = await fn({ query: (s, p) => c.query(s, p) });
      await c.query('commit');
      return out;
    } catch (e) {
      await c.query('rollback').catch(() => {});
      throw e;
    } finally {
      c.release();
    }
  }
  async close() { this.sysClient?.release(); await this.pool.end(); }
}

export async function openDb({ dataDir = dataDirDefault(), memory = false } = {}) {
  if (usingPostgresServer() && !memory) {
    db = new PgDatabase(postgresUrl());
    await db.connect();
    const { rows: [r] } = await db.query(`select to_regclass('public.settings') is null as fresh`);
    if (r.fresh) await db.exec(schemaSql());
    return { db, fresh: r.fresh };
  }
  const fresh = memory || !fs.existsSync(path.join(dataDir, 'PG_VERSION'));
  if (!memory) fs.mkdirSync(dataDir, { recursive: true });
  db = memory ? new PGlite() : new PGlite(dataDir);
  await db.waitReady;
  if (fresh) await db.exec(schemaSql());
  return { db, fresh };
}

// Fingerprint of the schema and framework file, stored with the data so a demo can detect drift.
export function schemaVersion() {
  const fw = process.env.FRAMEWORK_FILE ?? path.join(here, '..', 'data', 'frameworks', 'fq-tier1-2027.json');
  return crypto.createHash('sha256').update(fs.readFileSync(path.join(here, 'schema.sql'))).update(fs.readFileSync(fw)).digest('hex').slice(0, 16);
}

export const dataDirDefault = () => process.env.DATA_DIR ?? path.join(here, '..', 'data', 'pgdata');

// Demo only: wipe everything and start again. On a Postgres server this drops and recreates
// the public schema (the app roles are reused; the `infra` schema is kept).
export async function resetDb() {
  if (usingPostgresServer()) {
    await db.exec('drop schema public cascade; create schema public;');
    await db.exec(schemaSql());
    return { db, fresh: true };
  }
  const dir = dataDirDefault();
  await db.close();
  fs.rmSync(dir, { recursive: true, force: true });
  return openDb({ dataDir: dir });
}

// Small key-value store that survives demo resets (kept outside the public schema), for
// things like the OneDrive sign-in on hosts without a persistent disk.
export async function kvGet(key) {
  await db.exec('create schema if not exists infra; create table if not exists infra.kv (key text primary key, value text not null)');
  return (await db.query('select value from infra.kv where key = $1', [key])).rows[0]?.value ?? null;
}
export async function kvSet(key, value) {
  await db.exec('create schema if not exists infra; create table if not exists infra.kv (key text primary key, value text not null)');
  if (value === null) await db.query('delete from infra.kv where key = $1', [key]);
  else await db.query('insert into infra.kv(key, value) values ($1,$2) on conflict (key) do update set value = excluded.value', [key, value]);
}

// Trusted system access (auth layer, seeding, outbox). Bypasses RLS as table owner.
export function sys() {
  return db;
}

// Every user-initiated data access goes through here: the transaction switches to
// the user's DB role and sets app.uid so RLS policies apply.
export async function asUser(user, fn, reason = '') {
  if (!user || !ROLE[user.role]) throw new Error('No user');
  return db.transaction(async (tx) => {
    await tx.query(`set local role ${ROLE[user.role]}`);
    await tx.query(`select set_config('app.uid', $1, true), set_config('app.reason', $2, true)`, [String(user.id), reason]);
    return fn(tx);
  });
}

export const num = (v) => (v === null || v === undefined ? null : Number(v));
