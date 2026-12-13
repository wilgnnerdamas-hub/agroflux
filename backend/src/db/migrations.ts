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
  {
    version: 2,
    name: "contas, empresas, sessões, convites e trilha de auditoria (contrato v1.4, §16)",
    sql: `
      CREATE TABLE {s}.organizations (
        id text PRIMARY KEY,
        kind text NOT NULL CHECK (kind IN ('distributor', 'funder', 'platform')),
        name text NOT NULL,
        tax_id text UNIQUE,
        funder_type text CHECK (funder_type IN ('fidc', 'bank', 'cooperative', 'other')),
        created_at timestamptz NOT NULL DEFAULT now(),
        CHECK ((kind = 'funder') = (funder_type IS NOT NULL))
      );

      CREATE TABLE {s}.users (
        id text PRIMARY KEY,
        email text NOT NULL UNIQUE,
        name text NOT NULL,
        organization_id text NOT NULL REFERENCES {s}.organizations (id),
        role text NOT NULL CHECK (role IN ('admin', 'member')),
        password_hash text NOT NULL,
        mfa_secret_enc text,
        mfa_enabled boolean NOT NULL DEFAULT false,
        mfa_last_step bigint,
        created_at timestamptz NOT NULL DEFAULT now(),
        last_login_at timestamptz,
        disabled_at timestamptz
      );
      CREATE INDEX users_org_idx ON {s}.users (organization_id);

      CREATE TABLE {s}.sessions (
        token_hash text PRIMARY KEY,
        user_id text NOT NULL REFERENCES {s}.users (id),
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        revoked_at timestamptz,
        ip text,
        user_agent text
      );
      CREATE INDEX sessions_user_idx ON {s}.sessions (user_id);

      CREATE TABLE {s}.mfa_challenges (
        token_hash text PRIMARY KEY,
        user_id text NOT NULL REFERENCES {s}.users (id),
        expires_at timestamptz NOT NULL,
        used_at timestamptz
      );

      CREATE TABLE {s}.invitations (
        token_hash text PRIMARY KEY,
        organization_id text NOT NULL REFERENCES {s}.organizations (id),
        email text NOT NULL,
        role text NOT NULL CHECK (role IN ('admin', 'member')),
        invited_by text,
        created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL,
        accepted_at timestamptz,
        revoked_at timestamptz
      );

      -- Falhas de login e de código, para o bloqueio temporário (§16.2).
      CREATE TABLE {s}.auth_failures (
        id bigserial PRIMARY KEY,
        email text NOT NULL,
        at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX auth_failures_email_idx ON {s}.auth_failures (email, at);

      -- Trilha de auditoria (pendência 14): quem fez o quê, quando e de onde. Só acrescenta.
      CREATE TABLE {s}.audit_log (
        id bigserial PRIMARY KEY,
        at timestamptz NOT NULL DEFAULT now(),
        user_id text,
        organization_id text,
        action text NOT NULL,
        target text,
        ip text,
        data jsonb NOT NULL DEFAULT '{}'::jsonb
      );
      CREATE INDEX audit_log_at_idx ON {s}.audit_log (at);
    `,
  },
  {
    version: 3,
    name: "v1.5: identificador da nota (chave de acesso + parcela) único",
    sql: `
      ALTER TABLE {s}.receivables ADD COLUMN identifier_hash text;
      CREATE UNIQUE INDEX receivables_identifier_uq ON {s}.receivables (identifier_hash) WHERE identifier_hash IS NOT NULL;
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
