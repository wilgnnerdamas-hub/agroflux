// Migrações do Postgres, em ordem. Nunca edite uma migração já aplicada: crie a próxima.
// `{s}` é trocado pelo schema (padrão `public`; os testes usam um schema por app).
import type { Db } from "./db.js";

export const MIGRATIONS: { version: number; name: string; sql: string }[] = [
  {
    version: 1,
    name: "estado inicial (equivalente ao db.json)",
    sql: `
      CREATE TABLE {s}.receivables (
        id text PRIMARY KEY,
        reference text NOT NULL UNIQUE,
        distributor_id text NOT NULL,
        status text NOT NULL,
        document_sha256 text,
        data jsonb NOT NULL,
        created_at timestamptz NOT NULL,
        updated_at timestamptz NOT NULL
      );
      CREATE INDEX receivables_distributor_idx ON {s}.receivables (distributor_id);
      CREATE INDEX receivables_document_idx ON {s}.receivables (document_sha256);

      CREATE TABLE {s}.offers (
        receivable_id text PRIMARY KEY,
        data jsonb NOT NULL
      );

      CREATE TABLE {s}.idempotency_keys (
        key text PRIMARY KEY,
        receivable_id text NOT NULL
      );

      CREATE TABLE {s}.chain_submissions (
        key text PRIMARY KEY,
        signature text NOT NULL
      );

      CREATE TABLE {s}.confirmation_tokens (
        token_hash text PRIMARY KEY,
        receivable_id text NOT NULL,
        expires_at timestamptz NOT NULL,
        state text NOT NULL
      );

      CREATE TABLE {s}.settings (
        id integer PRIMARY KEY CHECK (id = 1),
        data jsonb NOT NULL
      );

      CREATE TABLE {s}.revenue (
        id text PRIMARY KEY,
        receivable_id text NOT NULL UNIQUE,
        data jsonb NOT NULL
      );

      CREATE TABLE {s}.counters (
        name text PRIMARY KEY,
        value integer NOT NULL
      );

      CREATE TABLE {s}.documents (
        id text PRIMARY KEY,
        ext text NOT NULL,
        bytes bytea NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
    `,
  },
];

const SCHEMA_RE = /^[a-z_][a-z0-9_]{0,62}$/;

export function quoteSchema(schema: string): string {
  if (!SCHEMA_RE.test(schema)) throw new Error(`Schema inválido: ${schema}`);
  return `"${schema}"`;
}

// Aplica as migrações pendentes numa transação, com trava para duas instâncias não migrarem ao mesmo tempo.
export async function migrate(db: Db, schema = "public"): Promise<number[]> {
  const s = quoteSchema(schema);
  return db.tx(async (q) => {
    await q.query("SELECT pg_advisory_xact_lock(7272401)");
    await q.exec(`CREATE SCHEMA IF NOT EXISTS ${s};
      CREATE TABLE IF NOT EXISTS ${s}.schema_migrations (version integer PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now());`);
    const { rows } = await q.query<{ version: number }>(`SELECT version FROM ${s}.schema_migrations`);
    const done = new Set(rows.map((r) => Number(r.version)));
    const applied: number[] = [];
    for (const m of MIGRATIONS) {
      if (done.has(m.version)) continue;
      await q.exec(m.sql.replaceAll("{s}", s));
      await q.query(`INSERT INTO ${s}.schema_migrations (version, name) VALUES ($1, $2)`, [m.version, m.name]);
      applied.push(m.version);
    }
    return applied;
  });
}
