import { AsyncLocalStorage } from "node:async_hooks";
import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";

/**
 * One SQL dialect, two engines: hosted Postgres when DATABASE_URL is set (Supabase, Neon, RDS...),
 * otherwise an embedded Postgres stored in ./.data so the app runs with no accounts at all.
 */
type Row = Record<string, any>;
type Runner = { query: (text: string, params?: unknown[]) => Promise<{ rows: any[] }> };
type Engine = Runner & { tx: <T>(fn: (r: Runner) => Promise<T>) => Promise<T>; exec: (sql: string) => Promise<unknown> };

const g = globalThis as unknown as { __db?: Promise<Engine>; __tx?: AsyncLocalStorage<Runner> };
const txStore = (g.__tx ??= new AsyncLocalStorage<Runner>());

async function open(): Promise<Engine> {
  let engine: Engine;
  const url = process.env.DATABASE_URL;
  if (url) {
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: url, max: 10 });
    engine = {
      query: (t, p) => pool.query(t, p as any[]),
      exec: (s) => pool.query("select pg_advisory_xact_lock(727274);" + s), // Servers starting together take turns.
      async tx(fn) {
        const c = await pool.connect();
        try {
          await c.query("begin");
          const out = await fn({ query: (t, p) => c.query(t, p as any[]) });
          await c.query("commit");
          return out;
        } catch (e) {
          await c.query("rollback").catch(() => {});
          throw e;
        } finally {
          c.release();
        }
      },
    };
  } else {
    if (process.env.VERCEL) throw new Error("DATABASE_URL is required on serverless hosts.");
    const [{ PGlite }, { btree_gist }] = await Promise.all([
      import("@electric-sql/pglite"), import("@electric-sql/pglite/contrib/btree_gist"),
    ]);
    const dir = process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data", "pg");
    if (!dir.startsWith("memory")) await mkdir(dir, { recursive: true });
    const lite = await PGlite.create({ dataDir: dir, extensions: { btree_gist } });
    engine = {
      query: (t, p) => lite.query(t, p as any[]) as any,
      exec: (s) => lite.exec(s),
      tx: (fn) => lite.transaction((t) => fn({ query: (q, p) => t.query(q, p as any[]) as any })) as any,
    };
  }
  await engine.exec(await readFile(path.join(process.cwd(), "lib", "schema.sql"), "utf8"));
  return engine;
}

const db = () => (g.__db ??= open().catch((e) => { g.__db = undefined; throw e; }));

export async function q<T = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  const runner = txStore.getStore() ?? (await db());
  return (await runner.query(text, params)).rows as T[];
}
export async function one<T = Row>(text: string, params: unknown[] = []): Promise<T | undefined> {
  return (await q<T>(text, params))[0];
}
/** Nested calls join the outer transaction. */
export async function tx<T>(fn: () => Promise<T>): Promise<T> {
  if (txStore.getStore()) return fn();
  return (await db()).tx((r) => txStore.run(r, fn));
}
export const json = (v: unknown) => JSON.stringify(v);

/** True at most `max` times per window for a key. Used on login and every public form. */
export async function allow(key: string, max: number, windowMin: number): Promise<boolean> {
  await q("delete from throttle where at < now() - interval '1 day'");
  const r = await one<{ n: number }>("select count(*)::int n from throttle where key=$1 and at > now() - make_interval(mins => $2)", [key, windowMin]);
  if ((r?.n ?? 0) >= max) return false;
  await q("insert into throttle(key) values ($1)", [key]);
  return true;
}
