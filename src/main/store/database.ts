import initSqlJs, { Database as SqlDatabase } from 'sql.js'
import { readFileSync, writeFileSync, existsSync, copyFileSync, renameSync, statSync } from 'fs'
import { join, basename } from 'path'
import { dbPath, coverDir, sqlWasmPath, dataDir } from './paths'
import { Game, SCHEMA_VERSION_KEY } from './schema'
import type { ProgressStatus } from '@shared/types'
import { PROGRESS_STATUSES } from '@shared/types'

const SCHEMA_VERSION = 2

let db: SqlDatabase | null = null
let dbFile = ''
let dirty = false
let flushTimer: NodeJS.Timeout | null = null

function rowToGame(row: Record<string, unknown>): Game {
  return {
    id: Number(row.id),
    titleZh: String(row.title_zh ?? ''),
    titleJa: String(row.title_ja ?? ''),
    titleEn: String(row.title_en ?? ''),
    developer: String(row.developer ?? ''),
    developerEn: String(row.developer_en ?? ''),
    coverPath: String(row.cover_path ?? ''),
    description: String(row.description ?? ''),
    descriptionTranslated: Number(row.description_translated ?? 0) === 1,
    vndbId: String(row.vndb_id ?? ''),
    vndbUrl: String(row.vndb_url ?? ''),
    vndbTags: safeJsonArray(row.vndb_tags),
    gameDir: String(row.game_dir ?? ''),
    exePath: String(row.exe_path ?? ''),
    workDir: String(row.work_dir ?? ''),
    launchMode: (String(row.launch_mode ?? 'exe') as Game['launchMode']) || 'exe',
    steamAppId: String(row.steam_app_id ?? ''),
    status: (String(row.status ?? '暂未开始') as ProgressStatus) || '暂未开始',
    userTags: safeJsonArray(row.user_tags),
    totalSeconds: Number(row.total_seconds ?? 0),
    lastPlayedAt: row.last_played_at ? String(row.last_played_at) : null,
    sortIndex: Number(row.sort_index ?? 0),
    createdAt: String(row.created_at ?? ''),
    updatedAt: String(row.updated_at ?? ''),
    lockedFields: safeJsonArray(row.locked_fields)
  }
}

