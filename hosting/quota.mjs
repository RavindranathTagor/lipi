import { createDatabaseConnector } from '@aws-amplifygen3/db-js'
import pg from 'pg'

// One counter per database branch, shared by all deployments and replicas.
// An env change or rollback cannot raise a previously persisted ceiling.
const reserve = `
  insert into public.lipi_request_budget as budget (singleton, used, ceiling)
  values (true, 1, $1)
  on conflict (singleton) do update
    set used = budget.used + 1, ceiling = least(budget.ceiling, excluded.ceiling)
    where budget.used < least(budget.ceiling, excluded.ceiling)
  returning used`

let pool
async function database() {
  if (!pool) {
    const config = await createDatabaseConnector().pgConfig()
    if (!pool) {
      pool = new pg.Pool({ ...config, max: 2, connectionTimeoutMillis: 4000,
        query_timeout: 5000, idleTimeoutMillis: 10000, allowExitOnIdle: true })
      pool.on('error', () => { /* Failed idle clients are removed by pg. */ })
    }
  }
  return pool
}

export function validLimit(value) {
  return typeof value === 'string' && /^[1-9]\d{0,6}$/.test(value) && Number(value) <= 1000000
}

export function createQuota(limit, connect = database) {
  return async ({signal}) => {
    if (!validLimit(limit) || signal?.aborted) return false
    const db = await connect()
    if (signal?.aborted) return false
    const result = await db.query(reserve, [Number(limit)])
    return result.rowCount === 1
  }
}
