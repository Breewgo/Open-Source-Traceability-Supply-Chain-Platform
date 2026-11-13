import type { PGlite } from "@electric-sql/pglite";
import { as as asUser } from "./pgdb";

// Pass SERVICE as the user to act like the service role key: no RLS, no column limits.
export const SERVICE = "service";
const as: typeof asUser = (db, userId, fn) => (userId === SERVICE ? db.transaction(fn) : asUser(db, userId, fn));

// A small stand-in for supabase-js's query builder that runs against PGlite as a
// given user (or anonymously), with RLS applied like PostgREST would. It covers
// plain-column selects, insert/update/delete with optional returning, and the
// eq/in/order/single/maybeSingle modifiers. Embedded selects aren't supported.

type Result = { data: unknown; error: { code?: string; message: string } | null };
const ident = (name: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`unsupported identifier: ${name}`);
  return `"${name}"`;
};
const columns = (cols: string) => cols.split(",").map((c) => ident(c.trim())).join(", ");
const param = (v: unknown) => (v !== null && typeof v === "object" ? JSON.stringify(v) : v);

class Query implements PromiseLike<Result> {
  private op: "select" | "insert" | "update" | "delete" = "select";
  private cols = "*";
  private returning: string | null = null;
  private values: Record<string, unknown>[] = [];
  private filters: { col: string; values: unknown[]; many: boolean }[] = [];
  private orderBy: { col: string; asc: boolean } | null = null;
  private mode: "many" | "single" | "maybe" = "many";

  constructor(
    private db: PGlite,
    private userId: string | null,
    private table: string
  ) {}

  select(cols: string) {
    if (this.op === "select") this.cols = cols;
    else this.returning = cols;
    return this;
  }
  insert(values: Record<string, unknown> | Record<string, unknown>[]) {
    this.op = "insert";
    this.values = Array.isArray(values) ? values : [values];
    return this;
  }
  update(values: Record<string, unknown>) {
    this.op = "update";
    this.values = [values];
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  eq(col: string, value: unknown) {
    this.filters.push({ col, values: [value], many: false });
    return this;
  }
  in(col: string, values: unknown[]) {
    this.filters.push({ col, values, many: true });
    return this;
  }
  order(col: string, opts: { ascending?: boolean } = {}) {
    this.orderBy = { col, asc: opts.ascending !== false };
    return this;
  }
  single() {
    this.mode = "single";
    return this;
  }
  maybeSingle() {
    this.mode = "maybe";
    return this;
  }

  private build(): [string, unknown[]] {
    const params: unknown[] = [];
    const p = (v: unknown) => (params.push(param(v)), `$${params.length}`);
    const where = this.filters.length
      ? " where " +
        this.filters
          .map((f) => (f.many ? `${ident(f.col)} = any(array[${f.values.map(p).join(", ")}]::uuid[])` : `${ident(f.col)} = ${p(f.values[0])}`))
          .join(" and ")
      : "";
    const ret = this.returning ? ` returning ${columns(this.returning)}` : "";
    const t = ident(this.table);
    if (this.op === "insert") {
      const keys = Object.keys(this.values[0]);
      const rows = this.values.map((v) => `(${keys.map((k) => p(v[k])).join(", ")})`).join(", ");
      return [`insert into ${t} (${keys.map(ident).join(", ")}) values ${rows}${ret}`, params];
    }
    if (this.op === "update") {
      const set = Object.entries(this.values[0])
        .map(([k, v]) => `${ident(k)} = ${p(v)}`)
        .join(", ");
      return [`update ${t} set ${set}${where}${ret}`, params];
    }
    if (this.op === "delete") return [`delete from ${t}${where}${ret}`, params];
    const order = this.orderBy ? ` order by ${ident(this.orderBy.col)} ${this.orderBy.asc ? "asc" : "desc"}` : "";
    const cols = this.cols === "*" ? "*" : columns(this.cols);
    return [`select ${cols} from ${t}${where}${order}`, params];
  }

  private async run(): Promise<Result> {
    const [sql, params] = this.build();
    let rows: Record<string, unknown>[];
    try {
      rows = (await as(this.db, this.userId, (tx) => tx.query<Record<string, unknown>>(sql, params))).rows;
    } catch (e) {
      return { data: null, error: { code: (e as { code?: string }).code, message: (e as Error).message } };
    }
    const hasRows = this.op === "select" || this.returning !== null;
    if (!hasRows) return { data: null, error: null };
    if (this.mode === "single") {
      return rows.length === 1
        ? { data: rows[0], error: null }
        : { data: null, error: { code: "PGRST116", message: "JSON object requested, multiple (or no) rows returned" } };
    }
    if (this.mode === "maybe") return { data: rows[0] ?? null, error: null };
    return { data: rows, error: null };
  }

  then<A = Result, B = never>(ok?: ((r: Result) => A | PromiseLike<A>) | null, fail?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return this.run().then(ok, fail);
  }
}

// rpc("fn", { p_a: 1 }) → select * from public.fn(p_a => $1), in one transaction like
// PostgREST: a function returning a table gives its rows, a scalar function its value.
async function rpc(db: PGlite, userId: string | null, fn: string, args: Record<string, unknown> = {}): Promise<Result> {
  const names = Object.keys(args);
  const sql = `select * from public.${ident(fn)}(${names.map((n, i) => `${ident(n)} => $${i + 1}`).join(", ")})`;
  try {
    const result = await as(db, userId, (tx) => tx.query<Record<string, unknown>>(sql, names.map((n) => param(args[n]))));
    const scalar = result.fields.length === 1 && result.fields[0].name === fn;
    return { data: scalar ? (result.rows[0]?.[fn] ?? null) : result.rows, error: null };
  } catch (e) {
    return { data: null, error: { code: (e as { code?: string }).code, message: (e as Error).message } };
  }
}

export function pgliteRest(db: PGlite, userId: string | null) {
  return {
    from: (table: string) => new Query(db, userId, table),
    rpc: (fn: string, args?: Record<string, unknown>) => rpc(db, userId, fn, args),
  };
}
