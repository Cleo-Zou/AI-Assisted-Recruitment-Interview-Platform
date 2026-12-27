import { DatabaseSync } from 'node:sqlite'
import pg from 'pg'

export async function connect(file) {
  const postgres = typeof file === 'string' && /^postgres(ql)?:\/\//.test(file)
  const client = postgres ? new pg.Pool({ connectionString: file }) :
    file?.query ? file : null
  const sqlite = client ? null : new DatabaseSync(file)
  async function query(sql, ...args) {
    if (client) {
      let i = 0
      return (await client.query(sql.replaceAll('?', () => '$' + ++i), args)).rows
    }
    return sqlite.prepare(sql).all(...args)
  }
  const one = async (...args) => (await query(...args))[0]
  const id = client ? 'SERIAL PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT'
  await query(`CREATE TABLE IF NOT EXISTS interviews(
    id ${id}, name TEXT, code TEXT UNIQUE, questions TEXT,
    answers TEXT, submitted TEXT, review TEXT, reviewed TEXT)`)
  const columns = client ? [] : await query('PRAGMA table_info(interviews)')
  const mediaType=client?'BYTEA':'BLOB'
  for (const [name, type] of Object.entries({
    tenant: "TEXT NOT NULL DEFAULT 'pilot'", expires: 'TEXT', revoked: 'TEXT', reviewer: 'TEXT', source: 'TEXT',
    practice: 'TEXT', followup: 'TEXT', transcript: 'TEXT', notes: 'TEXT', note_version: 'INTEGER NOT NULL DEFAULT 0',
    clip1:mediaType,clip2:mediaType,clip3:mediaType,clip4:mediaType,clip5:mediaType,delivery:"TEXT",
    recording: mediaType, consent_at: 'TEXT', draft: 'TEXT', draft_version: 'INTEGER NOT NULL DEFAULT 0'
  })) {
    if (!columns.some(c => c.name === name))
      await query('ALTER TABLE interviews ADD COLUMN ' + (client ? 'IF NOT EXISTS ' : '') + name + ' ' + type)
  }
  await query('CREATE INDEX IF NOT EXISTS interviews_tenant ON interviews(tenant,id)')
  await query(`CREATE TABLE IF NOT EXISTS staff(
    id ${id}, tenant TEXT NOT NULL, school TEXT NOT NULL, department TEXT NOT NULL,
    role TEXT NOT NULL, activation TEXT UNIQUE, deadline TEXT NOT NULL,
    email TEXT UNIQUE, salt TEXT, digest TEXT, disabled TEXT)`)
  await query(`CREATE TABLE IF NOT EXISTS library(
    id ${id}, tenant TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
    questions TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1)`)
  await query('CREATE INDEX IF NOT EXISTS library_tenant ON library(tenant,id)')
  return {query, one, close: () => postgres ? client.end() : client ? client.close() : sqlite.close()}
}
