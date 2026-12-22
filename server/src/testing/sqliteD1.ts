/**
 * Adaptador mínimo de la API de D1 sobre node:sqlite (solo pruebas / herramientas locales).
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { SqlDatabase, SqlStatement } from '../persistence/D1Persistence';

type Bindable = string | number | bigint | null | Uint8Array;

interface SqliteStmt {
  get(...v: Bindable[]): unknown;
  all(...v: Bindable[]): unknown[];
  run(...v: Bindable[]): unknown;
}
interface SqliteDb {
  exec(sql: string): void;
  prepare(sql: string): SqliteStmt;
  close(): void;
}

function conv(v: unknown): Bindable {
  if (v === undefined) throw new Error('D1_TYPE_ERROR: undefined is not a valid bind value');
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint' || v instanceof Uint8Array) return v;
  throw new Error(`D1_TYPE_ERROR: unsupported bind value ${typeof v}`);
}

class Stmt implements SqlStatement {
  constructor(
    private readonly db: SqliteDb,
    readonly sql: string,
    readonly values: Bindable[] = [],
  ) {}
  bind(...values: unknown[]): SqlStatement {
    return new Stmt(this.db, this.sql, values.map(conv));
  }
  async first<T>(): Promise<T | null> {
    return (this.db.prepare(this.sql).get(...this.values) as T | undefined) ?? null;
  }
  async all<T>(): Promise<{ results: T[] }> {
    return { results: this.db.prepare(this.sql).all(...this.values) as T[] };
  }
  async run(): Promise<unknown> {
    return this.db.prepare(this.sql).run(...this.values);
  }
  runSync(): unknown {
    return this.db.prepare(this.sql).run(...this.values);
  }
}

export class SqliteD1 implements SqlDatabase {
  readonly db: SqliteDb;
  constructor(path = ':memory:') {
    const require = createRequire(import.meta.url);
    const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: new (p: string) => SqliteDb };
    this.db = new DatabaseSync(path);
  }
  exec(sql: string): void {
    this.db.exec(sql);
  }
  applyMigration(file: string): void {
    this.db.exec(readFileSync(file, 'utf8'));
  }
  prepare(sql: string): SqlStatement {
    return new Stmt(this.db, sql);
  }
  async batch(statements: SqlStatement[]): Promise<unknown[]> {
    const out: unknown[] = [];
    this.db.exec('BEGIN');
    try {
      for (const s of statements) out.push((s as Stmt).runSync());
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return out;
  }
  close(): void {
    this.db.close();
  }
}