function safeJsonArray(v: unknown): string[] {
  if (typeof v !== 'string' || !v) return []
  try {
    const parsed = JSON.parse(v)
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}

export function getDb(): SqlDatabase {
  if (!db) throw new Error('数据库未初始化')
  return db
}

export async function initDatabase(): Promise<void> {
  const SQL = await initSqlJs({
    locateFile: () => sqlWasmPath()
  })
  dbFile = dbPath()
  if (existsSync(dbFile)) {
    try {
      const buf = readFileSync(dbFile)
      db = new SQL.Database(buf)
    } catch {
      // 数据库损坏：备份后重建
      const broken = `${dbFile}.broken-${Date.now()}`
      try {
        copyFileSync(dbFile, broken)
      } catch {
        /* ignore */
      }
      db = new SQL.Database()
    }
  } else {
    db = new SQL.Database()
  }
  migrate()
  flushNow()
}

function migrate(): void {
  const d = getDb()
  d.run(`
    CREATE TABLE IF NOT EXISTS games (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title_zh TEXT DEFAULT '',
      title_ja TEXT DEFAULT '',
      title_en TEXT DEFAULT '',
      developer TEXT DEFAULT '',
      developer_en TEXT DEFAULT '',
      cover_path TEXT DEFAULT '',
      description TEXT DEFAULT '',
      description_translated INTEGER DEFAULT 0,
      vndb_id TEXT DEFAULT '',
      vndb_url TEXT DEFAULT '',
      vndb_tags TEXT DEFAULT '[]',
      game_dir TEXT DEFAULT '',
      exe_path TEXT DEFAULT '',
      work_dir TEXT DEFAULT '',
      launch_mode TEXT DEFAULT 'exe',
      steam_app_id TEXT DEFAULT '',
      status TEXT DEFAULT '暂未开始',
      user_tags TEXT DEFAULT '[]',
      total_seconds INTEGER DEFAULT 0,
      last_played_at TEXT,
      sort_index INTEGER DEFAULT 0,
      created_at TEXT DEFAULT '',
      updated_at TEXT DEFAULT '',
      locked_fields TEXT DEFAULT '[]'
    );
  `)
  d.run(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );
  `)
  d.run(`
    CREATE TABLE IF NOT EXISTS vndb_cache (
      key TEXT PRIMARY KEY,
      payload TEXT,
      fetched_at TEXT
    );
  `)
  d.run(`
    CREATE TABLE IF NOT EXISTS tracks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      path TEXT UNIQUE,
      title TEXT,
      sort_index INTEGER DEFAULT 0,
      is_default INTEGER DEFAULT 0
    );
  `)
  d.run(`
    CREATE TABLE IF NOT EXISTS play_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id INTEGER,
      started_at TEXT,
      ended_at TEXT,
      seconds INTEGER
    );
  `)

  // 版本迁移钩子
  const current = Number(getSetting(SCHEMA_VERSION_KEY) ?? '0')
  if (current < SCHEMA_VERSION) {
    // v1 -> v2: 增加 locked_fields / steam_app_id（若老库缺列则补）
    for (const [table, col, def] of [
      ['games', 'locked_fields', "'[]'"],
      ['games', 'steam_app_id', "''"],
      ['games', 'vndb_tags', "'[]'"],
      ['games', 'developer_en', "''"]
    ] as const) {
      if (!hasColumn(table, col)) {
        try {
          d.run(`ALTER TABLE ${table} ADD COLUMN ${col} TEXT DEFAULT ${def}`)
        } catch {
          /* ignore */
        }
      }
    }
    setSetting(SCHEMA_VERSION_KEY, String(SCHEMA_VERSION))
  }
}

function hasColumn(table: string, col: string): boolean {
  const d = getDb()
  const res = d.exec(`PRAGMA table_info(${table})`)
  if (!res.length) return false
  return res[0].values.some((v) => String(v[1]) === col)
}

/** 标记脏数据并延迟落盘（减少 IO） */
export function markDirty(): void {
  dirty = true
  if (flushTimer) return
  flushTimer = setTimeout(() => {
    flushTimer = null
    flushNow()
  }, 1200)
}

export function flushNow(): void {
  if (!db || !dbFile) return
  try {
    const data = db.export()
    const tmp = join(dataDir(), 'galzone.tmp.sqlite')
    writeFileSync(tmp, Buffer.from(data))
    if (existsSync(dbFile)) {
      try {
        renameSync(tmp, dbFile)
      } catch {
        writeFileSync(dbFile, Buffer.from(data))
        try {
          // 清理临时文件
          writeFileSync(tmp, '')
        } catch {
          /* ignore */
        }
      }
    } else {
      writeFileSync(dbFile, Buffer.from(data))
    }
    dirty = false
  } catch (e) {
    console.error('[db] flush failed', e)
  }
}

export function isDirty(): boolean {
  return dirty
}

/* ---------------- settings ---------------- */

export function getSetting(key: string): string | null {
  const d = getDb()
  const stmt = d.prepare('SELECT value FROM settings WHERE key = ?')
  try {
    stmt.bind([key])
    if (stmt.step()) {
      const row = stmt.getAsObject()
      return row.value == null ? null : String(row.value)
    }
    return null
  } finally {
    stmt.free()
  }
}

export function setSetting(key: string, value: string): void {
  const d = getDb()
  d.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = ?', [
    key,
    value,
    value
  ])
  markDirty()
}

/* ---------------- games ---------------- */

export function listGames(): Game[] {
  const d = getDb()
  const res = d.exec('SELECT * FROM games ORDER BY sort_index ASC, id ASC')
  if (!res.length) return []
  const { columns, values } = res[0]
  return values.map((v) => {
    const row: Record<string, unknown> = {}
    columns.forEach((c, i) => (row[c] = v[i]))
    return rowToGame(row)
  })
}

export function getGame(id: number): Game | null {
  const d = getDb()
  const stmt = d.prepare('SELECT * FROM games WHERE id = ?')
  try {
    stmt.bind([id])
    if (stmt.step()) return rowToGame(stmt.getAsObject())
    return null
  } finally {
    stmt.free()
  }
}

export function findGameByExe(exePath: string): Game | null {
  const norm = exePath.replace(/\//g, '\\').toLowerCase()
  return listGames().find((g) => g.exePath.replace(/\//g, '\\').toLowerCase() === norm) ?? null
}

export function findGameByDir(dir: string): Game | null {
  const norm = dir.replace(/\//g, '\\').toLowerCase().replace(/\\+$/, '')
  return (
    listGames().find(
      (g) => g.gameDir.replace(/\//g, '\\').toLowerCase().replace(/\\+$/, '') === norm
    ) ?? null
  )
}

export function maxSortIndex(): number {
  const d = getDb()
  const res = d.exec('SELECT COALESCE(MAX(sort_index), -1) FROM games')
  if (!res.length) return -1
  return Number(res[0].values[0][0])
}

export function insertGame(g: Omit<Game, 'id'>): number {
  const d = getDb()
  d.run(
    `INSERT INTO games (title_zh,title_ja,title_en,developer,developer_en,cover_path,description,
      description_translated,vndb_id,vndb_url,vndb_tags,game_dir,exe_path,work_dir,launch_mode,
      steam_app_id,status,user_tags,total_seconds,last_played_at,sort_index,created_at,updated_at,locked_fields)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      g.titleZh, g.titleJa, g.titleEn, g.developer, g.developerEn, g.coverPath, g.description,
      g.descriptionTranslated ? 1 : 0, g.vndbId, g.vndbUrl, JSON.stringify(g.vndbTags),
      g.gameDir, g.exePath, g.workDir, g.launchMode, g.steamAppId, g.status,
      JSON.stringify(g.userTags), g.totalSeconds, g.lastPlayedAt, g.sortIndex, g.createdAt,
      g.updatedAt, JSON.stringify(g.lockedFields)
    ]
  )
  const res = d.exec('SELECT last_insert_rowid()')
  markDirty()
  return Number(res[0].values[0][0])
}

