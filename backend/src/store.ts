// Estado da aplicação em memória, com persistência plugável (decisão B27):
// - JSON (data/db.json + data/uploads): a demo pública e os testes. Escrita atômica a cada mudança.
// - Postgres (pendência 10): staging e produção. Cada mudança é marcada e gravada numa transação; as rotas esperam
//   a gravação (`flush`) antes de responder. Se uma gravação falhar, o store trava e o processo deve reiniciar
//   (o estado volta do banco), em vez de seguir com dados não gravados.
// Uma instância por banco: o estado em memória é a fonte das leituras.
import fs from "node:fs";
import path from "node:path";
import type { Db } from "./db/db.js";
import { migrate, quoteSchema } from "./db/migrations.js";
import { emptyAssignment, emptyDebtorConfirmation, emptyListing, emptyRegistry } from "./receivables.js";
import { defaultSettings } from "./pricing/settings.js";
import type { Offer, Receivable, RevenueEntry, Settings } from "./types.js";

export interface DbShape {
  seq: number;
  // v1.2: sequência dos números de registro da registradora simulada.
  registrySeq: number;
  receivables: Record<string, Receivable>;
  offers: Record<string, Offer[]>;
  // Estado interno, fora do contrato: Idempotency-Key → id do recebível, e última assinatura enviada por recebível.
  idempotency: Record<string, string>;
  submissions: Record<string, string>;
  // v1.1: hash do token de confirmação → estado do link. O token em si nunca é guardado.
  confirmationTokens: Record<string, ConfirmationToken>;
  // v1.3: configurações de operação e lançamentos de receita da AgroFlux.
  settings: Settings;
  revenue: RevenueEntry[];
}

export interface ConfirmationToken {
  receivableId: string;
  expiresAt: string;
  state: "active" | "used" | "revoked";
}

const empty = (): DbShape => ({ seq: 0, registrySeq: 0, receivables: {}, offers: {}, idempotency: {}, submissions: {}, confirmationTokens: {}, settings: defaultSettings(), revenue: [] });

// Dados gravados por versões anteriores não têm os blocos novos: completa ao carregar.
function upgrade(db: DbShape): DbShape {
  db.registrySeq ??= 0;
  db.settings = { ...defaultSettings(), ...db.settings };
  db.revenue ??= [];
  for (const r of Object.values(db.receivables)) {
    r.debtorConfirmation ??= emptyDebtorConfirmation();
    const a = emptyAssignment();
    r.assignment = { ...a, ...r.assignment, explorerUrls: { ...a.explorerUrls, ...r.assignment?.explorerUrls } };
    r.registry ??= emptyRegistry();
    r.listing ??= emptyListing();
    r.invoice ??= null; // v1.5
    // v1.3: dados antigos pertencem à Distribuidora Demo.
    r.distributor = { id: (r.distributor as { id?: Receivable["distributor"]["id"] }).id ?? "dst_a", name: r.distributor.name };
    delete r.risk;
  }
  for (const offers of Object.values(db.offers)) {
    for (const o of offers) {
      o.origin ??= "automatic";
      o.createdAt ??= o.expiresAt;
      o.updatedAt ??= o.createdAt;
    }
  }
  return db;
}

// O que mudou desde a última gravação.
export type Change =
  | { kind: "receivable"; id: string }
  | { kind: "offers"; id: string }
  | { kind: "idempotency"; key: string }
  | { kind: "submission"; key: string }
  | { kind: "token"; hash: string }
  | { kind: "settings" }
  | { kind: "revenue"; id: string }
  | { kind: "counters" }
  | { kind: "upload"; id: string; ext: string; bytes: Buffer }
  | { kind: "reset" };

interface Persistence {
  mark(change: Change): void;
  flush(): Promise<void>;
  readUpload(documentId: string, ext: string): Promise<Buffer | null>;
  close(): Promise<void>;
}

// ---------- JSON (demo) ----------

class JsonPersistence implements Persistence {
  readonly uploadsDir: string;
  private readonly file: string;

