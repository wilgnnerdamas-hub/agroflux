// Acesso ao Postgres (pendência 10). Dois adaptadores com a mesma interface:
// - `pg` (node-postgres), usado em staging e produção (`DATABASE_URL`);
// - PGlite (Postgres em WebAssembly, no próprio processo), usado nos testes.
import pg from "pg";

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  /** Vários comandos sem parâmetros (migrações). */
  exec(sql: string): Promise<void>;
}

export interface Db extends Queryable {
  /** Executa `fn` numa transação: tudo ou nada. */
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function createPgDb(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString, max: 10, idleTimeoutMillis: 30_000 });
  // Erros de conexões ociosas não podem derrubar o processo sem log; o próximo uso falha e é tratado.
  pool.on("error", () => {});
  return {
    query: (sql, params) => pool.query(sql, params as unknown[]) as never,
    exec: async (sql) => {
      await pool.query(sql);
    },
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const q: Queryable = {
          query: (sql, params) => client.query(sql, params as unknown[]) as never,
          exec: async (sql) => {
            await client.query(sql);
          },
        };
        const out = await fn(q);
        await client.query("COMMIT");
        return out;
      } catch (e) {
        await client.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

// Tipo mínimo do PGlite, para não importar o pacote (dependência só de desenvolvimento) em produção.
interface PGliteLike {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
  transaction<T>(fn: (tx: { query<R>(sql: string, params?: unknown[]): Promise<{ rows: R[] }>; exec(sql: string): Promise<unknown> }) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function wrapPglite(db: PGliteLike, { closeOnRelease = false } = {}): Db {
  const adapt = (x: Pick<PGliteLike, "query" | "exec">): Queryable => ({
    query: (sql, params) => x.query(sql, params) as never,
    exec: async (sql) => {
      await x.exec(sql);
    },
  });
  return {
    ...adapt(db),
    tx: (fn) => db.transaction((t) => fn(adapt(t))),
    close: async () => {
      if (closeOnRelease) await db.close();
    },
  };
}