export function updateGame(id: number, patch: Record<string, unknown>): void {
  const map: Record<string, string> = {
    titleZh: 'title_zh',
    titleJa: 'title_ja',
    titleEn: 'title_en',
    developer: 'developer',
    developerEn: 'developer_en',
    coverPath: 'cover_path',
    description: 'description',
    descriptionTranslated: 'description_translated',
    vndbId: 'vndb_id',
    vndbUrl: 'vndb_url',
    vndbTags: 'vndb_tags',
    gameDir: 'game_dir',
    exePath: 'exe_path',
    workDir: 'work_dir',
    launchMode: 'launch_mode',
    steamAppId: 'steam_app_id',
    status: 'status',
    userTags: 'user_tags',
    totalSeconds: 'total_seconds',
    lastPlayedAt: 'last_played_at',
    sortIndex: 'sort_index',
    lockedFields: 'locked_fields'
  }
  const sets: string[] = []
  const values: (string | number | null)[] = []
  for (const [k, v] of Object.entries(patch)) {
    const col = map[k]
    if (!col) continue
    sets.push(`${col} = ?`)
    if (k === 'vndbTags' || k === 'userTags' || k === 'lockedFields') {
      values.push(JSON.stringify(v ?? []))
    } else if (k === 'descriptionTranslated') {
      values.push(v ? 1 : 0)
    } else {
      values.push(v as string | number | null)
    }
  }
  if (!sets.length) return
  sets.push('updated_at = ?')
  values.push(new Date().toISOString())
  values.push(id)
  getDb().run(`UPDATE games SET ${sets.join(', ')} WHERE id = ?`, values)
  markDirty()
}

export function deleteGame(id: number): void {
  getDb().run('DELETE FROM games WHERE id = ?', [id])
  markDirty()
}

export function reorderGames(ids: number[]): void {
  const d = getDb()
  ids.forEach((id, i) => d.run('UPDATE games SET sort_index = ? WHERE id = ?', [i, id]))
  markDirty()
}

export function addPlaySeconds(id: number, seconds: number, endedAt: string): void {
  const d = getDb()
  d.run(
    'UPDATE games SET total_seconds = total_seconds + ?, last_played_at = ?, updated_at = ? WHERE id = ?',
    [Math.max(0, Math.round(seconds)), endedAt, new Date().toISOString(), id]
  )
  markDirty()
}

export function insertSession(gameId: number, startedAt: string, endedAt: string, seconds: number): void {
  getDb().run('INSERT INTO play_sessions (game_id, started_at, ended_at, seconds) VALUES (?,?,?,?)', [
    gameId,
    startedAt,
    endedAt,
    seconds
  ])
  markDirty()
}

export function statusCounts(): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const s of PROGRESS_STATUSES) counts[s] = 0
  for (const g of listGames()) {
    counts[g.status] = (counts[g.status] ?? 0) + 1
  }
  return counts
}

export function totalSecondsAll(): number {
  return listGames().reduce((a, g) => a + g.totalSeconds, 0)
}

/* ---------------- vndb cache ---------------- */

export function getVndbCache(key: string, maxAgeMs: number): string | null {
  const d = getDb()
  const stmt = d.prepare('SELECT payload, fetched_at FROM vndb_cache WHERE key = ?')
  try {
    stmt.bind([key])
    if (stmt.step()) {
      const row = stmt.getAsObject()
      const at = Date.parse(String(row.fetched_at ?? ''))
      if (Number.isFinite(at) && Date.now() - at < maxAgeMs) {
        return row.payload == null ? null : String(row.payload)
      }
      return null
    }
    return null
  } finally {
    stmt.free()
  }
}