  constructor(
    dataDir: string,
    private readonly snapshot: () => DbShape,
  ) {
    this.file = path.join(dataDir, "db.json");
    this.uploadsDir = path.join(dataDir, "uploads");
    fs.mkdirSync(this.uploadsDir, { recursive: true });
  }

  load(): DbShape {
    return fs.existsSync(this.file) ? upgrade({ ...empty(), ...JSON.parse(fs.readFileSync(this.file, "utf8")) }) : empty();
  }

  mark(change: Change) {
    if (change.kind === "upload") {
      fs.writeFileSync(path.join(this.uploadsDir, `${change.id}${change.ext}`), change.bytes);
      return;
    }
    if (change.kind === "reset") {
      fs.rmSync(this.uploadsDir, { recursive: true, force: true });
      fs.mkdirSync(this.uploadsDir, { recursive: true });
    }
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.snapshot()));
    fs.renameSync(tmp, this.file);
  }

  async flush() {}

  async readUpload(documentId: string, ext: string) {
    const file = path.join(this.uploadsDir, `${documentId}${ext}`);
    return fs.existsSync(file) ? fs.readFileSync(file) : null;
  }

  async close() {}
}

// ---------- Postgres (staging e produção) ----------

type Stmt = [sql: string, params: unknown[]];
const json = (v: unknown) => JSON.stringify(v);

class PgPersistence implements Persistence {
  private dirty = new Map<string, Change>();
  private reset = false;
  private pendingUploads = new Map<string, Buffer>();
  private chain: Promise<void> = Promise.resolve();
  private scheduled = false;
  private broken: unknown = null;
  private readonly s: string;

  constructor(
    private readonly db: Db,
    schema: string,
    private readonly snapshot: () => DbShape,
    private readonly onFatal: (err: unknown) => void,
  ) {
    this.s = quoteSchema(schema);
  }

  async load(): Promise<DbShape> {
    const { s, db } = this;
    const out = empty();
    const q = async <T>(sql: string) => (await db.query<T>(sql)).rows;
    for (const r of await q<{ data: Receivable }>(`SELECT data FROM ${s}.receivables`)) out.receivables[r.data.id] = r.data;
    for (const r of await q<{ receivable_id: string; data: Offer[] }>(`SELECT receivable_id, data FROM ${s}.offers`)) out.offers[r.receivable_id] = r.data;
    for (const r of await q<{ key: string; receivable_id: string }>(`SELECT key, receivable_id FROM ${s}.idempotency_keys`)) out.idempotency[r.key] = r.receivable_id;
    for (const r of await q<{ key: string; signature: string }>(`SELECT key, signature FROM ${s}.chain_submissions`)) out.submissions[r.key] = r.signature;
    for (const r of await q<{ token_hash: string; receivable_id: string; expires_at: Date | string; state: ConfirmationToken["state"] }>(
      `SELECT token_hash, receivable_id, expires_at, state FROM ${s}.confirmation_tokens`,
    )) {
      out.confirmationTokens[r.token_hash] = { receivableId: r.receivable_id, expiresAt: new Date(r.expires_at).toISOString(), state: r.state };
    }
    const settings = await q<{ data: Settings }>(`SELECT data FROM ${s}.settings WHERE id = 1`);
    if (settings[0]) out.settings = settings[0].data;
    out.revenue = (await q<{ data: RevenueEntry }>(`SELECT data FROM ${s}.revenue`)).map((r) => r.data);
    for (const r of await q<{ name: string; value: number }>(`SELECT name, value FROM ${s}.counters`)) {
      if (r.name === "seq") out.seq = Number(r.value);
      if (r.name === "registrySeq") out.registrySeq = Number(r.value);
    }
    return upgrade(out);
  }

