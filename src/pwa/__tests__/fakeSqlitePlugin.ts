/** A stand-in for the Capacitor SQLite plugin, backed by better-sqlite3 (tests only; Phase 306).
 *  It uses the plugin's own method names and result shapes (`{ changes: { changes, lastId } }`, `{ values: rows }`) and copies the behaviours the adapter must respect:
 *  `execute` splits on ';', `beginTransaction` throws when one is already active, `transaction` defaults to TRUE for `run` / `execute` / `executeSet`
 *  (the adapter must pass `false` every time, which `calls` lets a test check). */
import Database from 'better-sqlite3'
import type { PluginConnection, PluginConnectionManager } from '../data/sqlite/capacitorExec'

export interface PluginCall {
  readonly method: string
  readonly transaction?: boolean
  readonly sql?: string
  readonly rows?: number
}

export interface FakePlugin {
  readonly manager: PluginConnectionManager & { opened: string[]; closed: string[] }
  readonly calls: PluginCall[]
  /** Throw this error from the next call whose method matches (and whose SQL matches `sql` when given). */
  failNext(method: string, error: unknown, sql?: RegExp, skip?: number): void
  /** Direct access to the underlying database (assertions). */
  db(name: string): Database.Database | undefined
}

export function createFakePlugin(opts: { failOpen?: unknown; userVersion?: number } = {}): FakePlugin {
  const dbs = new Map<string, Database.Database>()
  const calls: PluginCall[] = []
  const failures: { method: string; error: unknown; sql?: RegExp; skip: number }[] = []
  const maybeFail = (method: string, sql?: string): void => {
    const i = failures.findIndex((f) => f.method === method && (!f.sql || (sql !== undefined && f.sql.test(sql))))
    if (i < 0) return
    const f = failures[i]!
    if (f.skip > 0) {
      f.skip -= 1 // let the first `skip` matching calls pass
      return
    }
    failures.splice(i, 1)
    throw f.error
  }
  const changes = (n: number, lastId = 0) => ({ changes: { changes: n, lastId } })

  const connection = (name: string): PluginConnection => {
    const get = (): Database.Database => {
      const d = dbs.get(name)
      if (!d) throw new Error(`Connection ${name} is not open`)
      return d
    }
    let active = false
    return {
      open: async () => {
        calls.push({ method: 'open' })
        if (opts.failOpen) throw opts.failOpen
        if (!dbs.has(name)) {
          const d = new Database(':memory:')
          if (opts.userVersion) d.pragma(`user_version = ${opts.userVersion}`)
          dbs.set(name, d)
        }
      },
      close: async () => {
        calls.push({ method: 'close' })
        dbs.get(name)?.close()
        dbs.delete(name)
      },
      execute: async (statements, transaction = true) => {
        calls.push({ method: 'execute', transaction, sql: statements })
        maybeFail('execute', statements)
        let n = 0
        for (const s of statements.split(';').map((x) => x.trim()).filter(Boolean)) n += get().prepare(s).run().changes
        return changes(n)
      },
      run: async (statement, values = [], transaction = true) => {
        calls.push({ method: 'run', transaction, sql: statement })
        maybeFail('run', statement)
        const r = get().prepare(statement).run(...(values as never[]))
        return changes(r.changes, Number(r.lastInsertRowid))
      },
      query: async (statement, values = []) => {
        calls.push({ method: 'query', sql: statement })
        maybeFail('query', statement)
        return { values: get().prepare(statement).all(...(values as never[])) }
      },
      executeSet: async (set, transaction = true) => {
        calls.push({ method: 'executeSet', transaction, rows: set.length, sql: set[0]?.statement })
        maybeFail('executeSet', set[0]?.statement)
        const d = get()
        let n = 0
        for (const s of set) n += d.prepare(s.statement ?? '').run(...((s.values ?? []) as never[])).changes
        return changes(n)
      },
      beginTransaction: async () => {
        calls.push({ method: 'begin' })
        maybeFail('begin')
        if (active) throw new Error('Already in transaction')
        get().prepare('BEGIN').run()
        active = true
        return changes(0)
      },
      commitTransaction: async () => {
        calls.push({ method: 'commit' })
        maybeFail('commit')
        if (!active) throw new Error('No transaction active')
        get().prepare('COMMIT').run()
        active = false
        return changes(0)
      },
      rollbackTransaction: async () => {
        calls.push({ method: 'rollback' })
        if (!active) throw new Error('No transaction active')
        get().prepare('ROLLBACK').run()
        active = false
        return changes(0)
      }
    }
  }
  const conns = new Map<string, PluginConnection>()
  const manager = {
    opened: [] as string[],
    closed: [] as string[],
    isConnection: async (name: string) => ({ result: conns.has(name) }),
    retrieveConnection: async (name: string) => conns.get(name) as PluginConnection,
    createConnection: async (name: string, encrypted: boolean, mode: string) => {
      calls.push({ method: `createConnection:${encrypted}:${mode}` })
      const c = connection(name)
      conns.set(name, c)
      manager.opened.push(name)
      return c
    },
    closeConnection: async (name: string) => {
      conns.delete(name)
      manager.closed.push(name)
    }
  }
  return { manager, calls, failNext: (method, error, sql, skip = 0) => void failures.push({ method, error, sql, skip }), db: (name) => dbs.get(name) }
}