export function setVndbCache(key: string, payload: string): void {
  getDb().run(
    'INSERT INTO vndb_cache (key, payload, fetched_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET payload=?, fetched_at=?',
    [key, payload, new Date().toISOString(), payload, new Date().toISOString()]
  )
  markDirty()
}

export function clearVndbCache(): number {
  const d = getDb()
  const before = count('vndb_cache')
  d.run('DELETE FROM vndb_cache')
  markDirty()
  return before
}

export function vndbCacheCount(): number {
  return count('vndb_cache')
}

function count(table: string): number {
  const res = getDb().exec(`SELECT COUNT(*) FROM ${table}`)
  if (!res.length) return 0
  return Number(res[0].values[0][0])
}

/* ---------------- tracks ---------------- */

export function listTracks(): Array<{
  id: number
  path: string
  title: string
  sortIndex: number
  isDefault: boolean
}> {
  const res = getDb().exec('SELECT id,path,title,sort_index,is_default FROM tracks ORDER BY sort_index ASC, id ASC')
  if (!res.length) return []
  return res[0].values.map((v) => ({
    id: Number(v[0]),
    path: String(v[1] ?? ''),
    title: String(v[2] ?? ''),
    sortIndex: Number(v[3] ?? 0),
    isDefault: Number(v[4] ?? 0) === 1
  }))
}

/**
 * 修正播放列表里的曲目路径。
 * 内置默认曲目的路径是「安装目录\resources\music\xxx.mp3」的绝对路径，
 * 用户换了安装位置或覆盖安装后旧路径就失效了；内置曲目一律按当前安装位置重新解析，
 * 并合并旧版本重复登记的同名条目。
 * 用户自己添加的曲子既不重写也不删除，仍由 UI 标记为「文件缺失」。
 */
export function repairTrackPaths(resolveDefault: (name: string) => string | null): number {
  const d = getDb()
  const tracks = listTracks()
  const seen = new Set<string>()
  let changed = 0
  for (const t of tracks) {
    let path = t.path
    if (t.isDefault) {
      // 内置曲目位置随安装目录变化，一律以当前安装位置为准重新解析
      const canonical = resolveDefault(basename(path))
      if (canonical) path = canonical
    }
    const key = path.toLowerCase()
    if (t.isDefault && seen.has(key)) {
      // 同一首内置曲目被旧安装登记过多次，保留排序靠前的一条
      d.run('DELETE FROM tracks WHERE id = ?', [t.id])
      changed++
      continue
    }
    seen.add(key)
    if (path !== t.path) {
      d.run('UPDATE tracks SET path = ? WHERE id = ?', [path, t.id])
      changed++
    }
  }
  if (changed) markDirty()
  return changed
}

export function addTrack(path: string, title: string, isDefault = false): number {
  const d = getDb()
  const idx = (() => {
    const r = d.exec('SELECT COALESCE(MAX(sort_index), -1) FROM tracks')
    return r.length ? Number(r[0].values[0][0]) + 1 : 0
  })()
  d.run('INSERT OR IGNORE INTO tracks (path, title, sort_index, is_default) VALUES (?,?,?,?)', [
    path,
    title,
    idx,
    isDefault ? 1 : 0
  ])
  const r = d.exec('SELECT id FROM tracks WHERE path = ?', [path])
  markDirty()
  return r.length ? Number(r[0].values[0][0]) : -1
}

export function removeTrack(id: number): void {
  getDb().run('DELETE FROM tracks WHERE id = ?', [id])
  markDirty()
}

export function reorderTracks(ids: number[]): void {
  const d = getDb()
  ids.forEach((id, i) => d.run('UPDATE tracks SET sort_index = ? WHERE id = ?', [i, id]))
  markDirty()
}

/* ---------------- maintenance ---------------- */

export function dbStats(): { dbBytes: number; dbPath: string; coverDir: string; coverCount: number; coverBytes: number } {
  const dir = coverDir()
  let bytes = 0
  let n = 0
  try {
    const { readdirSync } = require('fs') as typeof import('fs')
    for (const f of readdirSync(dir)) {
      try {
        const s = statSync(join(dir, f))
        if (s.isFile()) {
          bytes += s.size
          n++
        }
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* ignore */
  }
  return {
    dbBytes: existsSync(dbFile) ? statSync(dbFile).size : 0,
    dbPath: dbFile,
    coverDir: dir,
    coverCount: n,
    coverBytes: bytes
  }
}

export function exportDatabase(target: string): void {
  flushNow()
  copyFileSync(dbFile, target)
}

export function closeDatabase(): void {
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  flushNow()
  if (db) {
    db.close()
    db = null
  }
}