  mark(change: Change) {
    if (this.broken) return;
    if (change.kind === "reset") {
      this.reset = true;
      this.dirty.clear();
      this.pendingUploads.clear();
      this.dirty.set("settings", { kind: "settings" });
      this.dirty.set("counters", { kind: "counters" });
    } else if (change.kind === "upload") {
      this.pendingUploads.set(change.id, change.bytes);
      this.dirty.set(`upload:${change.id}`, change);
    } else {
      const key = change.kind === "settings" || change.kind === "counters" ? change.kind : `${change.kind}:${"id" in change ? change.id : "key" in change ? change.key : change.hash}`;
      this.dirty.set(key, change);
    }
    // Grava logo, sem esperar uma rota pedir (tarefas em segundo plano também mudam o estado).
    if (!this.scheduled) {
      this.scheduled = true;
      setImmediate(() => {
        this.scheduled = false;
        this.flush().catch(() => {});
      });
    }
  }

  flush(): Promise<void> {
    this.chain = this.chain.then(() => this.flushOnce());
    return this.chain;
  }

  private async flushOnce() {
    if (this.broken) throw this.broken;
    if (!this.reset && this.dirty.size === 0) return;
    // Monta todos os comandos de uma vez, antes de qualquer await: a foto do estado é consistente.
    const stmts = this.statements();
    const uploads = [...this.dirty.values()].filter((c): c is Extract<Change, { kind: "upload" }> => c.kind === "upload");
    this.dirty.clear();
    this.reset = false;
    try {
      await this.db.tx(async (q) => {
        for (const [sql, params] of stmts) await q.query(sql, params);
      });
      for (const u of uploads) if (this.pendingUploads.get(u.id) === u.bytes) this.pendingUploads.delete(u.id);
    } catch (e) {
      this.broken = e;
      this.onFatal(e);
      throw e;
    }
  }

  private statements(): Stmt[] {
    const { s } = this;
    const db = this.snapshot();
    const out: Stmt[] = [];
    if (this.reset) {
      for (const t of ["receivables", "offers", "idempotency_keys", "chain_submissions", "confirmation_tokens", "revenue", "counters", "documents"]) {
        out.push([`DELETE FROM ${s}.${t}`, []]);
      }
    }
    for (const c of this.dirty.values()) {
      switch (c.kind) {
        case "receivable": {
          const r = db.receivables[c.id];
          if (!r) out.push([`DELETE FROM ${s}.receivables WHERE id = $1`, [c.id]]);
          else
            out.push([
              `INSERT INTO ${s}.receivables (id, reference, distributor_id, status, document_sha256, identifier_hash, data, created_at, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
               ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, distributor_id = EXCLUDED.distributor_id,
                 document_sha256 = EXCLUDED.document_sha256, identifier_hash = EXCLUDED.identifier_hash, data = EXCLUDED.data, updated_at = EXCLUDED.updated_at`,
              [r.id, r.reference, r.distributor.id, r.status, r.documents[0]?.sha256 ?? null, r.invoice?.identifierHash ?? null, json(r), r.createdAt, r.updatedAt],
            ]);
          break;
        }
        case "offers": {
          const o = db.offers[c.id];
          if (!o) out.push([`DELETE FROM ${s}.offers WHERE receivable_id = $1`, [c.id]]);
          else out.push([`INSERT INTO ${s}.offers (receivable_id, data) VALUES ($1, $2::jsonb) ON CONFLICT (receivable_id) DO UPDATE SET data = EXCLUDED.data`, [c.id, json(o)]]);
          break;
        }
        case "idempotency": {
          const v = db.idempotency[c.key];
          if (v === undefined) out.push([`DELETE FROM ${s}.idempotency_keys WHERE key = $1`, [c.key]]);
          else out.push([`INSERT INTO ${s}.idempotency_keys (key, receivable_id) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET receivable_id = EXCLUDED.receivable_id`, [c.key, v]]);
          break;
        }
        case "submission": {
          const v = db.submissions[c.key];
          if (v === undefined) out.push([`DELETE FROM ${s}.chain_submissions WHERE key = $1`, [c.key]]);
          else out.push([`INSERT INTO ${s}.chain_submissions (key, signature) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET signature = EXCLUDED.signature`, [c.key, v]]);
          break;
        }
        case "token": {
          const t = db.confirmationTokens[c.hash];
          if (!t) out.push([`DELETE FROM ${s}.confirmation_tokens WHERE token_hash = $1`, [c.hash]]);
          else
            out.push([
              `INSERT INTO ${s}.confirmation_tokens (token_hash, receivable_id, expires_at, state) VALUES ($1, $2, $3, $4)
               ON CONFLICT (token_hash) DO UPDATE SET state = EXCLUDED.state, expires_at = EXCLUDED.expires_at`,
              [c.hash, t.receivableId, t.expiresAt, t.state],
            ]);
          break;
        }
        case "settings":
          out.push([`INSERT INTO ${s}.settings (id, data) VALUES (1, $1::jsonb) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`, [json(db.settings)]]);
          break;
        case "revenue": {
          const e = db.revenue.find((x) => x.id === c.id);
          if (e) out.push([`INSERT INTO ${s}.revenue (id, receivable_id, data) VALUES ($1, $2, $3::jsonb) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data`, [e.id, e.receivableId, json(e)]]);
          break;
        }
        case "counters":
          for (const [name, value] of [["seq", db.seq], ["registrySeq", db.registrySeq]] as const) {
            out.push([`INSERT INTO ${s}.counters (name, value) VALUES ($1, $2) ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value`, [name, value]]);
          }
          break;
        case "upload":
          out.push([`INSERT INTO ${s}.documents (id, ext, bytes) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`, [c.id, c.ext, c.bytes]]);
          break;
      }
    }
    return out;
  }

  async readUpload(documentId: string, _ext: string) {
    const pending = this.pendingUploads.get(documentId);
    if (pending) return pending;
    const { rows } = await this.db.query<{ bytes: Uint8Array }>(`SELECT bytes FROM ${this.s}.documents WHERE id = $1`, [documentId]);
    return rows[0] ? Buffer.from(rows[0].bytes) : null;
  }

  async close() {
    await this.flush().catch(() => {});
    await this.db.close();
  }
}

// ---------- Store ----------

export interface PgStoreOptions {
  schema?: string;
  /** Chamado quando uma gravação falha. Em produção, encerra o processo para recarregar do banco. */
  onFatal?: (err: unknown) => void;
}

export class Store {
  private db: DbShape;
  private persistence: Persistence;
  readonly backend: "json" | "postgres";

  /** Store em arquivo JSON (demo e testes). */
  constructor(dataDir: string);
  constructor(dataDir: string | null, internal?: { db: DbShape; persistence: Persistence }) {
    if (internal) {
      this.db = internal.db;
      this.persistence = internal.persistence;
      this.backend = "postgres";
    } else {
      const p = new JsonPersistence(dataDir!, () => this.db);
      this.persistence = p;
      this.db = p.load();
      this.backend = "json";
    }
  }

  /** Store no Postgres: aplica as migrações e carrega o estado. */
  static async openPostgres(db: Db, opts: PgStoreOptions = {}): Promise<Store> {
    const schema = opts.schema ?? "public";
    await migrate(db, schema);
    let store: Store | null = null;
    const p = new PgPersistence(db, schema, () => store!.db, opts.onFatal ?? (() => {}));
    const state = await p.load();
    store = new (Store as unknown as new (d: null, i: { db: DbShape; persistence: Persistence }) => Store)(null, { db: state, persistence: p });
    return store;
  }

  /** Copia um estado inteiro (por exemplo, um db.json antigo) para este store. */
  importState(state: DbShape, uploads: { id: string; ext: string; bytes: Buffer }[] = []) {
    this.db = upgrade(structuredClone(state));
    this.persistence.mark({ kind: "reset" });
    for (const id of Object.keys(this.db.receivables)) this.persistence.mark({ kind: "receivable", id });
    for (const id of Object.keys(this.db.offers)) this.persistence.mark({ kind: "offers", id });
    for (const key of Object.keys(this.db.idempotency)) this.persistence.mark({ kind: "idempotency", key });
    for (const key of Object.keys(this.db.submissions)) this.persistence.mark({ kind: "submission", key });
    for (const hash of Object.keys(this.db.confirmationTokens)) this.persistence.mark({ kind: "token", hash });
    for (const e of this.db.revenue) this.persistence.mark({ kind: "revenue", id: e.id });
    for (const u of uploads) this.persistence.mark({ kind: "upload", ...u });
  }

  /** Cópia do estado em memória (testes e exportação). */
  snapshot(): DbShape {
    return structuredClone(this.db);
  }

  /** Espera as mudanças serem gravadas. Rejeita se a gravação falhar. */
  flush(): Promise<void> {
    return this.persistence.flush();
  }

  close(): Promise<void> {
    return this.persistence.close();
  }

  nextReference(): string {
    this.db.seq += 1;
    this.persistence.mark({ kind: "counters" });
    return `AGF-${String(this.db.seq).padStart(4, "0")}`;
  }

  nextRegistryId(): string {
    this.db.registrySeq += 1;
    this.persistence.mark({ kind: "counters" });
    return `REG-DEMO-${String(this.db.registrySeq).padStart(6, "0")}`;
  }

  get(id: string): Receivable | undefined {
    return this.db.receivables[id];
  }

  all(): Receivable[] {
    return Object.values(this.db.receivables);
  }

  put(r: Receivable) {
    // O risco é calculado a cada leitura e não é persistido.
    if (r.risk) delete r.risk;
    this.db.receivables[r.id] = r;
    this.persistence.mark({ kind: "receivable", id: r.id });
  }

  getOffers(id: string): Offer[] | undefined {
    return this.db.offers[id];
  }

  putOffers(id: string, offers: Offer[]) {
    this.db.offers[id] = offers;
    this.persistence.mark({ kind: "offers", id });
  }

  getIdempotency(key: string): string | undefined {
    return this.db.idempotency[key];
  }

  putIdempotency(key: string, receivableId: string) {
    this.db.idempotency[key] = receivableId;
    this.persistence.mark({ kind: "idempotency", key });
  }

  getSubmission(receivableId: string): string | undefined {
    return this.db.submissions[receivableId];
  }

  putSubmission(receivableId: string, signature: string) {
    this.db.submissions[receivableId] = signature;
    this.persistence.mark({ kind: "submission", key: receivableId });
  }

  getConfirmationToken(hash: string): ConfirmationToken | undefined {
    return this.db.confirmationTokens[hash];
  }

  // Grava o link novo e revoga os links ativos anteriores do mesmo recebível.
  putConfirmationToken(hash: string, token: ConfirmationToken) {
    for (const [h, t] of Object.entries(this.db.confirmationTokens)) {
      if (t.receivableId === token.receivableId && t.state === "active") {
        t.state = "revoked";
        this.persistence.mark({ kind: "token", hash: h });
      }
    }
    this.db.confirmationTokens[hash] = token;
    this.persistence.mark({ kind: "token", hash });
  }

  markConfirmationToken(hash: string, state: ConfirmationToken["state"]) {
    this.db.confirmationTokens[hash].state = state;
    this.persistence.mark({ kind: "token", hash });
  }

  saveUpload(documentId: string, ext: string, bytes: Buffer) {
    this.persistence.mark({ kind: "upload", id: documentId, ext, bytes });
  }

  readUpload(documentId: string, ext: string): Promise<Buffer | null> {
    return this.persistence.readUpload(documentId, ext);
  }

  getSettings(): Settings {
    return this.db.settings;
  }

  putSettings(s: Settings) {
    this.db.settings = s;
    this.persistence.mark({ kind: "settings" });
  }

  revenue(): RevenueEntry[] {
    return this.db.revenue;
  }

  addRevenue(entry: RevenueEntry) {
    if (this.db.revenue.some((e) => e.receivableId === entry.receivableId)) return;
    this.db.revenue.push(entry);
    this.persistence.mark({ kind: "revenue", id: entry.id });
  }

  reset() {
    // As configurações da operação sobrevivem ao reset da demo.
    const settings = this.db.settings;
    this.db = { ...empty(), settings };
    this.persistence.mark({ kind: "reset" });
  }
}
